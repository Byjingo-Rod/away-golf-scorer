begin;
alter table public.ges_groups add column if not exists organiser_name text;
alter table public.ges_groups add column if not exists group_name_pending boolean not null default false;
create or replace function ges_private.prepare_organiser_invitation(p_request_id uuid,p_user_id uuid,p_email text,p_organiser_name text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;gid uuid;g public.ges_groups;prior boolean;
begin
 if not public.ges_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 if char_length(trim(p_organiser_name)) not between 1 and 100 then raise exception 'Enter the Customer Organiser''s Name';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request_id::text,0));
 select exists(select 1 from ges_private.customer_invitation_requests where request_id=p_request_id) into prior;
 result=ges_private.prepare_customer_invitation(p_request_id,p_user_id,p_email,null,'Organiser: '||trim(p_organiser_name));gid=(result->>'id')::uuid;
 if not prior then
  update public.ges_groups set organiser_name=trim(p_organiser_name),group_name_pending=true where id=gid;
 end if;
 select * into g from public.ges_groups where id=gid;
 if g.organiser_name is distinct from trim(p_organiser_name) then raise exception 'Invitation details changed. Prepare a fresh invitation.';end if;
 return jsonb_build_object('id',g.id,'name',g.name,'customer_no',g.customer_no,'organiser_name',g.organiser_name,'group_name_pending',g.group_name_pending);
end $$;
revoke all on function ges_private.prepare_organiser_invitation(uuid,uuid,text,text) from public,anon;
grant execute on function ges_private.prepare_organiser_invitation(uuid,uuid,text,text) to authenticated;
create or replace function public.ges_prepare_organiser_invitation(p_request_id uuid,p_user_id uuid,p_email text,p_organiser_name text)
returns jsonb language sql security invoker set search_path='' as $$select ges_private.prepare_organiser_invitation(p_request_id,p_user_id,p_email,p_organiser_name);$$;
revoke all on function public.ges_prepare_organiser_invitation(uuid,uuid,text,text) from public,anon;
grant execute on function public.ges_prepare_organiser_invitation(uuid,uuid,text,text) to authenticated;
create or replace function ges_private.submit_named_setup(p_group_id uuid,p_expected_revision bigint,p_group_name text,p_golfer_count integer,p_course_ids text[],p_additional_courses text,p_players jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare g public.ges_groups;
begin
 if auth.uid() is null or not public.ges_can_setup(p_group_id) then raise exception 'Group access denied' using errcode='42501';end if;
 select * into g from public.ges_groups where id=p_group_id for update;
 if not found or not g.enabled or g.archived_at is not null then raise exception 'Group access suspended' using errcode='42501';end if;
 if g.setup_revision is distinct from p_expected_revision then raise exception 'Setup changed. Refresh before saving.' using errcode='PT409';end if;
 if char_length(trim(p_group_name)) not between 1 and 120 then raise exception 'Enter your preferred Group Name';end if;
 if g.group_name_pending then
  update public.ges_groups set name=trim(p_group_name),group_name_pending=false where id=g.id;
 elsif trim(p_group_name)<>g.name then raise exception 'Ask the owner to change an existing Group Name';end if;
 perform ges_private.submit_setup_with_players(p_group_id,p_expected_revision,p_golfer_count,p_course_ids,p_additional_courses,p_players);
end $$;
revoke all on function ges_private.submit_named_setup(uuid,bigint,text,integer,text[],text,jsonb) from public,anon;
grant execute on function ges_private.submit_named_setup(uuid,bigint,text,integer,text[],text,jsonb) to authenticated;
create or replace function public.ges_submit_named_setup(p_group_id uuid,p_expected_revision bigint,p_group_name text,p_golfer_count integer,p_course_ids text[],p_additional_courses text,p_players jsonb)
returns void language sql security invoker set search_path='' as $$select ges_private.submit_named_setup(p_group_id,p_expected_revision,p_group_name,p_golfer_count,p_course_ids,p_additional_courses,p_players);$$;
revoke all on function public.ges_submit_named_setup(uuid,bigint,text,integer,text[],text,jsonb) from public,anon;
grant execute on function public.ges_submit_named_setup(uuid,bigint,text,integer,text[],text,jsonb) to authenticated;
-- Older clients cannot skip the new customer's preferred group name.
do $$declare body text;begin
 body=pg_get_functiondef('ges_private.submit_setup_with_players(uuid,bigint,integer,text[],text,jsonb)'::regprocedure);
 if position('Preferred Group Name required' in body)=0 then
  if position('clean=ges_private.validate_player_list' in body)=0 then raise exception 'Unexpected setup routine';end if;
  body=replace(body,'clean=ges_private.validate_player_list','if target.group_name_pending then raise exception ''Preferred Group Name required. Refresh the app and complete setup.'';end if;'||chr(10)||' clean=ges_private.validate_player_list');execute body;
 end if;
end $$;
do $$declare body text;begin
 body=pg_get_functiondef('public.ges_submit_setup(uuid,bigint,integer,text[],text)'::regprocedure);
 if position('Preferred Group Name required' in body)=0 then
  if position('if p_golfer_count is null' in body)=0 then raise exception 'Unexpected legacy setup routine';end if;
  body=replace(body,'if p_golfer_count is null','if target.group_name_pending then raise exception ''Preferred Group Name required. Refresh the app and complete setup.'';end if;'||chr(10)||' if p_golfer_count is null');execute body;
 end if;
end $$;
commit;
