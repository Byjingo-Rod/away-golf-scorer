-- Stage 1: one course authority; references are projected only by the verified service.
-- Additive upgrade from the frozen Stage 0 baseline. No event or score is removed.

alter table public.ges_courses add column if not exists master_revision bigint;

insert into golf_master_private.migration_archive(source,record_type,record_id,data) select 'ges-stage1-retirement','catalogue_conflict',id::text,to_jsonb(r) from golf_catalogue_private.conflicts r on conflict(source,record_type,record_id) do nothing;

insert into golf_master_private.migration_archive(source,record_type,record_id,data) select 'ges-stage1-retirement','catalogue_outbox',id::text,to_jsonb(r) from golf_catalogue_private.outbox r on conflict(source,record_type,record_id) do nothing;

insert into golf_master_private.migration_archive(source,record_type,record_id,data) select 'ges-stage1-retirement','former_master_proposal',id::text,to_jsonb(r) from golf_master_private.proposals r on conflict(source,record_type,record_id) do nothing;

CREATE OR REPLACE FUNCTION golf_master_private.write_course(cid text, doc jsonb, expected bigint, actor text, owner boolean, complete boolean DEFAULT false)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$begin raise exception 'Course records now belong to the single Away Golf master. Update the app and retry.' using errcode='55000';end;$function$;

