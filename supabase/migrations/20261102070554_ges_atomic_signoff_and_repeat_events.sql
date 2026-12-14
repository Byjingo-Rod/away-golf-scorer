-- Stage 3: atomic sign-off, correction invalidation and separate repeat-event identity.
alter table ges_private.live_events drop constraint live_events_status_check;
alter table ges_private.live_events add constraint live_events_status_check check(status in ('setup','locked','complete','archived'));
create table ges_private.event_signoffs(
 id uuid primary key default gen_random_uuid(),event_id uuid not null references ges_private.live_events(id) on delete cascade,
 request_at timestamptz not null,actor uuid not null,accepted_at timestamptz not null default clock_timestamp(),
 event_revision bigint not null,score_revisions jsonb not null,results jsonb not null,invalidated_at timestamptz,
 unique(event_id,request_at));
alter table ges_private.event_signoffs enable row level security;
revoke all on ges_private.event_signoffs from public,anon,authenticated;

create or replace function golf_safe_private.assert_summary_complete(summary jsonb) returns void language plpgsql immutable set search_path='' as $$
declare key text;
begin
 for key in select unnest(array['total','back9','last6','last3']) loop
  if coalesce(summary->>key,'') !~ '^[0-9]+$' or (summary->>key)::integer not between 0 and 999 then raise exception 'Paper total and countback required';end if;
 end loop;
 if (summary->>'back9')::int>(summary->>'total')::int or (summary->>'last6')::int>(summary->>'back9')::int or (summary->>'last3')::int>(summary->>'last6')::int then raise exception 'Paper countback exceeds its total';end if;
end;$$;

create or replace function golf_safe_private.assert_paper_complete(p jsonb,paper jsonb,g jsonb,d integer)
returns void language plpgsql set search_path='' as $$
declare pid text;key text;pair_no int;real_ids jsonb;course jsonb;card jsonb;h int;tee text;v text;
begin
 if nullif(paper->>'submittedAt','') is null or paper->>'source' is distinct from 'paper-team-card' or
 not coalesce(paper->'playerIds','[]') @> (select coalesce(jsonb_agg(value),'[]') from jsonb_array_elements_text(g) where value<>'system-no-partner') then raise exception 'Signed paper card is incomplete';end if;
 perform (paper->>'submittedAt')::timestamptz;
 if golf_safe_private.competition_on(p,'scratch',d) or golf_safe_private.competition_on(p,'eclectic',d) or golf_safe_private.competition_on(p,'ambrose',d) then raise exception 'This competition requires accepted phone cards';end if;
 real_ids=paper->'playerIds';
 for pid in select jsonb_array_elements_text(real_ids) loop
  if golf_safe_private.competition_on(p,'single',d) or golf_safe_private.competition_on(p,'combined',d) or golf_safe_private.competition_on(p,'capTeams',d) then perform golf_safe_private.assert_summary_complete(paper->'players'->pid->'single');end if;
  if golf_safe_private.competition_on(p,'teamPutts',d) and p->>'puttingFormat'='pairs' then perform golf_safe_private.assert_summary_complete(paper->'players'->pid->'putts');end if;
  if golf_safe_private.competition_on(p,'par3',d) then
   select value into course from jsonb_array_elements(p->'_scoreAcceptanceCourses') where value->>'id'=p->>('course'||d);
   tee=coalesce(p->'teeSelectionByCategory'->('day'||d)->>(case when p->'gaCategories'->>pid='women' then 'women' else 'men' end),p->'teeSelection'->>('day'||d),'middle');
   if p->'gaCategories'->>pid='women' then course=course->'womenTeeData';end if;
   card=coalesce(course->'teeScorecards'->tee,course->'versions'->0);
   if card is null then raise exception 'Published Par 3 course card required';end if;
   for h in 1..18 loop if card->'par'->>(h-1)='3' then
    v=paper->'players'->pid->'par3'->>h::text;
    if coalesce(v,'') !~ '^([1-9]|[12][0-9]|30|P)$' then raise exception 'Every Par 3 gross score is required';end if;
   end if;end loop;
  end if;
 end loop;
 if golf_safe_private.competition_on(p,'fourball',d) then
  for pair_no in 0..((jsonb_array_length(real_ids)+1)/2-1) loop perform golf_safe_private.assert_summary_complete(paper->'pairs'->('p'||pair_no)->'fourball');end loop;
 end if;
 if golf_safe_private.competition_on(p,'best3of4',d) then perform golf_safe_private.assert_summary_complete(paper->'team'->'best3');end if;
 if golf_safe_private.competition_on(p,'teamPutts',d) and coalesce(p->>'puttingFormat','')<>'pairs' then perform golf_safe_private.assert_summary_complete(paper->'team'->'putts');end if;
 if golf_safe_private.competition_on(p,'yellowBall',d) then
  v=paper->'team'->'yellowBall'->>'total';
  if coalesce(v,'') !~ '^[0-9]+$' or v::int not between 0 and 999 or coalesce(paper->'team'->'yellowBall'->>'lossHole','') !~ '^(NONE|[1-9]|1[0-8])$' then raise exception 'Yellow Ball points and ball result required';end if;
 end if;
