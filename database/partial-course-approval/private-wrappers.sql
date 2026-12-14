-- Privileged implementations stay outside the exposed API schema.
create or replace function ges_private.ges_course_requests(p_group_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not public.ges_can_setup(p_group_id) then raise exception 'Group access denied' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('key',r.request_key,'requested_name',r.requested_name,'course_id',r.course_id,'name',coalesce(c.name,r.requested_name),'revision',c.revision,'confirmed',(coalesce(f.revision=c.revision,false) or coalesce(r.legacy_revision=c.revision,false)) and c.details->>'available' is distinct from 'false') order by coalesce(c.name,r.requested_name)) from (select distinct on(coalesce(course_id,request_key)) * from ges_private.course_requests where group_id=p_group_id order by coalesce(course_id,request_key),request_key) r left join public.ges_courses c on c.id=r.course_id left join ges_private.course_confirmations f on f.course_id=c.id),'[]');
end $$;
revoke all on function ges_private.ges_course_requests(uuid) from public,anon;
grant execute on function ges_private.ges_course_requests(uuid) to authenticated;
create or replace function public.ges_course_requests(p_group_id uuid) returns jsonb language sql security invoker set search_path='' as $$select ges_private.ges_course_requests(p_group_id);$$;
revoke all on function public.ges_course_requests(uuid) from public,anon;
grant execute on function public.ges_course_requests(uuid) to authenticated;
create or replace function ges_private.ges_review_requested_course(p_group_id uuid,p_key text,p_course_id text,p_confirm boolean,p_expected_revision bigint,p_course_revision bigint) returns void language plpgsql security definer set search_path='' as $$
declare g public.ges_groups;c public.ges_courses;
begin
 if auth.uid() is null or not public.ges_is_owner() then raise exception 'Owner review required' using errcode='42501';end if;
 select * into g from public.ges_groups where id=p_group_id for update;
 if not found or g.setup_revision is distinct from p_expected_revision then raise exception 'Setup changed. Refresh before reviewing.' using errcode='PT409';end if;
 if not exists(select 1 from ges_private.course_requests where group_id=g.id and request_key=p_key) then raise exception 'Course request not found';end if;
 select * into c from public.ges_courses where id=p_course_id for update;
 if not found or c.details->>'available'='false' then raise exception 'Choose an available master course';end if;
 if c.revision is distinct from p_course_revision then raise exception 'Course changed. Refresh before confirming.' using errcode='PT409';end if;
 update ges_private.course_requests set course_id=c.id where group_id=g.id and request_key=p_key;
 if p_confirm then
  perform golf_master_private.validate(c.details,true);
  if coalesce((c.details->>'needsReview')::boolean,false) then raise exception 'Check the copied course data before confirming';end if;
  insert into ges_private.course_confirmations values(c.id,c.revision,auth.uid(),now()) on conflict(course_id) do update set revision=excluded.revision,confirmed_by=excluded.confirmed_by,confirmed_at=excluded.confirmed_at;
 end if;
 update public.ges_groups set setup_revision=setup_revision+1 where id=g.id;
end $$;
revoke all on function ges_private.ges_review_requested_course(uuid,text,text,boolean,bigint,bigint) from public,anon;
grant execute on function ges_private.ges_review_requested_course(uuid,text,text,boolean,bigint,bigint) to authenticated;
create or replace function public.ges_review_requested_course(p_group_id uuid,p_key text,p_course_id text,p_confirm boolean,p_expected_revision bigint,p_course_revision bigint) returns void language sql security invoker set search_path='' as $$select ges_private.ges_review_requested_course(p_group_id,p_key,p_course_id,p_confirm,p_expected_revision,p_course_revision);$$;
revoke all on function public.ges_review_requested_course(uuid,text,text,boolean,bigint,bigint) from public,anon;
grant execute on function public.ges_review_requested_course(uuid,text,text,boolean,bigint,bigint) to authenticated;
create or replace function ges_private.ges_create_requested_course(p_group_id uuid,p_key text,p_expected_revision bigint) returns text language plpgsql security definer set search_path='' as $$
declare g public.ges_groups;r ges_private.course_requests;cid text;ids text[];
begin
 if auth.uid() is null or not public.ges_is_owner() then raise exception 'Owner review required' using errcode='42501';end if;
 select * into g from public.ges_groups where id=p_group_id for update;
 if not found or g.setup_revision is distinct from p_expected_revision then raise exception 'Setup changed. Refresh before adding a course.' using errcode='PT409';end if;
 select * into r from ges_private.course_requests where group_id=g.id and request_key=p_key for update;
 if not found then raise exception 'Course request not found';end if;
 if r.course_id is not null then return r.course_id;end if;
 perform pg_advisory_xact_lock(hashtextextended('requested-course:'||ges_private.course_name_key(r.requested_name),0));
 select array_agg(id) into ids from public.ges_courses where ges_private.course_name_key(name)=ges_private.course_name_key(r.requested_name) and details->>'available' is distinct from 'false';
 if cardinality(ids)>1 then raise exception 'More than one matching master course. Choose the correct course from the list.';end if;
 if cardinality(ids)=1 then cid=ids[1];else cid='ges-'||gen_random_uuid()::text;perform golf_master_private.write_course(cid,jsonb_build_object('name',r.requested_name,'country','Australia','available',true),null,'ges:'||auth.uid(),true,false);end if;
 update ges_private.course_requests set course_id=cid where course_id is null and ges_private.course_name_key(requested_name)=ges_private.course_name_key(r.requested_name);
 update public.ges_groups set setup_revision=setup_revision+1 where id=g.id;
 return cid;