CREATE OR REPLACE FUNCTION golf_master_private.resolve(pid uuid, accept boolean, expected bigint, actor text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$begin raise exception 'Course records now belong to the single Away Golf master. Update the app and retry.' using errcode='55000';end;$function$;

CREATE OR REPLACE FUNCTION golf_catalogue_private.put_doc(cid text, doc jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$begin raise exception 'Course records now belong to the single Away Golf master. Update the app and retry.' using errcode='55000';end;$function$;

CREATE OR REPLACE FUNCTION golf_catalogue_private.receive(p_message jsonb, p_signature text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$begin raise exception 'Course records now belong to the single Away Golf master. Update the app and retry.' using errcode='55000';end;$function$;

CREATE OR REPLACE FUNCTION golf_catalogue_private.dispatch()
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$begin raise exception 'Course records now belong to the single Away Golf master. Update the app and retry.' using errcode='55000';end;$function$;

CREATE OR REPLACE FUNCTION golf_catalogue_private.enqueue(cid text, doc jsonb, previous jsonb)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$begin raise exception 'Course records now belong to the single Away Golf master. Update the app and retry.' using errcode='55000';end;$function$;

CREATE OR REPLACE FUNCTION public.golf_master_away(p_action text, p_args jsonb, p_actor uuid, p_owner boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$begin raise exception 'Course records now belong to the single Away Golf master. Update the app and retry.' using errcode='55000';end;$function$;

CREATE OR REPLACE FUNCTION public.golf_receive_course(p_message jsonb, p_signature text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$begin raise exception 'Course records now belong to the single Away Golf master. Update the app and retry.' using errcode='55000';end;$function$;

CREATE OR REPLACE FUNCTION public.golf_master_resolve(p_id uuid, p_accept boolean, p_revision bigint)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$begin raise exception 'Course records now belong to the single Away Golf master. Update the app and retry.' using errcode='55000';end;$function$;

CREATE OR REPLACE FUNCTION public.golf_add_location(p_country text, p_region text DEFAULT ''::text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$begin raise exception 'Course records now belong to the single Away Golf master. Update the app and retry.' using errcode='55000';end;$function$;

CREATE OR REPLACE FUNCTION ges_private.ges_create_requested_course(p_group_id uuid, p_key text, p_expected_revision bigint)
 RETURNS text
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$begin raise exception 'Course records now belong to the single Away Golf master. Update the app and retry.' using errcode='55000';end;$function$;

revoke execute on function public.golf_master_away(text,jsonb,uuid,boolean) from public,anon,authenticated,service_role;

revoke execute on function public.golf_receive_course(jsonb,text) from public,anon,authenticated,service_role;

revoke execute on function golf_catalogue_private.receive(jsonb,text) from public,anon,authenticated,service_role;

CREATE OR REPLACE FUNCTION golf_master_private.protect_women_data()
 RETURNS trigger
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
begin
 if current_setting('golf.course_projection',true)='on' then return new;end if;
 if old.details ? 'womenTeeData' and not new.details ? 'womenTeeData' then raise exception 'This course has Women’s tee data. Refresh the course before saving so both sets are preserved.' using errcode='40001';end if;
 return new;
end $function$
;

CREATE OR REPLACE FUNCTION public.ges_can_setup(p_group_id uuid)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
 select public.ges_is_owner() or (public.ges_verified_account() and exists (
 select 1 from public.ges_organisers m join public.ges_groups g on g.id=m.group_id
 where m.group_id=p_group_id and m.user_id=auth.uid() and m.enabled and m.approved_at is not null and g.enabled and g.archived_at is null));
$function$
;

CREATE OR REPLACE FUNCTION ges_private.live_call(p_action text, p_args jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare eid uuid; e ges_private.live_events; d public.ges_events;g public.ges_groups;pid text; tok uuid;is_owner boolean;is_member boolean;is_spectator boolean;payload jsonb;plan jsonb;players jsonb;row jsonb;courses jsonb;result jsonb;expected bigint;day_no integer;cards jsonb;
begin
 if p_action in ('create','update','sync_players','archive','release','save_score','correct_score','safe_retain','safe_list','safe_status','safe_resolve','load') then eid=(p_args->>'event_id')::uuid; end if;
 if p_action in ('invitation','join','spectate') then select id into eid from ges_private.live_events where join_code=upper(trim(p_args->>'code')) and status<>'archived'; end if;
 if p_action='create' then
  select * into d from public.ges_events where id=(p_args->>'draft_id')::uuid for update;
  if not found or auth.uid() is null or not public.ges_can_access(d.group_id) then raise exception 'Approved organiser access required' using errcode='42501'; end if;
  select * into g from public.ges_groups where id=d.group_id;
  if not g.enabled or g.setup_status<>'active' then raise exception 'Group activation required' using errcode='42501'; end if;
  select id into eid from ges_private.live_events where draft_id=d.id;
 end if;
 if p_action='safe_resolve' then select event_id into eid from golf_safe_private.conflicts where id=(p_args->>'id')::uuid;end if;
 if eid is not null then
  if p_action in ('load','invitation','safe_list','safe_status') then select * into e from ges_private.live_events where id=eid;
  else select * into e from ges_private.live_events where id=eid for update;end if;
 end if;
 if eid is not null then
  is_owner=ges_private.live_owner(eid);
  tok=nullif(p_args->>'token','')::uuid;
  is_member=tok is not null and exists(select 1 from ges_private.live_players where event_id=eid and token=tok);
  is_spectator=tok is not null and exists(select 1 from ges_private.live_spectators where event_id=eid and token=tok);
  if not exists(select 1 from public.ges_groups where id=e.group_id and enabled and setup_status='active' and archived_at is null) then raise exception 'Group access suspended' using errcode='42501'; end if;
 end if;
 if p_action in ('create','update') then
  if p_action='update' and not coalesce(is_owner,false) then raise exception 'Organiser access required' using errcode='42501'; end if;
  if p_action='update' then select * into d from public.ges_events where id=e.draft_id for update;select * into g from public.ges_groups where id=d.group_id; end if;
  payload=p_args->'payload';plan=payload->'event';players=payload->'players';
  if jsonb_typeof(plan) is distinct from 'object' or jsonb_typeof(players) is distinct from 'array' or pg_column_size(payload)>1500000 then raise exception 'Invalid event publication'; end if;
  if not public.ges_plan_courses_allowed(plan,ges_private.event_course_ids(g.id,d.id)) then raise exception 'Only approved courses may be published'; end if;
  if coalesce((plan->>'fieldSize')::integer,0) not between 1 and least(60,g.golfer_count) or jsonb_array_length(players)=0 or (select count(distinct golf_safe_private.shared_slot(plan,value->>'id')) from jsonb_array_elements(players))>g.golfer_count then raise exception 'Publish between 1 and % approved active golfers',least(60,g.golfer_count); end if;
  if (select count(distinct value->>'id') from jsonb_array_elements(players))<>jsonb_array_length(players) then raise exception 'Duplicate players in publication'; end if;
  for row in select value from jsonb_array_elements(players) loop
   if not exists(select 1 from public.ges_players where id::text=row->>'id' and group_id=g.id and (active or golf_safe_private.shared_slot(plan,row->>'id')<>row->>'id')) then raise exception 'Publication includes a player outside the active group'; end if;
  end loop;
  if p_action='update' then
   perform golf_safe_private.validate_substitution(e.event_data->'event',plan,(select coalesce(jsonb_agg(jsonb_build_object('day',day,'score_data',score_data)),'[]') from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where event_id=eid));
  end if;
  perform golf_safe_private.validate_shared_positions(e.event_data->'event',plan,players,least((plan->>'fieldSize')::integer,g.golfer_count));
  -- Rebuild public-facing player and course records from trusted records. Contacts stay private.
  select jsonb_agg(jsonb_build_object('id',p.id,'name',coalesce((plan->'playerSubstitutions'->(p.id::text))->-1->'replacement'->>'name',p.name),'ga',plan->'gaHandicaps'->(p.id::text),'rosterActive',true,'golfLink','','homeClub','','notes','')) into players from public.ges_players p where p.group_id=g.id and p.id::text in (select value->>'id' from jsonb_array_elements(payload->'players'));
  if eid is null then perform ges_private.assert_current_course_snapshots(plan,d.planning_data->'courseSnapshots');end if;
  courses=golf_master_private.event_cards(plan,d.planning_data->'courseSnapshots');
  if eid is not null and (e.event_data->'event'->>'days') is not distinct from (plan->>'days') and not exists(select 1 from generate_series(1,(plan->>'days')::integer) day where (e.event_data->'event'->>('course'||day)) is distinct from (plan->>('course'||day))) then courses=e.event_data->'courses'; end if;
  payload=jsonb_build_object('event',plan,'players',players,'courses',courses);
  if eid is null then
   insert into ges_private.live_events(draft_id,group_id,name,event_data,status) values(d.id,g.id,plan->>'name',payload,case when coalesce((plan->>'locked')::boolean,false) then 'locked' else 'setup' end) returning * into e;eid=e.id;
  else
   if p_action='update' and e.revision is distinct from (p_args->>'expected_revision')::bigint then raise exception 'Published event changed. Refresh before updating.' using errcode='40001'; end if;
   insert into golf_safe_private.corrections(event_id,actor,reason,before_data,after_data) values(eid,auth.uid(),'Organiser event plan update',e.event_data,payload);
   update ges_private.live_events set event_data=payload,name=plan->>'name',status=case when coalesce((plan->>'locked')::boolean,false) then 'locked' else 'setup' end,revision=revision+1,updated_at=now() where id=eid returning * into e;
  end if;
  insert into ges_private.live_players(event_id,player_id,display_name,player_data) select eid,value->>'id',value->>'name',jsonb_build_object('dailyHandicaps',p_args->'player_rows') from jsonb_array_elements(players) on conflict(event_id,player_id) do update set display_name=excluded.display_name;
  -- Retain connected historical rows once scoring exists; never silently delete scores.
  if exists(select 1 from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where s.event_id=eid and s.scorer_player_id not in(select value->>'id' from jsonb_array_elements(players))) then raise exception 'Players with saved scores cannot be removed from a published event'; end if;
  delete from ges_private.live_players where event_id=eid and player_id not in(select value->>'id' from jsonb_array_elements(players));
  update public.ges_events set name=plan->>'name',event_date=(plan->>'date')::date,field_size=(plan->>'fieldSize')::integer,planning_data=jsonb_set(planning_data,'{event}',plan),revision=revision+1,updated_at=now() where id=d.id;
  return jsonb_build_object('event_id',eid,'id',eid,'join_code',e.join_code,'revision',e.revision,'updated_at',e.updated_at,'draft_revision',(select revision from public.ges_events where id=d.id));
 elsif p_action='invitation' then
  if eid is null then return '[]'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('event_name',e.name,'event_id',eid,'player_id',p.player_id,'display_name',p.display_name,'already_joined',p.token is not null) order by p.display_name) from ges_private.live_players p where p.event_id=eid),'[]');
 elsif p_action='join' then
  if eid is null then raise exception 'Event code not found'; end if;pid=p_args->>'player_id';
  select token into tok from ges_private.live_players where event_id=eid and player_id=pid;
  if not found then raise exception 'Choose a player in this event'; end if;
  if tok is not null and tok::text is distinct from p_args->>'token' then raise exception 'Player already joined. Ask the organiser to release the phone.'; end if;
  tok=coalesce(tok,gen_random_uuid());update ges_private.live_players set token=tok,joined_at=now() where event_id=eid and player_id=pid;
  return jsonb_build_object('event_id',eid,'token',tok);
 elsif p_action='spectate' then
  if eid is null then raise exception 'Event code not found'; end if;
  tok=gen_random_uuid();insert into ges_private.live_spectators values(eid,tok);return jsonb_build_object('event_id',eid,'token',tok);
 elsif p_action='load' then
  if eid is null or not (coalesce(is_owner,false) or coalesce(is_member,false) or coalesce(is_spectator,false)) then raise exception 'Event connection required' using errcode='42501'; end if;
  return ges_private.live_bundle(eid)||jsonb_build_object('pendingConflictCount',(select count(*) from golf_safe_private.conflicts where event_id=eid and resolved_at is null));
 elsif p_action in ('safe_retain','safe_list','safe_status','safe_resolve') then
  return golf_safe_private.control(substr(p_action,6),p_args,coalesce(is_owner,false),coalesce(is_member,false));
 elsif p_action in ('save_score','correct_score') then
  pid=p_args->>'player_id';day_no=(p_args->>'day')::integer;
  if not coalesce(is_owner,false) and not exists(select 1 from ges_private.live_players where event_id=eid and player_id=pid and token=tok) then raise exception 'Cannot save another player''s scoring record' using errcode='42501'; end if;
  if p_action='correct_score' and (not coalesce(is_owner,false) or length(trim(coalesce(p_args->>'reason','')))<3) then raise exception 'Audited organiser correction required' using errcode='42501';end if;
  if not exists(select 1 from ges_private.live_players where event_id=eid and player_id=pid) then raise exception 'Player outside event';end if;
  if e.status<>'locked' and p_action<>'correct_score' then raise exception 'The organiser must publish the final update before scoring'; end if;
  if day_no not between 1 and coalesce((e.event_data->'event'->>'days')::integer,1) or jsonb_typeof(p_args->'score_data') is distinct from 'object' or pg_column_size(p_args->'score_data')>120000 then raise exception 'Invalid score record'; end if;
  if coalesce(e.event_data->'event'->'sharedPositions','{}')<>'{}'::jsonb and not exists(select 1 from jsonb_array_elements_text(coalesce(e.event_data->'event'->'dayFields'->('day'||day_no),'[]')) where value=pid) then raise exception 'This golfer is not assigned to this day' using errcode='42501';end if;
  select revision into expected from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) all_scores where event_id=eid and day=day_no and scorer_player_id=pid;
  if expected is distinct from (p_args->>'expected_revision')::bigint then raise exception 'Scores changed on another device. Refresh before saving.' using errcode='40001'; end if;
  select score_data into row from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where event_id=eid and day=day_no and scorer_player_id=pid;
  if row is not distinct from p_args->'score_data' then return jsonb_build_object('revision',expected);end if;
  if p_action='correct_score' then
   insert into golf_safe_private.corrections(event_id,day,player_id,actor,reason,before_data,after_data) values(eid,day_no,pid,auth.uid(),p_args->>'reason',row,p_args->'score_data');
  elsif golf_safe_private.closed(e.event_data->'event',day_no,pid,row) then raise exception 'GOLF_CLOSED: Card accepted. Use organiser correction.' using errcode='42501';end if;
  perform golf_safe_private.validate_score(p_args->'score_data',e.event_data->'event',pid,day_no,coalesce(is_owner,false));
  if not coalesce(is_owner,false) then
   select jsonb_object_agg(scorer_player_id,score_data) into cards from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where event_id=eid and day=day_no;
   perform golf_safe_private.guard_player(p_args->'score_data',row,e.event_data->'event',pid,day_no,coalesce(cards,'{}'));
  end if;

  if day_no>2 then insert into ges_private.live_trip_scores(event_id,day,scorer_player_id,score_data) values(eid,day_no,pid,p_args->'score_data') on conflict(event_id,day,scorer_player_id) do update set score_data=excluded.score_data,revision=live_trip_scores.revision+1,updated_at=now() returning jsonb_build_object('revision',revision,'updated_at',updated_at) into result; else insert into ges_private.live_scores(event_id,day,scorer_player_id,score_data) values(eid,day_no,pid,p_args->'score_data') on conflict(event_id,day,scorer_player_id) do update set score_data=excluded.score_data,revision=live_scores.revision+1,updated_at=now() returning jsonb_build_object('revision',revision,'updated_at',updated_at) into result;end if;return result;
 elsif p_action in ('release','archive','sync_players') then
  if not coalesce(is_owner,false) then raise exception 'Organiser access required' using errcode='42501'; end if;
  if p_action='release' then update ges_private.live_players set token=null,joined_at=null where event_id=eid and player_id=p_args->>'player_id';return '{}';
  elsif p_action='archive' then update ges_private.live_events set status='archived',revision=revision+1,updated_at=now() where id=eid;return jsonb_build_object('id',eid,'name',e.name,'join_code',e.join_code);
  else return '{}';end if;
 elsif p_action='list' then
  if auth.uid() is null then return '[]'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'join_code',x.join_code,'status',x.status,'updated_at',x.updated_at,'draft_id',x.draft_id) order by x.updated_at desc) from (select * from ges_private.live_events v where ges_private.live_owner(v.id) and (p_args->>'group_id' is null or v.group_id=(p_args->>'group_id')::uuid) and (case when coalesce((p_args->>'archived')::boolean,false) then v.status='archived' else v.status<>'archived' end) order by updated_at desc limit 100) x),'[]');
 end if;
 raise exception 'Unknown live event action';
