-- Course requests are independent of organiser activation. Master confirmation is revision-specific.
create table ges_private.course_confirmations(
 course_id text primary key references public.ges_courses(id) on delete cascade,
 revision bigint not null, confirmed_by uuid not null, confirmed_at timestamptz not null default now()
);
create table ges_private.course_requests(
 group_id uuid not null references public.ges_groups(id) on delete cascade,
 request_key text not null, requested_name text not null,
 course_id text references public.ges_courses(id), primary key(group_id,request_key)
);
create index course_requests_course on ges_private.course_requests(course_id);
alter table ges_private.course_confirmations enable row level security;
alter table ges_private.course_requests enable row level security;
revoke all on ges_private.course_confirmations,ges_private.course_requests from public,anon,authenticated;

create function ges_private.course_name_key(p_name text) returns text language sql immutable set search_path='' as $$
 select btrim(regexp_replace(regexp_replace(lower(btrim(p_name)), '[[:space:]]+(golf club|golf course|country club|gc|cc)$','','i'),'[[:space:]]+',' ','g'));
$$;
create function ges_private.sync_course_requests() returns trigger language plpgsql security definer set search_path='' as $$
declare cid text; label text; k text; kept text[]='{}'; found_ids text[];
begin
 foreach cid in array new.requested_course_ids loop
  select name into label from public.ges_courses where id=cid;
  k='course:'||cid;kept=array_append(kept,k);
  insert into ges_private.course_requests values(new.id,k,coalesce(label,cid),cid) on conflict(group_id,request_key) do update set requested_name=excluded.requested_name,course_id=excluded.course_id;
 end loop;
 for label in select btrim(v) from regexp_split_to_table(coalesce(new.additional_courses,''),E'\\r?\\n') v where btrim(v)<>'' loop
  k='name:'||ges_private.course_name_key(label);kept=array_append(kept,k);
  select array_agg(id) into found_ids from public.ges_courses where details->>'available' is distinct from 'false' and ges_private.course_name_key(name)=ges_private.course_name_key(split_part(label,' · ',1));
  cid=case when cardinality(found_ids)=1 then found_ids[1] else null end;
  insert into ges_private.course_requests values(new.id,k,label,cid) on conflict(group_id,request_key) do update set requested_name=excluded.requested_name;
 end loop;
 delete from ges_private.course_requests where group_id=new.id and not(request_key=any(kept));
 return new;
end $$;
create trigger sync_group_course_requests after insert or update of requested_course_ids,additional_courses on public.ges_groups for each row execute function ges_private.sync_course_requests();
-- Preserve the access already approved for existing active customers. No course cards are modified.
insert into ges_private.course_confirmations(course_id,revision,confirmed_by,confirmed_at)
 select distinct c.id,c.revision,g.reviewed_by,coalesce(g.reviewed_at,now()) from public.ges_groups g join public.ges_courses c on c.id=any(g.requested_course_ids) where g.setup_status='active' and g.reviewed_by is not null on conflict do nothing;
update public.ges_groups set requested_course_ids=requested_course_ids;

create function ges_private.ready_course_ids(p_group uuid) returns text[] language sql stable security definer set search_path='' as $$
 select coalesce(array_agg(distinct c.id),'{}') from ges_private.course_requests r join public.ges_courses c on c.id=r.course_id join ges_private.course_confirmations f on f.course_id=c.id and f.revision=c.revision where r.group_id=p_group and c.details->>'available' is distinct from 'false';
$$;
create function ges_private.event_course_ids(p_group uuid,p_event uuid) returns text[] language sql stable security definer set search_path='' as $$
 select array(select distinct v from unnest(ges_private.ready_course_ids(p_group) || coalesce((select array_agg(e.event_data->'event'->>('course'||d)) from ges_private.live_events e cross join lateral generate_series(1,coalesce((e.event_data->'event'->>'days')::int,0)) d where e.draft_id=p_event and e.group_id=p_group),'{}')) v);
