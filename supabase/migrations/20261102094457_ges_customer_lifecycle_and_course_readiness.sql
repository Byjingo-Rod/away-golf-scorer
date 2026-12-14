-- Customer enhancements: quality gates, non-disruptive approval changes, durable contacts and usage.
alter table public.ges_groups add column change_request_pending boolean not null default false,add column requested_golfer_count integer,add column approved_course_ids text[] not null default '{}',add column approved_course_revisions jsonb not null default '{}';

create or replace function ges_private.course_complete(doc jsonb) returns boolean language plpgsql immutable set search_path='' as $$
begin perform golf_master_private.validate(doc,true);return true;exception when others then return false;end;$$;

create or replace function ges_private.assert_playing_cards(plan jsonb,courses jsonb) returns void language plpgsql set search_path='' as $$
declare d int;pid text;actual text;category text;tee text;doc jsonb;data jsonb;field jsonb;
begin
 for d in 1..(plan->>'days')::int loop
  select value into doc from jsonb_array_elements(courses) where value->>'id'=plan->>('course'||d);
  field=coalesce(plan->'dayFields'->('day'||d),plan->'confirmed','[]');
  for pid in select jsonb_array_elements_text(field) loop
   if pid='system-no-partner' or plan->'dayAvailability'->pid->>d::text='false' then continue;end if;
   actual=coalesce(plan->'sharedPositions'->golf_safe_private.shared_slot(plan,pid)->>('day'||d),pid);
   category=case when coalesce(plan->>'courseCategoryVersion','') not in ('','0','false') and plan->'gaCategories'->>actual='women' then 'women' else 'men' end;
   data=case when category='women' then doc->'womenTeeData' else doc end;
   tee=coalesce(nullif(plan->'teeSelectionByCategory'->('day'||d)->>category,''),nullif(plan->'teeSelection'->>('day'||d),''),'middle');
   if data->>'needsReview'='true' or data->'teeScorecards'->tee is null then raise exception 'Day %: the selected % % tee requires a complete verified scorecard',d,category,tee using errcode='22023';end if;
   perform golf_master_private.validate_category(jsonb_build_object('name',doc->>'name','teeScorecards',jsonb_build_object(tee,data->'teeScorecards'->tee),'teeDetails',jsonb_build_object(tee,data->'teeDetails'->tee)),true);
  end loop;
 end loop;
end;$$;

create or replace function ges_private.confirmed_course_ids(p_group uuid) returns text[] language sql stable security definer set search_path='' as $$
 with scoped as materialized(
  select course_id id from ges_private.course_requests where group_id=p_group and course_id is not null
  union select unnest(approved_course_ids) from public.ges_groups where id=p_group and change_request_pending
 ),eligible as materialized(
  select c.id,c.details from scoped k join public.ges_courses c on c.id=k.id left join ges_private.course_confirmations f on f.course_id=c.id
  where c.details->>'available' is distinct from 'false' and (
   f.revision=c.revision or exists(select 1 from ges_private.course_requests r where r.group_id=p_group and r.course_id=c.id and r.legacy_revision=c.revision)
   or exists(select 1 from public.ges_groups g where g.id=p_group and g.change_request_pending and c.id=any(g.approved_course_ids) and g.approved_course_revisions->>c.id=c.revision::text))
 ) select coalesce(array_agg(id),'{}') from eligible where ges_private.course_complete(details);
$$;

create or replace function ges_private.ready_course_ids(p_group uuid) returns text[] language sql stable security definer set search_path='' as $$
 select array(select cid from unnest(ges_private.confirmed_course_ids(p_group))cid join public.ges_groups g on g.id=p_group where not g.change_request_pending or cid=any(g.approved_course_ids));
$$;