end; $function$
;

CREATE OR REPLACE FUNCTION ges_private.prepare_customer_invitation(p_request_id uuid, p_user_id uuid, p_email text, p_group_id uuid, p_name text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare gid uuid; prior ges_private.customer_invitation_requests; g public.ges_groups;
begin
 if not public.ges_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
 if not exists(select 1 from auth.users where id=p_user_id and lower(email)=lower(trim(p_email)) and not is_anonymous) then raise exception 'Invitation email does not match the account'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request_id::text,0));
 select * into prior from ges_private.customer_invitation_requests where request_id=p_request_id;
 if found then
  if prior.owner_id<>auth.uid() or prior.user_id<>p_user_id or (p_group_id is not null and p_group_id<>prior.group_id) then raise exception 'Invitation request changed' using errcode='42501'; end if;
  gid=prior.group_id;
 else
  if p_group_id is null then
   if char_length(trim(p_name)) not between 1 and 120 then raise exception 'Enter a group name'; end if;
   insert into public.ges_groups(name) values(trim(p_name)) returning id into gid;
  else gid=p_group_id; end if;
 end if;
 select * into g from public.ges_groups where id=gid for update;
 if not found or not g.enabled or g.archived_at is not null then raise exception 'Restore customer access before preparing an invitation'; end if;
 if exists(select 1 from public.ges_organisers where group_id=gid and user_id=p_user_id and not enabled) then raise exception 'Restore this organiser before preparing a new invitation'; end if;
 insert into public.ges_organisers(group_id,user_id,approved_by) values(gid,p_user_id,auth.uid()) on conflict(group_id,user_id) do nothing;
 insert into ges_private.customer_invitation_requests(request_id,owner_id,group_id,user_id) values(p_request_id,auth.uid(),gid,p_user_id) on conflict(request_id) do nothing;
 return jsonb_build_object('id',g.id,'name',g.name,'customer_no',g.customer_no);