end $$;
revoke all on function ges_private.ges_create_requested_course(uuid,text,bigint) from public,anon;
grant execute on function ges_private.ges_create_requested_course(uuid,text,bigint) to authenticated;
create or replace function public.ges_create_requested_course(p_group_id uuid,p_key text,p_expected_revision bigint) returns text language sql security invoker set search_path='' as $$select ges_private.ges_create_requested_course(p_group_id,p_key,p_expected_revision);$$;
revoke all on function public.ges_create_requested_course(uuid,text,bigint) from public,anon;
grant execute on function public.ges_create_requested_course(uuid,text,bigint) to authenticated;
create or replace function ges_private.ges_save_confirmed_course(p_course_id text,p_expected_updated_at timestamptz,p_name text,p_details jsonb,p_confirm boolean) returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
 if auth.uid() is null or not public.ges_is_owner() then raise exception 'Owner confirmation required' using errcode='42501';end if;
 result=ges_private.save_course(p_course_id,p_expected_updated_at,p_name,p_details);
 if p_confirm then
  if coalesce((p_details->>'needsReview')::boolean,false) then raise exception 'Check copied course data before confirming';end if;
  insert into ges_private.course_confirmations values(p_course_id,(result->>'revision')::bigint,auth.uid(),now()) on conflict(course_id) do update set revision=excluded.revision,confirmed_by=excluded.confirmed_by,confirmed_at=excluded.confirmed_at;
 else delete from ges_private.course_confirmations where course_id=p_course_id;end if;
 return result||jsonb_build_object('planning_confirmed',p_confirm);
end $$;
revoke all on function ges_private.ges_save_confirmed_course(text,timestamptz,text,jsonb,boolean) from public,anon;
grant execute on function ges_private.ges_save_confirmed_course(text,timestamptz,text,jsonb,boolean) to authenticated;
create or replace function public.ges_save_confirmed_course(p_course_id text,p_expected_updated_at timestamptz,p_name text,p_details jsonb,p_confirm boolean) returns jsonb language sql security invoker set search_path='' as $$select ges_private.ges_save_confirmed_course(p_course_id,p_expected_updated_at,p_name,p_details,p_confirm);$$;
revoke all on function public.ges_save_confirmed_course(text,timestamptz,text,jsonb,boolean) from public,anon;
grant execute on function public.ges_save_confirmed_course(text,timestamptz,text,jsonb,boolean) to authenticated;
create or replace function ges_private.ges_can_edit_course(p_id text) returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and (public.ges_is_owner() or exists(select 1 from public.ges_groups g where g.enabled and g.setup_status='active' and p_id=any(ges_private.ready_course_ids(g.id)) and public.ges_can_access(g.id)));
$$;
revoke all on function ges_private.ges_can_edit_course(text) from public,anon;
grant execute on function ges_private.ges_can_edit_course(text) to authenticated;
create or replace function public.ges_can_edit_course(p_id text) returns boolean language sql security invoker set search_path='' as $$select ges_private.ges_can_edit_course(p_id);$$;
revoke all on function public.ges_can_edit_course(text) from public,anon;
grant execute on function public.ges_can_edit_course(text) to authenticated;