CREATE OR REPLACE FUNCTION ges_private.project_master_courses(p_rows jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
   if ges_private.course_complete(doc) and ges_private.course_complete(old.details) then
    update public.ges_groups set approved_course_revisions=jsonb_set(approved_course_revisions,array[cid],to_jsonb(saved.revision)) where change_request_pending and approved_course_revisions->>cid=old.revision::text;
   update ges_private.course_confirmations set revision=saved.revision where course_id=cid and revision=old.revision;
   update ges_private.course_requests set legacy_revision=saved.revision where course_id=cid and legacy_revision=old.revision;
   else
    delete from ges_private.course_confirmations where course_id=cid;update ges_private.course_requests set legacy_revision=null where course_id=cid;update ges_private.away_course_confirmations set confirmed=false,updated_at=clock_timestamp() where course_id=cid;
   end if;
  else
   update public.ges_courses set master_revision=source_revision where id=cid returning * into saved;
  end if;
  result=result||jsonb_build_array(jsonb_build_object('id',row->>'id','reference_revision',saved.revision,'master_revision',source_revision));
 end loop;
 perform set_config('golf.course_projection',previous_flag,true);
 return result;
end;$function$
;
CREATE OR REPLACE FUNCTION public.ges_submit_setup(p_group_id uuid, p_expected_revision bigint, p_golfer_count integer, p_course_ids text[], p_additional_courses text)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare target public.ges_groups; ids text[];
begin
 if not public.ges_can_setup(p_group_id) then raise exception 'Group access denied' using errcode='42501'; end if;
 select * into target from public.ges_groups where id=p_group_id for update;
 if not found or not target.enabled then raise exception 'Group access suspended' using errcode='42501'; end if;
 if target.setup_revision is distinct from p_expected_revision then raise exception 'Setup changed. Refresh before submitting.' using errcode='40001'; end if;
 if target.group_name_pending then raise exception 'Preferred Group Name required. Refresh the app and complete setup.';end if;
 if p_golfer_count is null or p_golfer_count not between 1 and 10000 then raise exception 'Enter the number of golfers in your group'; end if;
 select coalesce(array_agg(distinct v order by v),'{}') into ids from unnest(coalesce(p_course_ids,'{}')) v;
 if exists(select 1 from unnest(ids) v where v is null or not exists(select 1 from public.ges_courses c where c.id=v)) then raise exception 'Choose courses from the included list'; end if;
 if exists(select 1 from unnest(ids) v join public.ges_courses c on c.id=v where c.details->>'available'='false' and not (v=any(coalesce(target.requested_course_ids,'{}'::text[])))) then raise exception 'A selected course is no longer available for new requests. Refresh the course list or ask the owner to review it.';end if;
 if cardinality(ids)=0 and trim(coalesce(p_additional_courses,''))='' then raise exception 'Select a course or request another course'; end if;

 update public.ges_groups set golfer_count=case when target.setup_status='active' then target.golfer_count else p_golfer_count end,requested_golfer_count=p_golfer_count,
 approved_course_revisions=case when target.setup_status='active' and not target.change_request_pending then coalesce((select jsonb_object_agg(c.id,c.revision) from public.ges_courses c where c.id=any(ges_private.ready_course_ids(p_group_id))),'{}') else target.approved_course_revisions end,
 approved_course_ids=case when target.setup_status='active' and not target.change_request_pending then array(select distinct course_id from ges_private.course_requests where group_id=p_group_id and course_id is not null) else target.approved_course_ids end,change_request_pending=target.setup_status='active',requested_course_ids=ids,
 additional_courses=trim(coalesce(p_additional_courses,'')),setup_status=case when target.setup_status='active' then 'active' else 'pending_review' end,
 setup_revision=setup_revision+1,submitted_by=auth.uid(),submitted_at=now(),reviewed_by=null,reviewed_at=null where id=p_group_id;
end; $function$
;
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
 if target.setup_revision is distinct from p_expected_revision then raise exception 'Setup changed. Refresh and review the current request.' using errcode='40001'; end if;
 if not target.enabled or target.archived_at is not null or not(target.setup_status='pending_review' or (target.setup_status='active' and target.change_request_pending)) then raise exception 'An enabled group with a submitted setup is required'; end if;
 if cardinality(coalesce(p_checked_course_ids,'{}'))>0 and not(coalesce(p_checked_course_ids,'{}') <@ ges_private.confirmed_course_ids(target.id)) then raise exception 'Confirm each selected course before activation';end if;
 clean=ges_private.validate_player_list(target.requested_players,coalesce(target.requested_golfer_count,target.golfer_count));
 if exists(select 1 from ges_private.live_events where group_id=p_group_id and status not in ('archived','complete') and (event_data->'event'->>'fieldSize')::int>coalesce(target.requested_golfer_count,target.golfer_count)) then raise exception 'Archive or finish the larger active event before reducing this allowance';end if;
 update public.ges_groups set setup_status='active',golfer_count=coalesce(target.requested_golfer_count,target.golfer_count),change_request_pending=false,approved_course_ids=array(select distinct course_id from ges_private.course_requests where group_id=p_group_id and course_id is not null),setup_revision=setup_revision+1,reviewed_by=auth.uid(),reviewed_at=now() where id=p_group_id;
 perform ges_private.apply_player_list(p_group_id,clean);
end; $function$
;
create or replace function ges_private.ges_course_requests(p_group_id uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare confirmed text[];
begin
 if not public.ges_can_setup(p_group_id) then raise exception 'Group access denied' using errcode='42501';end if;
 confirmed=ges_private.confirmed_course_ids(p_group_id);
 return coalesce((select jsonb_agg(jsonb_build_object('key',r.request_key,'requested_name',r.requested_name,'course_id',r.course_id,'name',coalesce(c.name,r.requested_name),'revision',c.revision,'confirmed',c.id=any(confirmed),'approved',not g.change_request_pending or c.id=any(g.approved_course_ids),'prior_approval',r.prior_approval) order by coalesce(c.name,r.requested_name)) from(
 select distinct on(coalesce(course_id,request_key)) request_key,requested_name,course_id,false prior_approval from ges_private.course_requests where group_id=p_group_id order by coalesce(course_id,request_key),request_key
 )r left join public.ges_courses c on c.id=r.course_id join public.ges_groups g on g.id=p_group_id),'[]') ||
 coalesce((select jsonb_agg(jsonb_build_object('key','approved:'||c.id,'requested_name',c.name,'name',c.name,'course_id',c.id,'revision',c.revision,'confirmed',c.id=any(confirmed),'approved',true,'prior_approval',true)) from public.ges_groups g join public.ges_courses c on c.id=any(g.approved_course_ids) where g.id=p_group_id and g.change_request_pending and not exists(select 1 from ges_private.course_requests q where q.group_id=g.id and q.course_id=c.id)),'[]');
end;$$;

CREATE OR REPLACE FUNCTION ges_private.live_call(p_action text, p_args jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare eid uuid; e ges_private.live_events; d public.ges_events;g public.ges_groups;pid text; tok uuid;is_owner boolean;is_member boolean;is_spectator boolean;payload jsonb;plan jsonb;players jsonb;row jsonb;courses jsonb;result jsonb;expected bigint;day_no integer;cards jsonb;
begin
 if p_action in ('create','update','sync_players','archive','release','save_score','correct_score','safe_retain','safe_list','safe_status','safe_resolve','load','load_round','confirm') then eid=(p_args->>'event_id')::uuid; end if;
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
  if p_action in ('load','load_round','invitation','safe_list','safe_status') then select * into e from ges_private.live_events where id=eid;
  else select * into e from ges_private.live_events where id=eid for update;end if;
 end if;
 if eid is not null then
  is_owner=ges_private.live_owner(eid);
  tok=nullif(p_args->>'token','')::uuid;
  is_member=tok is not null and exists(select 1 from ges_private.live_players where event_id=eid and token=tok);
  is_spectator=tok is not null and exists(select 1 from ges_private.live_spectators where event_id=eid and token=tok);
  if not exists(select 1 from public.ges_groups where id=e.group_id and enabled and setup_status='active' and archived_at is null) then raise exception 'Group access suspended' using errcode='42501'; end if;
 end if;
 if p_action='confirm' then
  if not coalesce(is_owner,false) then raise exception 'Organiser access required' using errcode='42501';end if;
  plan=p_args->'payload'->'event';row=plan->'finalResults';
  if nullif(row->>'confirmedAt','') is null or jsonb_typeof(row->'outcomes') is distinct from 'object' then raise exception 'Invalid sign-off request';end if;
  perform (row->>'confirmedAt')::timestamptz;
  if e.event_data->'event'->'finalResults'->>'cloudAcceptedAt' is not null then
   return jsonb_build_object('revision',e.revision,'saved_data',e.event_data);
  end if;
  if exists(select 1 from ges_private.event_signoffs where event_id=eid and request_at=(row->>'confirmedAt')::timestamptz) or e.event_data->'event'->'lastFinalResults'->>'confirmedAt'=row->>'confirmedAt' then raise exception 'Results changed. Review and confirm with a new sign-off';end if;
  if e.revision is distinct from (p_args->>'expected_revision')::bigint then raise exception 'Event changed. Reload before confirming results' using errcode='40001';end if;
  cards=golf_safe_private.assert_event_complete(eid,e.event_data);
  if p_args->'score_revisions' is distinct from cards then raise exception 'Scorecards changed. Reload before confirming results' using errcode='40001';end if;
  row=jsonb_build_object('scoringRulesVersion',2,'confirmedAt',row->>'confirmedAt','outcomes',row->'outcomes','confirmedBy',auth.uid(),'acceptedScoreRevisions',cards,'cloudAcceptedAt',clock_timestamp(),'receiptId',gen_random_uuid());
  payload=e.event_data;
  if payload->'event'->'finalResults' is not null then payload=jsonb_set(payload,'{event,lastFinalResults}',payload->'event'->'finalResults');end if;
  payload=jsonb_set(jsonb_set(payload,'{event,finalResults}',row),'{event,status}','"complete"');
  update ges_private.live_events set event_data=payload,status=case when status='archived' then 'archived' else 'complete' end,revision=revision+1,updated_at=now() where id=eid returning revision into expected;
  insert into ges_private.event_signoffs(id,event_id,request_at,actor,event_revision,score_revisions,results) values((row->>'receiptId')::uuid,eid,(row->>'confirmedAt')::timestamptz,auth.uid(),expected,cards,row);
  update public.ges_events set status=case when status='archived' then 'archived' else 'complete' end,planning_data=jsonb_set(planning_data,'{event}',payload->'event'),results_data=row,revision=revision+1,updated_at=now() where id=e.draft_id;
  return jsonb_build_object('revision',expected,'saved_data',payload);
 end if;
 if p_action in ('create','update') then
  if p_action='update' and not coalesce(is_owner,false) then raise exception 'Organiser access required' using errcode='42501'; end if;
  if p_action='update' then select * into d from public.ges_events where id=e.draft_id for update;select * into g from public.ges_groups where id=d.group_id; end if;
  payload=p_args->'payload';plan=payload->'event';players=payload->'players';
if p_action='update' and e.revision is distinct from (p_args->>'expected_revision')::bigint then raise exception 'Published event changed. Refresh before updating.' using errcode='40001'; end if;

  if eid is not null and e.status='archived' then
   if p_action<>'update' or not coalesce((p_args->>'archived_review')::boolean,false) then raise exception 'Archived publication cannot be reused. Create the next event instead';end if;
   if (plan-array['manualScorecards','organiserCorrections','finalResults','lastFinalResults','status','historyRecordedAt']) is distinct from ((e.event_data->'event')-array['manualScorecards','organiserCorrections','finalResults','lastFinalResults','status','historyRecordedAt']) then raise exception 'Archived review may change only recorded results';end if;
  end if;
  if plan->'finalResults' is not null and plan->'finalResults' is distinct from e.event_data->'event'->'finalResults' then raise exception 'Use atomic final sign-off before marking an event complete' using errcode='42501';end if;
  if plan->>'status' in ('complete','completed') and e.event_data->'event'->'finalResults' is null then raise exception 'Atomic final sign-off required' using errcode='42501';end if;
  if e.event_data->'event'->'finalResults' is not null then
   if (plan-array['finalResults','lastFinalResults','status','historyRecordedAt','joinCode']) is distinct from ((e.event_data->'event')-array['finalResults','lastFinalResults','status','historyRecordedAt','joinCode']) then
    perform ges_private.invalidate_signoff(eid);
    select * into e from ges_private.live_events where id=eid;
    plan=jsonb_set((plan-'finalResults')||jsonb_build_object('lastFinalResults',e.event_data->'event'->'lastFinalResults'),'{status}','"locked"');
   else plan=plan||jsonb_build_object('finalResults',e.event_data->'event'->'finalResults','status','complete');end if;
  end if;
  if jsonb_typeof(plan) is distinct from 'object' or jsonb_typeof(players) is distinct from 'array' or pg_column_size(payload)>1500000 then raise exception 'Invalid event publication'; end if;
  if not public.ges_plan_courses_allowed(plan,ges_private.event_course_ids(g.id,d.id)) then raise exception 'Only approved courses may be published'; end if;
  if coalesce((plan->>'fieldSize')::integer,0) not between 1 and least(60,greatest(g.golfer_count,coalesce((e.event_data->'event'->>'fieldSize')::int,0))) or jsonb_array_length(players)=0 or (select count(distinct golf_safe_private.shared_slot(plan,value->>'id')) from jsonb_array_elements(players))>greatest(g.golfer_count,coalesce((e.event_data->'event'->>'fieldSize')::int,0)) then raise exception 'Publish between 1 and % approved active golfers',least(60,greatest(g.golfer_count,coalesce((e.event_data->'event'->>'fieldSize')::int,0))); end if;
  if (select count(distinct value->>'id') from jsonb_array_elements(players))<>jsonb_array_length(players) then raise exception 'Duplicate players in publication'; end if;
  for row in select value from jsonb_array_elements(players) loop
   if not exists(select 1 from public.ges_players where id::text=row->>'id' and group_id=g.id and (active or golf_safe_private.shared_slot(plan,row->>'id')<>row->>'id')) then raise exception 'Publication includes a player outside the active group'; end if;
  end loop;
  if eid is not null then perform golf_safe_private.validate_round_settings(eid,e.event_data->'event',plan);end if;
  if p_action='update' then
   perform golf_safe_private.validate_substitution(e.event_data->'event',plan,(select coalesce(jsonb_agg(jsonb_build_object('day',day,'score_data',score_data)),'[]') from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where event_id=eid));
  end if;
  perform golf_safe_private.validate_shared_positions(e.event_data->'event',plan,players,least((plan->>'fieldSize')::integer,greatest(g.golfer_count,coalesce((e.event_data->'event'->>'fieldSize')::int,0))));
  -- Rebuild public-facing player and course records from trusted records. Contacts stay private.
  select jsonb_agg(jsonb_build_object('id',p.id,'name',coalesce((plan->'playerSubstitutions'->(p.id::text))->-1->'replacement'->>'name',p.name),'ga',plan->'gaHandicaps'->(p.id::text),'rosterActive',true,'golfLink','','homeClub','','notes','')) into players from public.ges_players p where p.group_id=g.id and p.id::text in (select value->>'id' from jsonb_array_elements(payload->'players'));
  if eid is null then perform ges_private.assert_current_course_snapshots(plan,d.planning_data->'courseSnapshots');end if;
  courses=golf_master_private.event_cards(plan,d.planning_data->'courseSnapshots');
  if eid is not null then select jsonb_agg(coalesce((select old_card from jsonb_array_elements(e.event_data->'courses')old_card where old_card->>'id'=new_card->>'id' and exists(select 1 from generate_series(1,(e.event_data->'event'->>'days')::integer)as ds(day_index) where golf_safe_private.scoring_started(eid,ds.day_index) and old_card->>'id'=e.event_data->'event'->>('course'||ds.day_index)) limit 1),new_card)) into courses from jsonb_array_elements(courses)new_card;end if;
  if eid is not null and exists(select 1 from jsonb_array_elements(e.event_data->'courses') old_card where exists(select 1 from generate_series(1,(e.event_data->'event'->>'days')::integer)as ds(day_index) where golf_safe_private.scoring_started(eid,ds.day_index) and old_card->>'id'=e.event_data->'event'->>('course'||ds.day_index)) and not exists(select 1 from jsonb_array_elements(courses)new_card where new_card=old_card)) then raise exception 'Scored course cards are frozen' using errcode='42501';end if;
  if eid is not null and (e.event_data->'event'->>'days') is not distinct from (plan->>'days') and not exists(select 1 from generate_series(1,(plan->>'days')::integer) day where (e.event_data->'event'->>('course'||day)) is distinct from (plan->>('course'||day))) then courses=e.event_data->'courses'; end if;
  perform ges_private.assert_playing_cards(plan,courses);
  payload=jsonb_build_object('event',plan,'players',players,'courses',courses);
  if eid is null then
   insert into ges_private.live_events(draft_id,group_id,name,event_data,status) values(d.id,g.id,plan->>'name',payload,case when plan->'finalResults'->>'cloudAcceptedAt' is not null then 'complete' when coalesce((plan->>'locked')::boolean,false) then 'locked' else 'setup' end) returning * into e;eid=e.id;
  else
   if payload is not distinct from e.event_data then return jsonb_build_object('event_id',eid,'id',eid,'join_code',e.join_code,'revision',e.revision,'saved_data',e.event_data,'draft_revision',d.revision);end if;
   insert into golf_safe_private.corrections(event_id,actor,reason,before_data,after_data) values(eid,auth.uid(),'Organiser event plan update',e.event_data,payload);
   update ges_private.live_events set event_data=payload,name=plan->>'name',status=case when e.status='archived' then 'archived' when plan->'finalResults'->>'cloudAcceptedAt' is not null then 'complete' when coalesce((plan->>'locked')::boolean,false) then 'locked' else 'setup' end,revision=revision+1,updated_at=now() where id=eid returning * into e;
  end if;
  insert into ges_private.live_players(event_id,player_id,display_name,player_data) select eid,value->>'id',value->>'name',jsonb_build_object('dailyHandicaps',p_args->'player_rows') from jsonb_array_elements(players) on conflict(event_id,player_id) do update set display_name=excluded.display_name;
  -- Retain connected historical rows once scoring exists; never silently delete scores.
  if exists(select 1 from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where s.event_id=eid and s.scorer_player_id not in(select value->>'id' from jsonb_array_elements(players))) then raise exception 'Players with saved scores cannot be removed from a published event'; end if;
  delete from ges_private.live_players where event_id=eid and player_id not in(select value->>'id' from jsonb_array_elements(players));
  update public.ges_events set status=case when e.status='archived' then 'archived' when plan->'finalResults'->>'cloudAcceptedAt' is not null then 'complete' else 'draft' end,name=plan->>'name',event_date=(plan->>'date')::date,field_size=(plan->>'fieldSize')::integer,planning_data=jsonb_set(planning_data,'{event}',plan),revision=revision+1,updated_at=now() where id=d.id;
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
  tok=gen_random_uuid();insert into ges_private.live_spectators(event_id,token) values(eid,tok);return jsonb_build_object('event_id',eid,'token',tok);
 elsif p_action='load_round' then
  pid=p_args->>'player_id';day_no=(p_args->>'day')::integer;
  if not coalesce(is_owner,false) and not exists(select 1 from ges_private.live_players where event_id=eid and player_id=pid and token=tok) then raise exception 'Own scorecard connection required' using errcode='42501';end if;
  if day_no is null or day_no not between 1 and coalesce((e.event_data->'event'->>'days')::integer,1) then raise exception 'Invalid score day' using errcode='22023';end if;
  select to_jsonb(s) into result from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores)s where event_id=eid and day=day_no and scorer_player_id=pid;
  return result;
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
  if not coalesce(is_owner,false) and not golf_safe_private.scoring_is_open(e.event_data->'event',day_no) then raise exception 'Scoring has not opened yet' using errcode='42501';end if;
  select revision into expected from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) all_scores where event_id=eid and day=day_no and scorer_player_id=pid;
  if expected is distinct from (p_args->>'expected_revision')::bigint then raise exception 'Scores changed on another device. Refresh before saving.' using errcode='40001'; end if;
  select score_data into row from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where event_id=eid and day=day_no and scorer_player_id=pid;
  if row is not distinct from p_args->'score_data' then return jsonb_build_object('revision',expected,'saved_data',row);end if;
  if p_action='correct_score' then
   insert into golf_safe_private.corrections(event_id,day,player_id,actor,reason,before_data,after_data) values(eid,day_no,pid,auth.uid(),p_args->>'reason',row,p_args->'score_data');
  elsif golf_safe_private.closed(e.event_data->'event',day_no,pid,row) then raise exception 'GOLF_CLOSED: Card accepted. Use organiser correction.' using errcode='42501';end if;
  perform golf_safe_private.validate_score(p_args->'score_data',(e.event_data->'event')||jsonb_build_object('_scoreAcceptanceCourses',e.event_data->'courses'),pid,day_no,coalesce(is_owner,false));
  if not coalesce(is_owner,false) then
   select jsonb_object_agg(scorer_player_id,score_data) into cards from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where event_id=eid and day=day_no;
   perform golf_safe_private.guard_player(p_args->'score_data',row,(e.event_data->'event')||jsonb_build_object('_scoreAcceptanceCourses',e.event_data->'courses'),pid,day_no,coalesce(cards,'{}'));
  end if;

  if day_no>2 then insert into ges_private.live_trip_scores(event_id,day,scorer_player_id,score_data) values(eid,day_no,pid,p_args->'score_data') on conflict(event_id,day,scorer_player_id) do update set score_data=excluded.score_data,revision=live_trip_scores.revision+1,updated_at=now() returning jsonb_build_object('revision',revision,'updated_at',updated_at,'saved_data',score_data) into result; else insert into ges_private.live_scores(event_id,day,scorer_player_id,score_data) values(eid,day_no,pid,p_args->'score_data') on conflict(event_id,day,scorer_player_id) do update set score_data=excluded.score_data,revision=live_scores.revision+1,updated_at=now() returning jsonb_build_object('revision',revision,'updated_at',updated_at,'saved_data',score_data) into result;end if;if p_action='correct_score' then perform ges_private.invalidate_signoff(eid);end if;return result;
 elsif p_action in ('release','archive','sync_players') then
  if not coalesce(is_owner,false) then raise exception 'Organiser access required' using errcode='42501'; end if;
  if p_action='release' and exists(select 1 from golf_safe_private.conflicts where event_id=eid and player_id=p_args->>'player_id' and resolved_at is null) then raise exception 'Review the protected phone copy before releasing this connection' using errcode='42501';end if;
  if p_action='release' then update ges_private.live_players set token=null,joined_at=null where event_id=eid and player_id=p_args->>'player_id';return '{}';
  elsif p_action='archive' then perform ges_private.assert_archiveable(eid);update public.ges_events set status='archived',revision=revision+1,updated_at=now() where id=e.draft_id;update ges_private.live_events set status='archived',revision=revision+1,updated_at=now() where id=eid;return jsonb_build_object('id',eid,'name',e.name,'join_code',e.join_code);
  else return '{}';end if;
 elsif p_action='list' then
  if auth.uid() is null then return '[]'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'name',x.name,'join_code',x.join_code,'status',x.status,'updated_at',x.updated_at,'draft_id',x.draft_id) order by x.updated_at desc) from (select * from ges_private.live_events v where ges_private.live_owner(v.id) and (p_args->>'group_id' is null or v.group_id=(p_args->>'group_id')::uuid) and (case when coalesce((p_args->>'archived')::boolean,false) then v.status='archived' else v.status<>'archived' end) order by updated_at desc limit 100) x),'[]');
 end if;
 raise exception 'Unknown live event action';