end; $function$
;
-- Appended to the CLI-created Stage 1 migration by the preparation step.
create or replace function public.ges_course_master_identity() returns jsonb
language sql stable security definer set search_path='' as $$
 with owner as(select public.ges_is_owner() allowed), memberships as(
  select distinct g.id,g.setup_status from public.ges_groups g
  join public.ges_organisers o on o.group_id=g.id join auth.users u on u.id=o.user_id
  where o.user_id=auth.uid() and o.enabled and o.approved_at is not null
   and g.enabled and g.archived_at is null and u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false)
 ), courses as(select distinct unnest(ges_private.ready_course_ids(id)) id from memberships where setup_status='active')
 select jsonb_build_object('owner',owner.allowed,'discovery',owner.allowed or exists(select 1 from memberships),
  'editor',owner.allowed or exists(select 1 from memberships where setup_status='active'),
  'courseIds',coalesce((select jsonb_agg(id order by id) from courses),'[]'::jsonb)) from owner;
$$;

create or replace function ges_private.project_master_courses(p_rows jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare row jsonb;cid text;doc jsonb;source_revision bigint;old public.ges_courses;saved public.ges_courses;result jsonb='[]';previous_flag text;
begin
 if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows)>1000 or pg_column_size(p_rows)>4500000 then raise exception 'Invalid master projection' using errcode='22023';end if;
 previous_flag=coalesce(current_setting('golf.course_projection',true),'');
 perform set_config('golf.course_projection','on',true);
 perform set_config('golf.master_actor','away-master-reference-service',true);
 for row in select value from jsonb_array_elements(p_rows) loop
  cid=case when row->>'id' like 'ges-%' then substr(row->>'id',5) else 'away-'||(row->>'id') end;
  doc=((row->'data')-'id')||jsonb_build_object('name',row->'data'->>'name');source_revision=(row->>'revision')::bigint;
  if length(coalesce(cid,'')) not between 1 and 120 or jsonb_typeof(doc) is distinct from 'object' or length(btrim(coalesce(doc->>'name',''))) not between 1 and 160 or source_revision is null or source_revision<1 then raise exception 'Invalid master projection' using errcode='22023';end if;
  perform pg_advisory_xact_lock(hashtextextended('ges-master-reference:'||cid,0));
  select * into old from public.ges_courses where id=cid for update;
  if old.id is not null and old.master_revision>source_revision then raise exception 'The master course changed. Reload before retrying.' using errcode='40001';end if;
  if old.id is not null and old.master_revision=source_revision and (old.name is distinct from doc->>'name' or old.details is distinct from doc) then raise exception 'Master revision content changed. Reload before retrying.' using errcode='40001';end if;
  if old.id is null then
   insert into public.ges_courses(id,name,details,master_revision) values(cid,doc->>'name',doc,source_revision) returning * into saved;
  elsif old.name is distinct from doc->>'name' or old.details is distinct from doc then
   update public.ges_courses set name=doc->>'name',details=doc,master_revision=source_revision where id=cid returning * into saved;
   -- Access approval stays attached to this course identity; frozen event cards
   -- and their local history revisions are not rewritten by a master refresh.
   update ges_private.course_confirmations set revision=saved.revision where course_id=cid and revision=old.revision;
   update ges_private.course_requests set legacy_revision=saved.revision where course_id=cid and legacy_revision=old.revision;
  else
   update public.ges_courses set master_revision=source_revision where id=cid returning * into saved;
  end if;
  result=result||jsonb_build_array(jsonb_build_object('id',row->>'id','reference_revision',saved.revision,'master_revision',source_revision));
 end loop;
 perform set_config('golf.course_projection',previous_flag,true);
 return result;