$$;
create function public.ges_course_requests(p_group_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if not public.ges_can_setup(p_group_id) then raise exception 'Group access denied' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('key',r.request_key,'requested_name',r.requested_name,'course_id',r.course_id,'name',coalesce(c.name,r.requested_name),'revision',c.revision,'confirmed',coalesce(f.revision=c.revision,false) and c.details->>'available' is distinct from 'false') order by coalesce(c.name,r.requested_name)) from (select distinct on(coalesce(course_id,request_key)) * from ges_private.course_requests where group_id=p_group_id order by coalesce(course_id,request_key),request_key) r left join public.ges_courses c on c.id=r.course_id left join ges_private.course_confirmations f on f.course_id=c.id),'[]');
end $$;
create function public.ges_review_requested_course(p_group_id uuid,p_key text,p_course_id text,p_confirm boolean,p_expected_revision bigint,p_course_revision bigint) returns void language plpgsql security definer set search_path='' as $$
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
create function public.ges_create_requested_course(p_group_id uuid,p_key text,p_expected_revision bigint) returns text language plpgsql security definer set search_path='' as $$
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
create function public.ges_save_confirmed_course(p_course_id text,p_expected_updated_at timestamptz,p_name text,p_details jsonb,p_confirm boolean) returns jsonb language plpgsql security definer set search_path='' as $$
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

CREATE OR REPLACE FUNCTION public.ges_activate_group(p_group_id uuid, p_expected_revision bigint, p_checked_course_ids text[], p_additional_checked boolean)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare target public.ges_groups; clean jsonb;
begin
 if auth.uid() is null or not public.ges_is_owner() then raise exception 'Owner approval required' using errcode='42501'; end if;
 select * into target from public.ges_groups where id=p_group_id for update;
 if not found then raise exception 'Group not found'; end if;
 if target.setup_revision is distinct from p_expected_revision then raise exception 'Setup changed. Refresh and review the current request.' using errcode='PT409'; end if;
 if not target.enabled or target.archived_at is not null or target.setup_status<>'pending_review' then raise exception 'An enabled group with a submitted setup is required'; end if;
 if cardinality(coalesce(p_checked_course_ids,'{}'))>0 and not(coalesce(p_checked_course_ids,'{}') <@ ges_private.ready_course_ids(target.id)) then raise exception 'Confirm each selected course before activation';end if;
 clean=ges_private.validate_player_list(target.requested_players,target.golfer_count);
 update public.ges_groups set setup_status='active',setup_revision=setup_revision+1,reviewed_by=auth.uid(),reviewed_at=now() where id=p_group_id;
 perform ges_private.apply_player_list(p_group_id,clean);
end; $function$
;

create or replace function public.ges_can_edit_course(p_id text) returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and (public.ges_is_owner() or exists(select 1 from public.ges_groups g where g.enabled and g.setup_status='active' and p_id=any(ges_private.ready_course_ids(g.id)) and public.ges_can_access(g.id)));
$$;

CREATE OR REPLACE FUNCTION public.golf_master_catalogue()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$begin
 if public.ges_verified_account() is not true then raise exception 'Verified sign-in required' using errcode='42501';end if;
 return coalesce((select jsonb_agg(jsonb_build_object('id',c.id,'name',c.name,'revision',c.revision,'updated_at',c.updated_at,'planning_confirmed',exists(select 1 from ges_private.course_confirmations f where f.course_id=c.id and f.revision=c.revision),'details',case when public.ges_can_edit_course(c.id) then c.details else jsonb_build_object('country',coalesce(c.details->>'country','Australia'),'state',c.details->>'state','region',c.details->>'region','available',c.details->>'available' is distinct from 'false') end) order by c.name) from public.ges_courses c where c.details->>'available' is distinct from 'false' or public.ges_can_edit_course(c.id)),'[]');end $function$
;