end; $function$
;
revoke all on function ges_private.course_complete(jsonb),ges_private.assert_playing_cards(jsonb,jsonb),ges_private.confirmed_course_ids(uuid) from public,anon,authenticated;

create table ges_private.customer_records(
 group_id uuid primary key,customer_no text,group_name text not null,organiser_name text,contact_email text not null default '',contact_phone text not null default '',
 alternate_name text not null default '',alternate_email text not null default '',alternate_phone text not null default '',owner_notes text not null default '',
 revision bigint not null default 1,created_at timestamptz not null default now(),invitation_prepared_at timestamptz,invitation_sent_at timestamptz,
 first_setup_at timestamptz,activated_at timestamptz,archived_at timestamptz,operational_deleted_at timestamptz,updated_at timestamptz not null default now());
alter table ges_private.customer_records enable row level security;
revoke all on ges_private.customer_records from public,anon,authenticated;
create or replace function ges_private.has_entered_score(data jsonb) returns boolean language sql immutable set search_path='' as $$
 select nullif(data->'_finalScore'->>'confirmedAt','') is not null or exists(select 1 from jsonb_each(data)h where h.key~'^([1-9]|1[0-8])$' and coalesce(nullif(h.value->'self'->>'gross',''),nullif(h.value->'official'->>'gross',''),nullif(h.value->'self'->>'putts',''),nullif(h.value->'official'->>'putts',''),nullif(h.value->'ambrose'->>'drivePlayerId','')) is not null);