end;$$;
revoke all on function ges_private.project_master_courses(jsonb) from public,anon,authenticated;
grant execute on function ges_private.project_master_courses(jsonb) to service_role;
create or replace function public.ges_project_master_courses(p_rows jsonb) returns jsonb
language sql set search_path='' as $$select ges_private.project_master_courses(p_rows);$$;
revoke all on function public.ges_project_master_courses(jsonb) from public,anon,authenticated;
grant execute on function public.ges_project_master_courses(jsonb) to service_role;

-- Compatibility call for the browser: check an already verified projection,
-- never accept a client-supplied course as a master or reference update.
create or replace function public.ges_refresh_away_course_reference(p_course_id text,p_name text,p_details jsonb,p_master_revision bigint) returns bigint
language plpgsql security definer set search_path='' as $$
declare c public.ges_courses;
begin
 if auth.uid() is null or not public.ges_is_owner() then raise exception 'Owner review required' using errcode='42501';end if;
 select * into c from public.ges_courses where id=p_course_id;
 if not found or c.master_revision is distinct from p_master_revision or c.name is distinct from btrim(p_name) or c.details is distinct from ((p_details-'id')||jsonb_build_object('name',btrim(p_name))) then
  raise exception 'Reload this course from the Away master before reviewing it.' using errcode='40001';
 end if;
 return c.revision;
