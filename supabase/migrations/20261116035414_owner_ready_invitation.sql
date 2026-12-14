begin;
create or replace function ges_private.ready_invitation_courses() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or not public.ges_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'revision',c.revision) order by c.name,c.id) from public.ges_courses c join ges_private.course_confirmations f on f.course_id=c.id and f.revision=c.revision where c.details->>'available' is distinct from 'false' and not coalesce((c.details->>'needsReview')::boolean,false) and ges_private.course_complete(c.details)),'[]');
end;$$;
create or replace function public.ges_ready_invitation_courses() returns jsonb language sql security invoker set search_path='' as $$select ges_private.ready_invitation_courses();$$;
revoke all on function ges_private.ready_invitation_courses(),public.ges_ready_invitation_courses() from public,anon,authenticated;
grant execute on function ges_private.ready_invitation_courses(),public.ges_ready_invitation_courses() to authenticated;

create or replace function ges_private.prepare_ready_invitation(p_request_id uuid,p_user_id uuid,p_email text,p_organiser_name text,p_is_test boolean,p_group_name text,p_golfer_count integer,p_courses jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare result jsonb;g public.ges_groups;item jsonb;c public.ges_courses;ids text[]='{}';names jsonb='[]';group_name text;
begin
 if auth.uid() is null or not public.ges_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 if p_group_name is null or char_length(btrim(p_group_name)) not between 1 and 120 then raise exception 'Enter the Group Name';end if;
 if p_golfer_count is null or p_golfer_count not between 1 and 10000 then raise exception 'Enter the number of golfers (1–10000)';end if;
 if jsonb_typeof(p_courses) is distinct from 'array' or jsonb_array_length(p_courses) not between 1 and 200 then raise exception 'Choose 1–200 confirmed courses';end if;
 -- Lock catalogue rows in a stable order. A stale or incomplete reference never grants access.
 for item in select value from jsonb_array_elements(p_courses) order by value->>'id' loop
  if item->>'id' is null or item->>'id'=any(ids) then raise exception 'Choose each course once';end if;
  select * into c from public.ges_courses where id=item->>'id' for share;
  if not found or c.revision::text is distinct from item->>'revision' then raise exception 'Course changed. Refresh and review the course list.' using errcode='40001';end if;
  if c.details->>'available'='false' or not ges_private.course_complete(c.details) or coalesce((c.details->>'needsReview')::boolean,false) or not exists(select 1 from ges_private.course_confirmations f where f.course_id=c.id and f.revision=c.revision) then raise exception 'Only confirmed, complete courses can be included in a ready-to-plan invitation';end if;
  ids=array_append(ids,c.id);names=names||jsonb_build_array(jsonb_build_object('id',c.id,'name',c.name));
 end loop;
 -- Serialise by request and recipient, and never create a second group on a fresh request.
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request_id::text,0));
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ges-customer-organiser:'||p_user_id::text,0));
 if not exists(select 1 from ges_private.customer_invitation_requests where request_id=p_request_id) and exists(select 1 from public.ges_organisers o join public.ges_groups existing on existing.id=o.group_id where o.user_id=p_user_id and existing.is_test_customer=(coalesce(p_is_test,false) or position('TEST' in upper(p_organiser_name))>0)) then raise exception 'This organiser already has a customer group. Review the existing customer instead of creating another invitation.';end if;
 -- All mutations, including creating membership and assigning a number, are one transaction.
 result=ges_private.prepare_testable_organiser_invitation(p_request_id,p_user_id,p_email,p_organiser_name,p_is_test);
 select * into g from public.ges_groups where id=(result->>'id')::uuid for update;
 group_name=btrim(p_group_name);if g.is_test_customer and position('TEST' in upper(group_name))=0 then group_name='TEST - '||group_name;end if;
 if char_length(group_name)>120 then raise exception 'Group Name is too long';end if;
 if not g.is_test_customer and position('TEST' in upper(group_name))>0 then raise exception 'Tick Test invitation for a TEST group';end if;
 if g.setup_status='active' then
  if g.name<>group_name or g.golfer_count<>p_golfer_count or g.change_request_pending or not(g.approved_course_ids @> ids and g.approved_course_ids <@ ids) then raise exception 'This organiser already has an active group with different requirements. Review that customer instead of replacing it.';end if;
 elsif g.setup_status='awaiting_setup' and g.group_name_pending and jsonb_array_length(g.requested_players)=0 and not exists(select 1 from public.ges_players where group_id=g.id) and not exists(select 1 from public.ges_events where group_id=g.id) then
  update public.ges_groups set name=group_name,group_name_pending=false,golfer_count=p_golfer_count,requested_golfer_count=p_golfer_count,requested_course_ids=ids,approved_course_ids=ids,approved_course_revisions=(select jsonb_object_agg(id,revision) from public.ges_courses where id=any(ids)),additional_courses='',setup_status='active',change_request_pending=false,setup_revision=setup_revision+1,submitted_by=auth.uid(),submitted_at=now(),reviewed_by=auth.uid(),reviewed_at=now() where id=g.id;
  insert into ges_private.course_requests(group_id,request_key,requested_name,course_id) select g.id,'course:'||id,name,id from public.ges_courses where id=any(ids) on conflict(group_id,request_key) do update set requested_name=excluded.requested_name,course_id=excluded.course_id;
 else raise exception 'This customer already has a setup in progress. Review it before preparing ready-to-plan access.';end if;
 select * into g from public.ges_groups where id=g.id;
 return jsonb_build_object('id',g.id,'name',g.name,'customer_no',g.customer_no,'organiser_name',g.organiser_name,'group_name_pending',g.group_name_pending,'is_test_customer',g.is_test_customer,'setup_status',g.setup_status,'golfer_count',g.golfer_count,'courses',names);
end;$$;
create or replace function public.ges_prepare_ready_invitation(p_request_id uuid,p_user_id uuid,p_email text,p_organiser_name text,p_is_test boolean,p_group_name text,p_golfer_count integer,p_courses jsonb) returns jsonb
language sql security invoker set search_path='' as $$select ges_private.prepare_ready_invitation(p_request_id,p_user_id,p_email,p_organiser_name,p_is_test,p_group_name,p_golfer_count,p_courses);$$;
revoke all on function ges_private.prepare_ready_invitation(uuid,uuid,text,text,boolean,text,integer,jsonb),public.ges_prepare_ready_invitation(uuid,uuid,text,text,boolean,text,integer,jsonb) from public,anon,authenticated;
grant execute on function ges_private.prepare_ready_invitation(uuid,uuid,text,text,boolean,text,integer,jsonb),public.ges_prepare_ready_invitation(uuid,uuid,text,text,boolean,text,integer,jsonb) to authenticated;
commit;