$$;
revoke all on function ges_private.has_entered_score(jsonb) from public,anon,authenticated;

create table ges_private.customer_event_use(
 event_id uuid primary key,group_id uuid not null references ges_private.customer_records(group_id),event_name text not null,event_date date,field_size integer,
 course_ids text[] not null default '{}',course_names text[] not null default '{}',created_at timestamptz,published_at timestamptz,scoring_started_at timestamptz,completed_at timestamptz,archived_at timestamptz,cancelled_at timestamptz,
 operational_deleted_at timestamptz,last_activity_at timestamptz,legacy_signoff boolean not null default false);
alter table ges_private.customer_event_use add column historical_dates_estimated boolean not null default false,add column requires_reconfirmation boolean not null default false;
alter table ges_private.customer_event_use enable row level security;
revoke all on ges_private.customer_event_use from public,anon,authenticated;

-- No cascading FK: a compact business record survives explicitly removed operational data.
insert into ges_private.customer_records(group_id,customer_no,group_name,organiser_name,contact_email,created_at,invitation_prepared_at,first_setup_at,activated_at,archived_at)
 select g.id,g.customer_no,g.name,g.organiser_name,coalesce((select case when count(distinct u.email)=1 then min(u.email) else '' end from public.ges_organisers m join auth.users u on u.id=m.user_id where m.group_id=g.id and m.enabled),''),g.created_at,
 (select min(created_at) from ges_private.customer_invitation_requests where group_id=g.id),g.submitted_at,g.reviewed_at,g.archived_at from public.ges_groups g;