end;$$;

create or replace function public.golf_master_catalogue() returns jsonb
language plpgsql security definer set search_path='' as $$
begin
 if (public.ges_course_master_identity()->>'discovery')::boolean is not true then raise exception 'Approved account access required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'revision',c.revision,'master_revision',c.master_revision,'planning_confirmed',false,
  'details',jsonb_build_object('country',coalesce(c.details->>'country','Australia'),'state',c.details->>'state','region',c.details->>'region','available',c.details->>'available' is distinct from 'false')) order by c.name)
  from public.ges_courses c where c.details->>'available' is distinct from 'false'),'[]');
end;$$;

create or replace function public.ges_set_master_course_confirmation(p_course_id text,p_revision bigint,p_confirm boolean) returns void
language plpgsql security definer set search_path='' as $$
declare c public.ges_courses;
begin
 if not public.ges_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 select * into c from public.ges_courses where id=p_course_id for update;
 if not found or c.master_revision is distinct from p_revision then raise exception 'Master course changed. Reload before confirming.' using errcode='40001';end if;
 if p_confirm then
  perform golf_master_private.validate(c.details,true);
  insert into ges_private.course_confirmations values(c.id,c.revision,auth.uid(),now()) on conflict(course_id) do update set revision=excluded.revision,confirmed_by=excluded.confirmed_by,confirmed_at=excluded.confirmed_at;
 else
  delete from ges_private.course_confirmations where course_id=c.id;
  update ges_private.course_requests set legacy_revision=null where course_id=c.id;
 end if;
 insert into ges_private.away_course_confirmations(course_id,revision,confirmed,updated_by) values(c.id,p_revision,p_confirm,auth.uid())
 on conflict(course_id) do update set revision=excluded.revision,confirmed=excluded.confirmed,updated_at=clock_timestamp(),updated_by=excluded.updated_by;