end;$$;

create or replace function ges_private.invalidate_signoff(eid uuid) returns void language plpgsql set search_path='' as $$
declare doc jsonb;draft uuid;
begin
 select event_data,draft_id into doc,draft from ges_private.live_events where id=eid for update;
 if nullif(doc->'event'->'finalResults'->>'confirmedAt','') is null then return;end if;
 doc=jsonb_set(jsonb_set(doc,'{event,lastFinalResults}',doc->'event'->'finalResults')#-'{event,finalResults}','{event,status}','"locked"');
 update ges_private.event_signoffs set invalidated_at=clock_timestamp() where event_id=eid and invalidated_at is null;
 update ges_private.live_events set event_data=doc,status=case when status='archived' then 'archived' else 'locked' end,revision=revision+1,updated_at=now() where id=eid;
 update public.ges_events set planning_data=jsonb_set(planning_data,'{event}',doc->'event'),results_data=jsonb_build_object('lastFinalResults',doc->'event'->'lastFinalResults'),status=case when status='archived' then 'archived' else 'draft' end,revision=revision+1,updated_at=now() where id=draft;
end;$$;

CREATE OR REPLACE FUNCTION golf_safe_private.assert_event_complete(eid uuid, doc jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare p jsonb=doc->'event';d integer;g jsonb;idx integer;pid text;card jsonb;cards jsonb;roles jsonb;paper jsonb;h text;official jsonb;method text;revisions jsonb;
begin
 if coalesce((p->>'days')::integer,0) not between 1 and 7 then raise exception 'Invalid playing-day count';end if;
 if exists(select 1 from golf_safe_private.conflicts where event_id=eid and resolved_at is null) then raise exception 'Review saved copies before confirming final results';end if;
 for d in 1..coalesce((p->>'days')::integer,1) loop
   method=coalesce(p->'scoringMethods'->>('day'||d),'holeByHole');idx=0;
   if p->'dayFields'->('day'||d)='[]'::jsonb then continue;end if;
   if jsonb_array_length(coalesce(p->'groupSetup'->('day'||d)->'groups','[]'))=0 then raise exception 'Published teams are required for final sign-off';end if;
   if not exists(select 1 from jsonb_array_elements(p->'groupSetup'->('day'||d)->'groups') g cross join lateral jsonb_array_elements_text(g.value) pid where pid.value<>'system-no-partner') then raise exception 'A real playing field is required for final sign-off';end if;
   if exists(select 1 from jsonb_array_elements_text(coalesce(p->'dayFields'->('day'||d),p->'confirmed','[]')) pid where pid.value<>'system-no-partner' and not exists(select 1 from jsonb_array_elements(p->'groupSetup'->('day'||d)->'groups') g where g.value ? pid.value)) then raise exception 'Every daily golfer needs a published team';end if;
   select coalesce(jsonb_object_agg(scorer_player_id,score_data),'{}') into cards from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where event_id=eid and day=d;
   for g in select value from jsonb_array_elements(p->'groupSetup'->('day'||d)->'groups') loop
     paper=p->'manualScorecards'->('day'||d)->'groups'->idx::text;
     if paper->>'status'='submitted' then perform golf_safe_private.assert_paper_complete(p||jsonb_build_object('_scoreAcceptanceCourses',doc->'courses'),paper,g,d);idx=idx+1;continue;end if;
     for pid in select jsonb_array_elements_text(g) loop
       if pid='system-no-partner' then continue;end if;if not coalesce(p->'dayFields'->('day'||d),p->'confirmed','[]') ? pid then continue;end if;card=cards->pid;
       if golf_safe_private.competition_on(p,'ambrose',d) then
         roles=golf_safe_private.ambrose_roles(p,d,pid);
         if pid is distinct from roles->>'scorer' and pid is distinct from roles->>'marker' then continue;end if;
       end if;
       if card is null then raise exception 'Every required card must be accepted online before close';end if;
       if method in ('finalStableford','finalGross') then
         perform golf_safe_private.validate_score(card,p,pid,d,false);
       else
         if nullif(card->'_meta'->>'finalisedAt','') is null then raise exception 'Every required card must be accepted online before close';end if;
         perform golf_safe_private.validate_score(card,p,pid,d,true);
         if coalesce((card->'_meta'->>'emergencyFinalised')::boolean,false) then
           for h in select generate_series(1,18)::text loop
             select value->h->'official' into official from jsonb_each(cards) where value->h->'official'->>'playerId'=pid limit 1;
             if nullif(official->>'gross','') is null then raise exception 'Emergency acceptance requires a complete official card';end if;
           end loop;
         else
           perform golf_safe_private.guard_player(card,card,p||jsonb_build_object('_scoreAcceptanceCourses',doc->'courses'),pid,d,cards);
         end if;
       end if;
     end loop;idx=idx+1;
   end loop;
 end loop;
 select coalesce(jsonb_object_agg(day::text||':'||scorer_player_id,revision),'{}') into revisions from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where event_id=eid;
 return revisions;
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

  if eid is not null and e.status='archived' then raise exception 'Archived publication cannot be reused. Create the next event instead';end if;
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
  if coalesce((plan->>'fieldSize')::integer,0) not between 1 and least(60,g.golfer_count) or jsonb_array_length(players)=0 or (select count(distinct golf_safe_private.shared_slot(plan,value->>'id')) from jsonb_array_elements(players))>g.golfer_count then raise exception 'Publish between 1 and % approved active golfers',least(60,g.golfer_count); end if;
  if (select count(distinct value->>'id') from jsonb_array_elements(players))<>jsonb_array_length(players) then raise exception 'Duplicate players in publication'; end if;
  for row in select value from jsonb_array_elements(players) loop
   if not exists(select 1 from public.ges_players where id::text=row->>'id' and group_id=g.id and (active or golf_safe_private.shared_slot(plan,row->>'id')<>row->>'id')) then raise exception 'Publication includes a player outside the active group'; end if;
  end loop;
  if eid is not null then perform golf_safe_private.validate_round_settings(eid,e.event_data->'event',plan);end if;
  if p_action='update' then
   perform golf_safe_private.validate_substitution(e.event_data->'event',plan,(select coalesce(jsonb_agg(jsonb_build_object('day',day,'score_data',score_data)),'[]') from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where event_id=eid));
  end if;
  perform golf_safe_private.validate_shared_positions(e.event_data->'event',plan,players,least((plan->>'fieldSize')::integer,g.golfer_count));
  -- Rebuild public-facing player and course records from trusted records. Contacts stay private.
  select jsonb_agg(jsonb_build_object('id',p.id,'name',coalesce((plan->'playerSubstitutions'->(p.id::text))->-1->'replacement'->>'name',p.name),'ga',plan->'gaHandicaps'->(p.id::text),'rosterActive',true,'golfLink','','homeClub','','notes','')) into players from public.ges_players p where p.group_id=g.id and p.id::text in (select value->>'id' from jsonb_array_elements(payload->'players'));
  if eid is null then perform ges_private.assert_current_course_snapshots(plan,d.planning_data->'courseSnapshots');end if;
  courses=golf_master_private.event_cards(plan,d.planning_data->'courseSnapshots');
  if eid is not null then select jsonb_agg(coalesce((select old_card from jsonb_array_elements(e.event_data->'courses')old_card where old_card->>'id'=new_card->>'id' and exists(select 1 from generate_series(1,(e.event_data->'event'->>'days')::integer)as ds(day_index) where golf_safe_private.scoring_started(eid,ds.day_index) and old_card->>'id'=e.event_data->'event'->>('course'||ds.day_index)) limit 1),new_card)) into courses from jsonb_array_elements(courses)new_card;end if;
  if eid is not null and exists(select 1 from jsonb_array_elements(e.event_data->'courses') old_card where exists(select 1 from generate_series(1,(e.event_data->'event'->>'days')::integer)as ds(day_index) where golf_safe_private.scoring_started(eid,ds.day_index) and old_card->>'id'=e.event_data->'event'->>('course'||ds.day_index)) and not exists(select 1 from jsonb_array_elements(courses)new_card where new_card=old_card)) then raise exception 'Scored course cards are frozen' using errcode='42501';end if;
  if eid is not null and (e.event_data->'event'->>'days') is not distinct from (plan->>'days') and not exists(select 1 from generate_series(1,(plan->>'days')::integer) day where (e.event_data->'event'->>('course'||day)) is distinct from (plan->>('course'||day))) then courses=e.event_data->'courses'; end if;
  payload=jsonb_build_object('event',plan,'players',players,'courses',courses);
  if eid is null then
   insert into ges_private.live_events(draft_id,group_id,name,event_data,status) values(d.id,g.id,plan->>'name',payload,case when plan->'finalResults'->>'cloudAcceptedAt' is not null then 'complete' when coalesce((plan->>'locked')::boolean,false) then 'locked' else 'setup' end) returning * into e;eid=e.id;
  else
   insert into golf_safe_private.corrections(event_id,actor,reason,before_data,after_data) values(eid,auth.uid(),'Organiser event plan update',e.event_data,payload);
   update ges_private.live_events set event_data=payload,name=plan->>'name',status=case when plan->'finalResults'->>'cloudAcceptedAt' is not null then 'complete' when coalesce((plan->>'locked')::boolean,false) then 'locked' else 'setup' end,revision=revision+1,updated_at=now() where id=eid returning * into e;
  end if;
  insert into ges_private.live_players(event_id,player_id,display_name,player_data) select eid,value->>'id',value->>'name',jsonb_build_object('dailyHandicaps',p_args->'player_rows') from jsonb_array_elements(players) on conflict(event_id,player_id) do update set display_name=excluded.display_name;
  -- Retain connected historical rows once scoring exists; never silently delete scores.
  if exists(select 1 from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where s.event_id=eid and s.scorer_player_id not in(select value->>'id' from jsonb_array_elements(players))) then raise exception 'Players with saved scores cannot be removed from a published event'; end if;
  delete from ges_private.live_players where event_id=eid and player_id not in(select value->>'id' from jsonb_array_elements(players));
  update public.ges_events set status=case when plan->'finalResults'->>'cloudAcceptedAt' is not null then 'complete' else 'draft' end,name=plan->>'name',event_date=(plan->>'date')::date,field_size=(plan->>'fieldSize')::integer,planning_data=jsonb_set(planning_data,'{event}',plan),revision=revision+1,updated_at=now() where id=d.id;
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
CREATE OR REPLACE FUNCTION ges_private.manage_record(p_kind text, p_id uuid, p_action text, p_revision bigint, p_confirmation text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare gid uuid; label text; rev bigint; eid uuid; result jsonb;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 if p_kind='group' then
  if not public.ges_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  select id,name,setup_revision into gid,label,rev from public.ges_groups where id=p_id for update;
 elsif p_kind in ('event','live_event') then
  eid=p_id;
  if p_kind='live_event' then select draft_id into eid from ges_private.live_events where id=p_id; end if;
  select group_id,name,revision into gid,label,rev from public.ges_events where id=eid for update;
 elsif p_kind='player' then
  select group_id,name,revision into gid,label,rev from public.ges_players where id=p_id for update;
 else raise exception 'Unknown record type'; end if;
 if gid is null then raise exception 'Record no longer exists. Refresh the page.'; end if;
 if not public.ges_can_access(gid) then raise exception 'Approved organiser access required' using errcode='42501'; end if;
 perform 1 from public.ges_groups where id=gid for update;
 if p_revision is not null and p_revision<>rev then raise exception 'Record changed. Refresh before continuing.' using errcode='40001'; end if;
 if p_action='delete' and p_confirmation is distinct from label then raise exception 'Enter the exact name to confirm permanent deletion'; end if;
 result=jsonb_build_object('name',label,'id',p_id,'action',p_action);
 if p_kind='group' then
  if p_action='archive' then update public.ges_groups set archived_at=now(),enabled=false,setup_revision=setup_revision+1 where id=gid;
  elsif p_action='restore' then update public.ges_groups set archived_at=null,enabled=true,setup_revision=setup_revision+1 where id=gid;
  elsif p_action='delete' then
   delete from ges_private.live_events where group_id=gid;
   delete from public.ges_groups where id=gid;
  else raise exception 'Unknown customer action'; end if;
 elsif p_kind in ('event','live_event') then
  if p_action='archive' then
   update public.ges_events set status='archived',revision=revision+1,updated_at=now() where id=eid;
   update ges_private.live_events set status='archived',revision=revision+1,updated_at=now() where draft_id=eid;
  elsif p_action='restore' then
   if exists(select 1 from ges_private.live_events where draft_id=eid) then raise exception 'Published history stays archived. Use Create next event for a fresh plan';end if;
   update public.ges_events set status='draft',revision=revision+1,updated_at=now() where id=eid;
  elsif p_action='delete' then
   delete from ges_private.live_events where draft_id=eid;
   delete from public.ges_events where id=eid;
  else raise exception 'Unknown event action'; end if;
 elsif p_kind='player' then
  if p_action<>'delete' then raise exception 'Unknown player action'; end if;
  if exists(select 1 from public.ges_events where group_id=gid and (planning_data::text like '%'||p_id::text||'%' or results_data::text like '%'||p_id::text||'%'))
   or exists(select 1 from ges_private.live_players p join ges_private.live_events e on e.id=p.event_id where e.group_id=gid and p.player_id=p_id::text) then
   raise exception 'This player appears in a retained event. Move them to Inactive to keep that history, or delete the event first.';
  end if;
  delete from public.ges_players where id=p_id;
 end if;
 return result;
end; $function$

;
CREATE OR REPLACE FUNCTION public.ges_save_event(p_event_id uuid, p_expected_revision bigint, p_name text, p_date date, p_field_size integer, p_planning_data jsonb)
 RETURNS bigint
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare live_id uuid;target public.ges_events;result bigint;allowed text[];plan jsonb;payload jsonb;cid text;s jsonb;c public.ges_courses;doc jsonb;snapshots jsonb='[]';saved_at timestamptz;saved_revision bigint;
begin
 select * into target from public.ges_events where id=p_event_id for update;
 if not found or not public.ges_can_access(target.group_id) then raise exception 'Group access denied' using errcode='42501';end if;
 if target.status<>'draft' then raise exception 'Completed event planning is read-only';end if;
 if target.revision is distinct from p_expected_revision then raise exception 'Event changed on another device. Refresh before saving.' using errcode='40001';end if;
 payload=p_planning_data;plan=payload->'event';
 if plan->'finalResults' is not null or plan->>'status' in ('complete','completed') then raise exception 'Final sign-off must use the published event';end if;
 select id into live_id from ges_private.live_events where draft_id=target.id;
 if live_id is not null then perform golf_safe_private.validate_round_settings(live_id,target.planning_data->'event',plan);end if;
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
    if not exists(select 1 from ges_private.live_events where draft_id=target.id) then perform ges_private.assert_current_course_snapshots(plan,jsonb_build_array(s));end if;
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

create or replace function public.ges_repeat_event(p_event_id uuid,p_expected_revision bigint,p_name text,p_date date,p_request_id uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare source public.ges_events;existing public.ges_events;gid uuid;doc jsonb;plan jsonb;key text;value jsonb;
begin
 select * into source from public.ges_events where id=p_event_id for update;
 if not found or not public.ges_can_access(source.group_id) then raise exception 'Approved organiser access required' using errcode='42501';end if;
 if not exists(select 1 from public.ges_groups where id=source.group_id and enabled and archived_at is null and setup_status='active') then raise exception 'Active group required' using errcode='42501';end if;
 if p_request_id is null or length(trim(p_name)) not between 1 and 120 or p_date is null then raise exception 'Name, date and fresh request ID required';end if;
 select * into existing from public.ges_events where id=p_request_id;
 if found then
  if existing.group_id=source.group_id and existing.planning_data->>'repeatedFrom'=source.id::text and existing.planning_data->>'repeatActor'=auth.uid()::text then return existing.id;end if;
  raise exception 'Repeat request ID already used';
 end if;
 if source.revision is distinct from p_expected_revision then raise exception 'Source event changed. Refresh first' using errcode='40001';end if;
 doc=source.planning_data;plan=coalesce(doc->'event','{}');
 plan=plan-array['scoring','roundFinalised','prizesAwarded','finalResults','lastFinalResults','historyRecordedAt','cloudEventId','pastCloudEventId','publicationId','workspaceId','id','joinCode','courseSnapshot','roundClosedAt','scoringOpenedEarly','manualScorecards','finalScores','fullCardDrafts','organiserCorrections','emergencyRecoveryLog','emergencyReplacements','lockedAt','publishedAt','finalUpdateAt','previewPublishedAt','cancelledAt','playerStartingHoleNotice','playerVerificationStage','returnToMarkedVerification','handicapHistoryRecordedAt','playerPreviewAck','pastEventReadOnly','archivedJoinCode','draftStep','setupStage'];
 for key in select jsonb_object_keys(plan) loop if key like 'player%' and key not in ('playerSubstitutions') then plan=plan-key;end if;end loop;
 -- Event-specific substitutions must never become the next event's player identity.
 plan=plan-'playerSubstitutions';
 plan=plan||jsonb_build_object('name',trim(p_name),'date',p_date,'status','planned','locked',false);
 if jsonb_typeof(plan->'dayDates')='object' then
  for key,value in select * from jsonb_each(plan->'dayDates') loop
   plan=jsonb_set(plan,array['dayDates',key],to_jsonb(((value#>>'{}')::date+(p_date-source.event_date))::text));
  end loop;
 end if;
 doc=jsonb_build_object('event',plan,'courseSnapshots',coalesce(doc->'courseSnapshots','[]'),'repeatedFrom',source.id,'repeatActor',auth.uid());
 insert into public.ges_events(id,group_id,name,event_date,field_size,status,planning_data,results_data) values(p_request_id,source.group_id,trim(p_name),p_date,source.field_size,'draft',doc,'{}');
 return p_request_id;
end;$$;
revoke all on function public.ges_repeat_event(uuid,bigint,text,date,uuid) from public,anon;
grant execute on function public.ges_repeat_event(uuid,bigint,text,date,uuid) to authenticated;

revoke all on function golf_safe_private.assert_paper_complete(jsonb,jsonb,jsonb,integer) from public,anon,authenticated;
revoke all on function golf_safe_private.assert_event_complete(uuid,jsonb) from public,anon,authenticated;
revoke all on function ges_private.invalidate_signoff(uuid) from public,anon,authenticated;

revoke all on function golf_safe_private.assert_summary_complete(jsonb) from public,anon,authenticated;