insert into ges_private.customer_event_use(event_id,group_id,event_name,event_date,field_size,created_at,published_at,scoring_started_at,completed_at,archived_at,last_activity_at,legacy_signoff)
 select d.id,d.group_id,d.name,d.event_date,d.field_size,d.created_at,case when e.id is not null then coalesce(nullif(e.event_data->'event'->>'publishedAt','')::timestamptz,e.updated_at) end,
 (select min(updated_at) from(select * from ges_private.live_scores union all select * from ges_private.live_trip_scores)s where s.event_id=e.id and ges_private.has_entered_score(s.score_data)),
 coalesce(nullif(e.event_data->'event'->'finalResults'->>'cloudAcceptedAt',''),nullif(e.event_data->'event'->'lastFinalResults'->>'cloudAcceptedAt',''))::timestamptz,case when d.status='archived' then d.updated_at end,greatest(d.updated_at,e.updated_at,(select max(updated_at) from(select * from ges_private.live_scores union all select * from ges_private.live_trip_scores)s where s.event_id=e.id)),
 e.event_data->'event'->'finalResults'->>'confirmedAt' is not null and e.event_data->'event'->'finalResults'->>'cloudAcceptedAt' is null from public.ges_events d left join ges_private.live_events e on e.draft_id=d.id;

create or replace function ges_private.track_customer_record() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if tg_op='DELETE' then update ges_private.customer_records set operational_deleted_at=now(),archived_at=coalesce(archived_at,now()),updated_at=now(),revision=revision+1 where group_id=old.id;return old;end if;
 insert into ges_private.customer_records(group_id,customer_no,group_name,organiser_name,created_at,first_setup_at,activated_at,archived_at)
 values(new.id,new.customer_no,new.name,new.organiser_name,new.created_at,new.submitted_at,new.reviewed_at,new.archived_at)
 on conflict(group_id) do update set customer_no=excluded.customer_no,group_name=excluded.group_name,organiser_name=coalesce(customer_records.organiser_name,excluded.organiser_name),first_setup_at=coalesce(customer_records.first_setup_at,excluded.first_setup_at),activated_at=coalesce(customer_records.activated_at,excluded.activated_at),archived_at=excluded.archived_at,updated_at=now(),revision=customer_records.revision+1;
 return new;
end;$$;
create trigger track_customer_record after insert or update or delete on public.ges_groups for each row execute function ges_private.track_customer_record();
create or replace function ges_private.track_customer_event() returns trigger language plpgsql security definer set search_path='' as $$
declare eid uuid;gid uuid;draft uuid;accepted timestamptz;
begin
 if tg_table_name='ges_events' then
  if tg_op='DELETE' then update ges_private.customer_event_use set operational_deleted_at=now() where event_id=old.id;return old;end if;
  insert into ges_private.customer_event_use(event_id,group_id,event_name,event_date,field_size,created_at,last_activity_at,archived_at,cancelled_at)
  values(new.id,new.group_id,new.name,new.event_date,new.field_size,new.created_at,new.updated_at,case when new.status='archived' then new.updated_at end,case when new.planning_data->'event'->>'status'='cancelled' then new.updated_at end)
  on conflict(event_id) do update set event_name=excluded.event_name,event_date=excluded.event_date,field_size=excluded.field_size,last_activity_at=excluded.last_activity_at,archived_at=coalesce(customer_event_use.archived_at,excluded.archived_at),cancelled_at=coalesce(customer_event_use.cancelled_at,excluded.cancelled_at);
 elsif tg_table_name='live_events' then
  if tg_op='DELETE' then return old;end if;
  accepted=nullif(new.event_data->'event'->'finalResults'->>'cloudAcceptedAt','')::timestamptz;
  update ges_private.customer_event_use set published_at=coalesce(published_at,new.updated_at),completed_at=coalesce(completed_at,accepted),last_activity_at=new.updated_at,course_ids=array(select value->>'id' from jsonb_array_elements(new.event_data->'courses')),course_names=array(select value->>'name' from jsonb_array_elements(new.event_data->'courses')),requires_reconfirmation=new.event_data->'event'->'lastFinalResults' is not null and accepted is null,legacy_signoff=new.event_data->'event'->'finalResults'->>'confirmedAt' is not null and accepted is null where event_id=new.draft_id;
 else
  if tg_op='DELETE' then return old;end if;
  if not ges_private.has_entered_score(new.score_data) then return new;end if;
  select draft_id into draft from ges_private.live_events where id=new.event_id;
  update ges_private.customer_event_use set scoring_started_at=coalesce(scoring_started_at,new.updated_at),last_activity_at=new.updated_at where event_id=draft;
 end if;
 return new;
end;$$;
create trigger track_customer_event after insert or update or delete on public.ges_events for each row execute function ges_private.track_customer_event();
create trigger track_published_customer_event after insert or update on ges_private.live_events for each row execute function ges_private.track_customer_event();
create trigger track_customer_score after insert or update on ges_private.live_scores for each row execute function ges_private.track_customer_event();
create trigger track_customer_trip_score after insert or update on ges_private.live_trip_scores for each row execute function ges_private.track_customer_event();