end;$$;

-- Legacy records remain private and readable by the owner for recovery.
create or replace function ges_private.retired_course_records() returns jsonb
language plpgsql stable security definer set search_path='' as $$begin
 if auth.uid() is null or not public.ges_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 return jsonb_build_object('authority','away','retired',true,'records',coalesce((select jsonb_agg(jsonb_build_object('type',record_type,'id',record_id,'data',data,'saved_at',saved_at)) from golf_master_private.migration_archive where source='ges-stage1-retirement'),'[]'));
end;$$;
revoke all on function ges_private.retired_course_records() from public,anon;
grant execute on function ges_private.retired_course_records() to authenticated;
create or replace function public.ges_retired_course_records() returns jsonb language sql set search_path='' as $$select ges_private.retired_course_records();$$;
revoke all on function public.ges_retired_course_records() from public,anon;
grant execute on function public.ges_retired_course_records() to authenticated;

create or replace function public.ges_live(p_action text,p_args jsonb default '{}') returns jsonb
language plpgsql set search_path='' as $$begin
 if p_action is null or length(p_action)>32 or jsonb_typeof(p_args) is distinct from 'object' or pg_column_size(p_args)>4600000 then raise exception 'Invalid event request' using errcode='22023';end if;
 if p_action in ('invitation','join','spectate') and coalesce(upper(trim(p_args->>'code')),'')!~'^[A-Z0-9]{6}$' then raise exception 'Enter the six-character event code' using errcode='22023';end if;
 return ges_private.live_call(p_action,p_args);
end;$$;