CREATE OR REPLACE FUNCTION public.ges_save_event(p_event_id uuid, p_expected_revision bigint, p_name text, p_date date, p_field_size integer, p_planning_data jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare target public.ges_events;result bigint;allowed text[];plan jsonb;payload jsonb;cid text;s jsonb;c public.ges_courses;doc jsonb;snapshots jsonb='[]';saved_at timestamptz;saved_revision bigint;
begin
 select * into target from public.ges_events where id=p_event_id for update;
 if not found or not public.ges_can_access(target.group_id) then raise exception 'Group access denied' using errcode='42501';end if;
 if target.status<>'draft' then raise exception 'Completed event planning is read-only';end if;
 if target.revision is distinct from p_expected_revision then raise exception 'Event changed on another device. Refresh before saving.' using errcode='PT409';end if;
 payload=p_planning_data;plan=payload->'event';
 if pg_column_size(payload)>1500000 or jsonb_typeof(payload) is distinct from 'object' then raise exception 'Invalid draft';end if;
 if plan is not null then
  if jsonb_typeof(plan)<>'object' then raise exception 'Invalid event plan';end if;
  select ges_private.event_course_ids(id,target.id) into allowed from public.ges_groups where id=target.group_id and enabled and setup_status='active';
  if not public.ges_plan_courses_allowed(plan,allowed) then raise exception 'Choose owner-approved courses before saving';end if;
  if coalesce((plan->>'days')::integer,0) not between 1 and 7 then raise exception 'Choose 1–7 playing days';end if;
  for cid in select distinct plan->>('course'||day) from generate_series(1,(plan->>'days')::integer) day loop
   doc=null;saved_at=null;saved_revision=null;
   select value into s from jsonb_array_elements(coalesce(payload->'courseSnapshots','[]')) where value->>'id'=cid;
   if s is null then select value into s from jsonb_array_elements(coalesce(target.planning_data->'courseSnapshots','[]')) where value->>'id'=cid;end if;
   if s is not null then
    select data,h.saved_at,h.revision into doc,saved_at,saved_revision from golf_master_private.history h where h.course_id=cid and (case when s->>'revision' is not null then h.revision=(s->>'revision')::bigint else h.saved_at=(s->>'updated_at')::timestamptz end);
    if doc is null then raise exception 'Saved course card could not be verified. Refresh draft course cards from master.';end if;
   else select * into c from public.ges_courses where id=cid;doc=c.details;saved_at=c.updated_at;saved_revision=c.revision;end if;
   if doc is null then raise exception 'Course unavailable';end if;
   snapshots=snapshots||jsonb_build_array(jsonb_build_object('id',cid,'name',doc->>'name','details',doc,'updated_at',saved_at,'revision',saved_revision));
  end loop;
  payload=jsonb_set(payload,'{courseSnapshots}',snapshots);
 end if;
 update public.ges_events set name=trim(p_name),event_date=p_date,field_size=p_field_size,planning_data=payload,revision=revision+1,updated_at=now() where id=p_event_id returning revision into result;
 return result;
end;$function$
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
  if not exists(select 1 from public.ges_groups where id=e.group_id and enabled and setup_status='active') then raise exception 'Group access suspended' using errcode='42501'; end if;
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
  courses=golf_master_private.event_cards(plan,d.planning_data->'courseSnapshots');
  if eid is not null and (e.event_data->'event'->>'days') is not distinct from (plan->>'days') and not exists(select 1 from generate_series(1,(plan->>'days')::integer) day where (e.event_data->'event'->>('course'||day)) is distinct from (plan->>('course'||day))) then courses=e.event_data->'courses'; end if;
  payload=jsonb_build_object('event',plan,'players',players,'courses',courses);
  if eid is null then
   insert into ges_private.live_events(draft_id,group_id,name,event_data,status) values(d.id,g.id,plan->>'name',payload,case when coalesce((plan->>'locked')::boolean,false) then 'locked' else 'setup' end) returning * into e;eid=e.id;
  else
   if p_action='update' and e.revision is distinct from (p_args->>'expected_revision')::bigint then raise exception 'Published event changed. Refresh before updating.' using errcode='PT409'; end if;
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
  if expected is distinct from (p_args->>'expected_revision')::bigint then raise exception 'Scores changed on another device. Refresh before saving.' using errcode='PT409'; end if;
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

create function ges_private.match_new_course_requests() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.details->>'available' is distinct from 'false' and (select count(*) from public.ges_courses where details->>'available' is distinct from 'false' and ges_private.course_name_key(name)=ges_private.course_name_key(new.name))=1 then
 update ges_private.course_requests set course_id=new.id where course_id is null and ges_private.course_name_key(split_part(requested_name,' · ',1))=ges_private.course_name_key(new.name);
 end if;return new;
end $$;
create trigger match_new_course_requests after insert or update of name on public.ges_courses for each row execute function ges_private.match_new_course_requests();
revoke all on function ges_private.course_name_key(text),ges_private.sync_course_requests(),ges_private.ready_course_ids(uuid),ges_private.event_course_ids(uuid,uuid),ges_private.match_new_course_requests() from public,anon,authenticated;
-- Existing public wrappers call private helpers as their owner. Preserve direct authenticated private-schema use only where explicitly pre-existing grants require it.
revoke all on function public.ges_course_requests(uuid),public.ges_review_requested_course(uuid,text,text,boolean,bigint,bigint),public.ges_create_requested_course(uuid,text,bigint),public.ges_save_confirmed_course(text,timestamptz,text,jsonb,boolean) from public,anon;
grant execute on function public.ges_course_requests(uuid),public.ges_review_requested_course(uuid,text,text,boolean,bigint,bigint),public.ges_create_requested_course(uuid,text,bigint),public.ges_save_confirmed_course(text,timestamptz,text,jsonb,boolean) to authenticated;