create or replace function public.ges_customer_control(p_action text,p_args jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
declare owner boolean=public.ges_is_owner();gid uuid=nullif(p_args->>'groupId','')::uuid;r ges_private.customer_records;doc jsonb;email text;
begin
 if not owner and (gid is null or not public.ges_can_setup(gid)) then raise exception 'Customer access denied' using errcode='42501';end if;
 if p_action in ('list','get') then
  return coalesce((select jsonb_agg((to_jsonb(c)-case when owner then array[]::text[] else array['owner_notes'] end)||jsonb_build_object(
   'events_created',(select count(*) from ges_private.customer_event_use where group_id=c.group_id),
   'events_published',(select count(*) from ges_private.customer_event_use where group_id=c.group_id and published_at is not null),
   'events_completed',(select count(*) from ges_private.customer_event_use where group_id=c.group_id and completed_at is not null),
   'last_used_at',(select max(last_activity_at) from ges_private.customer_event_use where group_id=c.group_id and published_at is not null),
   'open_help',(select count(*) from public.ges_help_requests where group_id=c.group_id and status in ('open','assisting')),
   'needs_reconfirmation',(select count(*) from ges_private.customer_event_use where group_id=c.group_id and requires_reconfirmation),'pending_changes',coalesce((select change_request_pending from public.ges_groups where id=c.group_id),false)) order by c.group_name) from ges_private.customer_records c where (gid is null and owner) or c.group_id=gid),'[]');
 elsif p_action='usage' then
  return coalesce((select jsonb_agg(to_jsonb(u) order by event_date desc) from ges_private.customer_event_use u where group_id=gid),'[]');
 elsif p_action='save' then
  select * into r from ges_private.customer_records where group_id=gid for update;
  if not found or r.revision is distinct from (p_args->>'expectedRevision')::bigint then raise exception 'Contact changed. Refresh before saving' using errcode='40001';end if;
  doc=p_args->'contact';
  if jsonb_typeof(doc) is distinct from 'object' or pg_column_size(doc)>16000 then raise exception 'Invalid customer contact';end if;
  if not owner and doc ? 'owner_notes' then raise exception 'Owner notes are private' using errcode='42501';end if;
  email=btrim(coalesce(doc->>'contact_email',''));
  if length(btrim(coalesce(doc->>'organiser_name',''))) not between 1 and 100 or (email='' and btrim(coalesce(doc->>'contact_phone',''))='') then raise exception 'Enter the primary contact name and an email address or telephone number';end if;
  if email<>'' and (length(email)>254 or email !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$') then raise exception 'Enter a valid contact email';end if;
  if length(coalesce(doc->>'organiser_name',''))>100 or length(coalesce(doc->>'contact_phone',''))>50 or length(coalesce(doc->>'alternate_name',''))>100 or length(coalesce(doc->>'alternate_email',''))>254 or length(coalesce(doc->>'alternate_phone',''))>50 or length(coalesce(doc->>'owner_notes',''))>4000 then raise exception 'Contact field is too long';end if;
  if coalesce(doc->>'alternate_email','')<>'' and doc->>'alternate_email' !~ '^[^[:space:]@]+@[^[:space:]@]+[.][^[:space:]@]+$' then raise exception 'Enter a valid alternative email';end if;
  update ges_private.customer_records set organiser_name=btrim(coalesce(doc->>'organiser_name','')),contact_email=email,contact_phone=btrim(coalesce(doc->>'contact_phone','')),alternate_name=btrim(coalesce(doc->>'alternate_name','')),alternate_email=btrim(coalesce(doc->>'alternate_email','')),alternate_phone=btrim(coalesce(doc->>'alternate_phone','')),owner_notes=case when owner then coalesce(doc->>'owner_notes','') else owner_notes end,revision=revision+1,updated_at=now() where group_id=gid;
  return jsonb_build_object('saved',true);
 elsif p_action='mark_invitation_sent' then
  if not owner then raise exception 'Owner access required' using errcode='42501';end if;
  update ges_private.customer_records set invitation_sent_at=now(),revision=revision+1,updated_at=now() where group_id=gid;
  if not found then raise exception 'Customer not found';end if;
  return jsonb_build_object('recorded',true,'message','Marked sent by owner; delivery and reading are not verified');
 end if;
 raise exception 'Unknown customer action';
end;$$;
revoke all on function public.ges_customer_control(text,jsonb) from public,anon;
grant execute on function public.ges_customer_control(text,jsonb) to authenticated;
revoke all on function ges_private.track_customer_record(),ges_private.track_customer_event() from public,anon,authenticated;

update ges_private.customer_event_use set historical_dates_estimated=true where published_at is not null;
update ges_private.customer_event_use u set requires_reconfirmation=e.event_data->'event'->'lastFinalResults' is not null and e.event_data->'event'->'finalResults'->>'cloudAcceptedAt' is null,course_ids=array(select value->>'id' from jsonb_array_elements(e.event_data->'courses')),course_names=array(select value->>'name' from jsonb_array_elements(e.event_data->'courses')) from ges_private.live_events e where u.event_id=e.draft_id;
create or replace function ges_private.track_invitation_prepared() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update ges_private.customer_records set invitation_prepared_at=coalesce(invitation_prepared_at,new.created_at),contact_email=case when contact_email='' then coalesce((select email from auth.users where id=new.user_id),'') else contact_email end,updated_at=now(),revision=revision+1 where group_id=new.group_id;
 return new;
end;$$;
create trigger track_invitation_prepared after insert on ges_private.customer_invitation_requests for each row execute function ges_private.track_invitation_prepared();
revoke all on function ges_private.track_invitation_prepared() from public,anon,authenticated;

alter table ges_private.live_spectators add column created_at timestamptz not null default now(),add column last_seen_at timestamptz not null default now();

CREATE OR REPLACE FUNCTION public.ges_spectator_presence(p_event_id uuid, p_token uuid, p_active boolean DEFAULT true)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
begin
 if not exists(select 1 from ges_private.live_spectators where event_id=p_event_id and token=p_token) then
  raise exception 'Spectator connection required' using errcode='42501';
 end if;
 update ges_private.live_spectators set last_seen_at=now() where event_id=p_event_id and token=p_token;
 if p_active then
  insert into ges_private.spectator_presence(event_id,token,last_seen) values(p_event_id,p_token,now())
  on conflict(event_id,token) do update set last_seen=excluded.last_seen;
 else
  delete from ges_private.spectator_presence where event_id=p_event_id and token=p_token;
 end if;
end $function$

;

create or replace function ges_private.retention_candidates(age_days integer) returns jsonb language sql stable set search_path='' as $$
 with eligible as (
 select 'review' kind,c.id,pg_column_size(to_jsonb(c)) bytes,c.event_id parent_id from golf_safe_private.conflicts c join ges_private.live_events e on e.id=c.event_id
 where c.resolved_at<now()-make_interval(days=>age_days) and e.status='archived' and e.event_data->'event'->'finalResults'->>'cloudAcceptedAt' is not null
 and (c.base_data is not null or c.local_data<>'{}' or c.remote_data<>'{}' or c.original_remote is not null)
 and not exists(select 1 from golf_safe_private.conflicts x where x.event_id in (e.id,e.draft_id) and x.resolved_at is null)
 union all select 'notification',id,pg_column_size(to_jsonb(j))+(select coalesce(sum(pg_column_size(to_jsonb(d))),0)::int from ges_private.push_deliveries d where d.job_id=j.id),null::uuid from ges_private.push_jobs j where j.finished_at<now()-make_interval(days=>age_days)
 union all select 'support',h.id,pg_column_size(to_jsonb(h)),h.event_id from public.ges_help_requests h where h.status in ('resolved','cancelled') and h.updated_at<now()-make_interval(days=>age_days) and (h.planning_snapshot<>'{}' or h.device_snapshot<>'{}')
 union all select 'spectator',v.token,pg_column_size(to_jsonb(v)),v.event_id from ges_private.live_spectators v join ges_private.live_events e on e.id=v.event_id where e.status='archived' and v.last_seen_at<now()-make_interval(days=>age_days) and not exists(select 1 from golf_safe_private.conflicts c where c.event_id=e.id and c.resolved_at is null)
 union all select 'expiredBackup',id,0,null::uuid from ges_private.cleanup_batches where backup is not null and undo_until<now()
 ),bounded as(select *,sum(bytes)over(order by kind,id) total_bytes from eligible order by kind,id limit 25)
 select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'id',id,'bytes',bytes,'eventId',parent_id) order by kind,id),'[]') from bounded where total_bytes<=10000000;
$$;

CREATE OR REPLACE FUNCTION public.ges_retention_control(p_action text, p_args jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare candidates jsonb;fingerprint text;age_days int=coalesce((p_args->>'ageDays')::int,180);item jsonb;source jsonb;backup jsonb='[]';batch ges_private.cleanup_batches;counts jsonb;row_id uuid;cnt int=0;
begin
 if not public.ges_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 if age_days not between 90 and 3650 then raise exception 'Choose a retention threshold from 90 to 3650 days';end if;
 if p_action in ('preview','execute') then
  -- A single advisory lock serializes owner batches; all candidates are rechecked under locks before mutation.
  perform pg_advisory_xact_lock(hashtext('ges_retention_control'));
  candidates=ges_private.retention_candidates(age_days);fingerprint=md5(candidates::text||age_days::text);
  select coalesce(jsonb_object_agg(kind,n),'{}') into counts from (select value->>'kind' kind,count(*) n from jsonb_array_elements(candidates) group by 1)t;
  if p_action='preview' then return jsonb_build_object('fingerprint',fingerprint,'ageDays',age_days,'eligible',counts,'rows',candidates,'maxRows',25,'maxBytes',10000000,'protected',jsonb_build_object('unresolvedReviews',(select count(*) from golf_safe_private.conflicts where resolved_at is null),'finalScorecards',(select count(*) from ges_private.live_scores)+(select count(*) from ges_private.live_trip_scores),'signoffAudit',(select count(*) from ges_private.event_signoffs),'correctionAudit',(select count(*) from golf_safe_private.corrections)));end if;
  if p_args->>'confirmation' is distinct from 'CLEAN TEMPORARY DATA' or p_args->>'fingerprint' is distinct from fingerprint then raise exception 'Cleanup preview changed. Preview and confirm again' using errcode='40001';end if;
  if candidates='[]' then return jsonb_build_object('changed',0);end if;
  -- Freeze parents before retiring resolved payloads so archive/review cannot change concurrently.
  perform 1 from ges_private.live_events where id in(select c.event_id from golf_safe_private.conflicts c join jsonb_array_elements(candidates) i on i->>'kind'='review' and c.id=(i->>'id')::uuid) order by id for update;
  perform 1 from golf_safe_private.conflicts where id in(select (i->>'id')::uuid from jsonb_array_elements(candidates)i where i->>'kind'='review') order by id for update;
  perform 1 from ges_private.push_jobs where id in(select (i->>'id')::uuid from jsonb_array_elements(candidates)i where i->>'kind'='notification') order by id for update;
  perform 1 from ges_private.cleanup_batches where id in(select (i->>'id')::uuid from jsonb_array_elements(candidates)i where i->>'kind'='expiredBackup') order by id for update;
  perform 1 from public.ges_help_requests where id in(select (i->>'id')::uuid from jsonb_array_elements(candidates)i where i->>'kind'='support') order by id for update;
  perform 1 from ges_private.live_spectators where (event_id,token) in(select (i->>'eventId')::uuid,(i->>'id')::uuid from jsonb_array_elements(candidates)i where i->>'kind'='spectator') order by event_id,token for update;
  if ges_private.retention_candidates(age_days) is distinct from candidates then raise exception 'Cleanup candidates changed. Preview again' using errcode='40001';end if;
  for item in select * from jsonb_array_elements(candidates) loop
   row_id=(item->>'id')::uuid;
   if item->>'kind'='review' then
    select to_jsonb(c) into source from golf_safe_private.conflicts c where id=row_id;
    backup=backup||jsonb_build_array(jsonb_build_object('kind','review','row',source));
    update golf_safe_private.conflicts set base_data=null,local_data='{}',remote_data='{}',original_remote=null where id=row_id;
   elsif item->>'kind'='support' then
    select to_jsonb(h) into source from public.ges_help_requests h where id=row_id;
    backup=backup||jsonb_build_array(jsonb_build_object('kind','support','row',source));
    update public.ges_help_requests set planning_snapshot='{}',device_snapshot='{}' where id=row_id;
   elsif item->>'kind'='spectator' then
    select to_jsonb(v) into source from ges_private.live_spectators v where token=row_id and event_id=(item->>'eventId')::uuid;
    backup=backup||jsonb_build_array(jsonb_build_object('kind','spectator','row',source,'presence',(select to_jsonb(t) from ges_private.spectator_presence t where t.event_id=(source->>'event_id')::uuid and t.token=row_id)));
    delete from ges_private.live_spectators where token=row_id and event_id=(item->>'eventId')::uuid;
    delete from ges_private.spectator_presence where token=row_id and event_id=(item->>'eventId')::uuid;
   elsif item->>'kind'='notification' then
    select to_jsonb(j) into source from ges_private.push_jobs j where id=row_id;
    backup=backup||jsonb_build_array(jsonb_build_object('kind','notification','row',source,'deliveries',(select coalesce(jsonb_agg(to_jsonb(d)),'[]') from ges_private.push_deliveries d where job_id=row_id)));
    delete from ges_private.push_jobs where id=row_id;
   else
    update ges_private.cleanup_batches set backup=null,compacted_at=now() where id=row_id;
   end if;cnt=cnt+1;
  end loop;
  insert into ges_private.cleanup_batches(actor,fingerprint,counts,backup) values(auth.uid(),fingerprint,counts,case when backup='[]' then null else backup end) returning * into batch;
  return jsonb_build_object('changed',cnt,'batchId',batch.id,'undoUntil',batch.undo_until,'counts',counts);
 elsif p_action='batches' then
  return coalesce((select jsonb_agg(to_jsonb(t)) from(select id,created_at,undo_until,counts,restored_at,compacted_at,(backup is not null and undo_until>now() and restored_at is null)can_restore from ges_private.cleanup_batches order by created_at desc limit 30)t),'[]');
 elsif p_action in ('backup','restore') then
  select * into batch from ges_private.cleanup_batches where id=(p_args->>'batchId')::uuid for update;
  if not found or batch.backup is null then raise exception 'Backup is no longer available';end if;
  if p_action='backup' then return jsonb_build_object('batchId',batch.id,'createdAt',batch.created_at,'backup',batch.backup);end if;
  if batch.restored_at is not null then return jsonb_build_object('restored',0,'alreadyRestored',true);end if;
  if batch.undo_until<now() then raise exception 'The 14-day undo period has expired';end if;
  for item in select * from jsonb_array_elements(batch.backup) loop
   row_id=coalesce(item->'row'->>'id',item->'row'->>'token')::uuid;
   if item->>'kind'='review' then
    select to_jsonb(c) into source from golf_safe_private.conflicts c where id=row_id for update;
    if source is null or source is distinct from ((item->'row')||'{"base_data":null,"local_data":{},"remote_data":{},"original_remote":null}'::jsonb) then raise exception 'Recovery row changed or parent was deleted. Restore stopped without overwriting records';end if;
    update golf_safe_private.conflicts set base_data=item->'row'->'base_data',local_data=item->'row'->'local_data',remote_data=item->'row'->'remote_data',original_remote=item->'row'->'original_remote' where id=row_id;
   elsif item->>'kind'='support' then
    select to_jsonb(h) into source from public.ges_help_requests h where id=row_id for update;
    if source is distinct from ((item->'row')||'{"planning_snapshot":{},"device_snapshot":{}}'::jsonb) then raise exception 'Support record changed. Restore stopped';end if;
    update public.ges_help_requests set planning_snapshot=item->'row'->'planning_snapshot',device_snapshot=item->'row'->'device_snapshot' where id=row_id;
   elsif item->>'kind'='spectator' then
    if not exists(select 1 from ges_private.live_events where id=(item->'row'->>'event_id')::uuid) then raise exception 'Spectator parent was deleted. Restore stopped';end if;
    if exists(select 1 from ges_private.live_spectators where token=(item->'row'->>'token')::uuid and event_id=(item->'row'->>'event_id')::uuid) then raise exception 'Spectator session changed. Restore stopped';end if;
    insert into ges_private.live_spectators select * from jsonb_populate_record(null::ges_private.live_spectators,item->'row');
    if item->'presence' is not null and item->'presence'<>'null'::jsonb then insert into ges_private.spectator_presence select * from jsonb_populate_record(null::ges_private.spectator_presence,item->'presence');end if;
   else
    if exists(select 1 from ges_private.push_jobs where id=row_id) then raise exception 'Notification identity already exists. Restore stopped';end if;
    insert into ges_private.push_jobs select * from jsonb_populate_record(null::ges_private.push_jobs,item->'row');
    insert into ges_private.push_deliveries select * from jsonb_populate_recordset(null::ges_private.push_deliveries,item->'deliveries');
   end if;cnt=cnt+1;
  end loop;
  update ges_private.cleanup_batches set restored_at=now() where id=batch.id;
  return jsonb_build_object('restored',cnt);
 end if;
 raise exception 'Unknown retention action';
end;$function$
;
create or replace function ges_private.delete_event_dependents() returns trigger language plpgsql security definer set search_path='' as $$
begin
 -- Explicit permanent event deletion also removes matching payloads from undo backups, retaining batch audit metadata.
 update ges_private.cleanup_batches b set backup=(select coalesce(jsonb_agg(x),'[]') from jsonb_array_elements(b.backup)x where not(x->>'kind' in ('review','support','spectator') and x->'row'->>'event_id'=old.id::text)) where exists(select 1 from jsonb_array_elements(b.backup)x where x->>'kind' in ('review','support','spectator') and x->'row'->>'event_id'=old.id::text);
 update ges_private.cleanup_batches set backup=null,compacted_at=now() where backup='[]';
 delete from golf_safe_private.conflicts where event_id=old.id;
 delete from golf_safe_private.corrections where event_id=old.id;
 return old;
end;$$;;

CREATE OR REPLACE FUNCTION ges_private.event_allowance()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare published boolean;allowance integer;approved text[];plan jsonb;pid text;
begin
 select golfer_count into allowance from public.ges_groups where id=new.group_id for share;
 published=exists(select 1 from ges_private.live_events where draft_id=new.id and group_id=new.group_id);approved=ges_private.event_course_ids(new.group_id,new.id);
 if tg_op='UPDATE' and published then allowance=greatest(allowance,old.field_size);end if;
 if new.field_size>coalesce(allowance,0) then raise exception 'Event field exceeds your approved player allowance (%)',allowance; end if;
 plan=new.planning_data->'event';
 if plan is not null then
  if (plan->>'fieldSize')::integer<>new.field_size then raise exception 'Event field size does not match the plan'; end if;
  if not public.ges_plan_courses_allowed(plan,approved) then raise exception 'Choose approved courses'; end if;
  if (select count(distinct golf_safe_private.shared_slot(plan,v)) from jsonb_array_elements_text(coalesce(plan->'confirmed','[]'))v where v<>'system-no-partner')>allowance then raise exception 'Too many players in the event'; end if;
  for pid in select jsonb_array_elements_text(coalesce(plan->'confirmed','[]')) loop
   if pid<>'system-no-partner' and not exists(select 1 from public.ges_players where id::text=pid and group_id=new.group_id and (active or golf_safe_private.shared_slot(plan,pid)<>pid or published)) then raise exception 'Select active players from this group'; end if;
  end loop;
 end if;
 return new;
end; $function$
;
CREATE OR REPLACE FUNCTION ges_private.queue_setup_notification()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$begin
 if (new.setup_status='pending_review' or new.change_request_pending) and new.enabled and new.archived_at is null and new.submitted_at is distinct from old.submitted_at and new.submitted_by is not null then
 insert into ges_private.push_jobs(group_id,revision,payload) values(new.id,new.setup_revision,jsonb_build_object('title','New setup request','body',coalesce(nullif(new.organiser_name,''),new.name)||' has submitted a setup request. Tap to review.','groupId',new.id,'tag','setup-'||new.id)) on conflict do nothing;
 -- A notification transport failure must never roll back the customer's setup.
 begin perform ges_private.wake_push_worker();exception when others then null;end;
 end if;return new;
end $function$

;
CREATE OR REPLACE FUNCTION ges_private.push_service(p_action text, p_args jsonb DEFAULT '{}'::jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$declare result jsonb;job ges_private.push_jobs;uid uuid;ep text;begin
 if p_action='config' then select to_jsonb(c)-'singleton' into result from ges_private.push_config c where singleton;return result;
 elsif p_action in ('subscribe','unsubscribe') then
 uid=(p_args->>'owner_id')::uuid;ep=p_args->>'endpoint';
 if not exists(select 1 from public.ges_owners o join auth.users u on u.id=o.user_id where o.user_id=uid and not coalesce(u.is_anonymous,false) and u.email_confirmed_at is not null) then raise exception 'Owner access required' using errcode='42501';end if;
 if p_action='subscribe' then
 insert into ges_private.push_subscriptions(endpoint,owner_id,subscription) values(ep,uid,p_args->'subscription') on conflict(endpoint) do update set owner_id=excluded.owner_id,subscription=excluded.subscription;
 else delete from ges_private.push_subscriptions where endpoint=ep and owner_id=uid;end if;return '{"ok":true}';
 elsif p_action='claim' then update ges_private.push_jobs j set finished_at=now() from public.ges_groups g where j.group_id=g.id and j.finished_at is null and ((g.setup_status<>'pending_review' and not g.change_request_pending) or not g.enabled or g.archived_at is not null or g.setup_revision<>j.revision);
 select * into job from ges_private.push_jobs where finished_at is null and attempts<5 and next_attempt<=now() and (lease_until is null or lease_until<now()) order by next_attempt for update skip locked limit 1;
 if not found then return null;end if;
 update ges_private.push_jobs set lease_until=now()+interval '2 minutes',attempts=attempts+1 where id=job.id;
 select coalesce(jsonb_agg(s.subscription),'[]') into result from ges_private.push_subscriptions s join public.ges_owners o on o.user_id=s.owner_id join auth.users u on u.id=o.user_id where u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false) and not exists(select 1 from ges_private.push_deliveries d where d.job_id=job.id and d.endpoint=s.endpoint);
 return jsonb_build_object('id',job.id,'payload',job.payload,'subscriptions',result);
 elsif p_action='delivered' then
 insert into ges_private.push_deliveries(job_id,endpoint) values((p_args->>'job_id')::uuid,p_args->>'endpoint') on conflict do nothing;return '{}';
 elsif p_action='expired' then delete from ges_private.push_subscriptions where endpoint=p_args->>'endpoint';return '{}';
 elsif p_action='finish' then update ges_private.push_jobs set finished_at=case when (p_args->>'retry')::boolean then null else now() end,lease_until=null,next_attempt=now()+interval '1 minute' where id=(p_args->>'job_id')::uuid;return '{}';
 end if;raise exception 'Unknown notification operation';
end $function$
;
