-- Stage 4: archive guards, archived review and manually invoked bounded retention.
create or replace function ges_private.assert_archiveable(eid uuid) returns void language plpgsql set search_path='' as $$
declare e ges_private.live_events;seal jsonb;
begin
 select * into e from ges_private.live_events where id=eid for update;
 if not found then raise exception 'Published event not found';end if;
 if exists(select 1 from golf_safe_private.conflicts where event_id in (eid,e.draft_id) and resolved_at is null) then raise exception 'Review saved copies before archiving this event' using errcode='42501';end if;
 if exists(select 1 from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores)s where event_id=eid and (
 nullif(s.score_data->'_finalScore'->>'confirmedAt','') is not null or exists(select 1 from jsonb_each(s.score_data)h where h.key~'^([1-9]|1[0-8])$' and
 coalesce(nullif(h.value->'self'->>'gross',''),nullif(h.value->'official'->>'gross',''),nullif(h.value->'self'->>'putts',''),nullif(h.value->'official'->>'putts',''),nullif(h.value->'ambrose'->>'drivePlayerId','')) is not null)))
 or exists(select 1 from jsonb_path_query(coalesce(e.event_data->'event'->'manualScorecards','{}'),'$.**.total')v where v<>'null'::jsonb and v<>'""'::jsonb)
 or jsonb_path_exists(coalesce(e.event_data->'event'->'manualScorecards','{}'),'$.**.fullGross.* ? (@ != "" && @ != null)')
 or jsonb_path_exists(coalesce(e.event_data->'event'->'manualScorecards','{}'),'$.**.par3.* ? (@ != "" && @ != null)')
 or jsonb_path_exists(coalesce(e.event_data->'event'->'manualScorecards','{}'),'$.**.status ? (@ == "submitted")')
 or e.event_data->'event'->'finalResults' is not null then
  if nullif(e.event_data->'event'->'finalResults'->>'cloudAcceptedAt','') is null then raise exception 'Confirm the accepted final results before archiving scored events' using errcode='42501';end if;
  seal=golf_safe_private.assert_event_complete(eid,e.event_data);
  if seal is distinct from e.event_data->'event'->'finalResults'->'acceptedScoreRevisions' then raise exception 'Scorecards changed. Confirm results again before archiving' using errcode='42501';end if;
 end if;
end;$$;

-- Polymorphic recovery IDs name a draft or a publication. Clean them only during an explicitly authorised parent delete.
create or replace function ges_private.delete_event_dependents() returns trigger language plpgsql security definer set search_path='' as $$
begin
 -- Explicit permanent event deletion also removes matching payloads from undo backups, retaining batch audit metadata.
 update ges_private.cleanup_batches b set backup=(select coalesce(jsonb_agg(x),'[]') from jsonb_array_elements(b.backup)x where not(x->>'kind'='review' and x->'row'->>'event_id'=old.id::text)) where exists(select 1 from jsonb_array_elements(b.backup)x where x->>'kind'='review' and x->'row'->>'event_id'=old.id::text);
 update ges_private.cleanup_batches set backup=null,compacted_at=now() where backup='[]';
 delete from golf_safe_private.conflicts where event_id=old.id;
 delete from golf_safe_private.corrections where event_id=old.id;
 return old;
end;$$;
create trigger delete_live_recovery before delete on ges_private.live_events for each row execute function ges_private.delete_event_dependents();
create trigger delete_draft_recovery before delete on public.ges_events for each row execute function ges_private.delete_event_dependents();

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
CREATE OR REPLACE FUNCTION ges_private.manage_record(p_kind text, p_id uuid, p_action text, p_revision bigint, p_confirmation text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare linked uuid;gid uuid; label text; rev bigint; eid uuid; result jsonb;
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
 if p_action in ('archive','delete') then
  if exists(select 1 from golf_safe_private.conflicts c where c.resolved_at is null and (c.event_id=eid or (p_kind='group' and c.event_id in(select id from public.ges_events where group_id=gid)))) then raise exception 'Resolve retained draft reviews first' using errcode='42501';end if;
  for linked in select id from ges_private.live_events where (p_kind='group' and group_id=gid) or (p_kind in ('event','live_event') and draft_id=eid) order by id loop
   perform ges_private.assert_archiveable(linked);
   if p_action='delete' and exists(select 1 from ges_private.live_events where id=linked and status<>'archived') then raise exception 'Archive the published event before permanent deletion' using errcode='42501';end if;
  end loop;
 end if;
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
CREATE OR REPLACE FUNCTION golf_safe_private.control(action text, args jsonb, organiser boolean, member boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare c golf_safe_private.conflicts;result jsonb;merged jsonb;current_data jsonb;current_revision bigint;eid uuid=(args->>'event_id')::uuid;
begin
 if action='retain' then
  if not organiser and not member then raise exception 'Event connection required' using errcode='42501';end if;
  if args->>'kind' not in ('event','score','draft') or (args->>'kind' in ('event','draft') and not organiser) or jsonb_typeof(args->'local') is distinct from 'object' or jsonb_typeof(args->'remote') is distinct from 'object' or pg_column_size(args)>4500000 then raise exception 'Invalid retained changes';end if;
  if not organiser and not exists(select 1 from ges_private.live_players where event_id=eid and player_id=args->>'player_id' and token=nullif(args->>'token','')::uuid) then raise exception 'Cannot retain another card' using errcode='42501';end if;
  select * into c from golf_safe_private.conflicts where event_id=eid and kind=args->>'kind' and day is not distinct from (args->>'day')::integer and player_id is not distinct from args->>'player_id' and local_data=args->'local' and remote_data=args->'remote' and resolved_at is null limit 1;
  if not found then insert into golf_safe_private.conflicts(event_id,kind,day,player_id,base_data,local_data,remote_data,original_remote,remote_revision,actor) values(eid,args->>'kind',(args->>'day')::integer,args->>'player_id',args->'base',args->'local',args->'remote',args->'remote',(args->>'revision')::bigint,auth.uid()) returning * into c;end if;
  if exists(select 1 from ges_private.live_events where id=eid and status='archived') then perform ges_private.invalidate_signoff(eid);end if;
  return jsonb_build_object('id',c.id);
 elsif action='list' then
  if not organiser then raise exception 'Organiser review required' using errcode='42501';end if;
for c in select * from golf_safe_private.conflicts where event_id=eid and resolved_at is null loop
   if c.kind='draft' then select planning_data,revision into current_data,current_revision from public.ges_events where id=c.event_id;elsif c.kind='event' then select event_data,revision into current_data,current_revision from ges_private.live_events where id=eid;
   else select score_data,revision into current_data,current_revision from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where event_id=eid and day=c.day and scorer_player_id=c.player_id;current_data=coalesce(current_data,'{}');end if;
   update golf_safe_private.conflicts set remote_data=current_data,remote_revision=current_revision where id=c.id;
  end loop;
  return coalesce((select jsonb_agg(to_jsonb(x)) from (select * from golf_safe_private.conflicts where event_id=eid and resolved_at is null order by created_at) x),'[]');
 elsif action='status' then
  select * into c from golf_safe_private.conflicts where id=(args->>'id')::uuid and event_id=eid;
  if not found then raise exception 'Review not available';end if;
  if not organiser and not exists(select 1 from ges_private.live_players where event_id=eid and player_id=c.player_id and token=nullif(args->>'token','')::uuid) then raise exception 'Player connection required' using errcode='42501';end if;
  if c.resolved_at is null then return jsonb_build_object('resolved',false);end if;
  if c.kind='draft' then select planning_data,revision into current_data,current_revision from public.ges_events where id=c.event_id;elsif c.kind='event' then select event_data,revision into current_data,current_revision from ges_private.live_events where id=eid;else select score_data,revision into current_data,current_revision from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where event_id=eid and day=c.day and scorer_player_id=c.player_id;end if;
  return jsonb_build_object('resolved',true,'data',current_data,'revision',current_revision);
 elsif action='resolve' then
  if not organiser then raise exception 'Organiser review required' using errcode='42501';end if;
  select * into c from golf_safe_private.conflicts where id=(args->>'id')::uuid for update;
  if not found or c.resolved_at is not null then raise exception 'Conflict already reviewed';end if;
  if c.kind='draft' then select planning_data,revision into current_data,current_revision from public.ges_events where id=c.event_id;elsif c.kind='event' then select event_data,revision into current_data,current_revision from ges_private.live_events where id=c.event_id for update;else select score_data,revision into current_data,current_revision from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where event_id=c.event_id and day=c.day and scorer_player_id=c.player_id;current_data=coalesce(current_data,'{}');end if;
  if current_revision is distinct from c.remote_revision or current_data is distinct from c.remote_data then raise exception 'Saved card changed again. Refresh comparison before reviewing.' using errcode='40001';end if;
  merged=golf_safe_private.merge_value(c.base_data,c.local_data,c.remote_data,args->'choices');
  if jsonb_array_length(coalesce(merged->'conflicts','[]'))>0 then raise exception 'Choose a saved value for every conflicting field';end if;
  if c.kind='draft' then result=jsonb_build_object('revision',public.ges_save_event(c.event_id,current_revision,merged->'data'->'event'->>'name',(merged->'data'->'event'->>'date')::date,(merged->'data'->'event'->>'fieldSize')::integer,merged->'data'));else result=ges_private.live_call(case when c.kind='event' then 'update' else 'correct_score' end,jsonb_build_object('event_id',c.event_id,'player_id',c.player_id,'day',c.day,'payload',merged->'data','score_data',merged->'data','expected_revision',current_revision,'reason','Saved-copy conflict review','archived_review',true));end if; 
  update golf_safe_private.conflicts set resolved_at=now(),resolved_by=auth.uid(),resolution=args->'choices' where id=c.id;
  return jsonb_build_object('event_id',c.event_id,'kind',c.kind,'day',c.day,'player_id',c.player_id,'data',coalesce(result->'saved_data',merged->'data'),'revision',result->'revision');
 end if;
 raise exception 'Unknown review action';
end;$function$
;
revoke all on function ges_private.assert_archiveable(uuid) from public,anon,authenticated;
revoke all on function ges_private.delete_event_dependents() from public,anon,authenticated;

create table ges_private.cleanup_batches(
 id uuid primary key default gen_random_uuid(),actor uuid not null,created_at timestamptz not null default now(),
 undo_until timestamptz not null default now()+interval '14 days',fingerprint text not null,counts jsonb not null,
 backup jsonb,restored_at timestamptz,compacted_at timestamptz);
alter table ges_private.cleanup_batches enable row level security;
revoke all on ges_private.cleanup_batches from public,anon,authenticated;

create or replace function ges_private.retention_candidates(age_days integer) returns jsonb language sql stable set search_path='' as $$
 with eligible as (
 select 'review' kind,c.id,pg_column_size(to_jsonb(c)) bytes from golf_safe_private.conflicts c join ges_private.live_events e on e.id=c.event_id
 where c.resolved_at<now()-make_interval(days=>age_days) and e.status='archived' and e.event_data->'event'->'finalResults'->>'cloudAcceptedAt' is not null
 and (c.base_data is not null or c.local_data<>'{}' or c.remote_data<>'{}' or c.original_remote is not null)
 and not exists(select 1 from golf_safe_private.conflicts x where x.event_id in (e.id,e.draft_id) and x.resolved_at is null)
 union all select 'notification',id,pg_column_size(to_jsonb(j))+(select coalesce(sum(pg_column_size(to_jsonb(d))),0)::int from ges_private.push_deliveries d where d.job_id=j.id) from ges_private.push_jobs j where j.finished_at<now()-make_interval(days=>age_days)
 union all select 'expiredBackup',id,0 from ges_private.cleanup_batches where backup is not null and undo_until<now()
 ),bounded as(select *,sum(bytes)over(order by kind,id) total_bytes from eligible order by kind,id limit 25)
 select coalesce(jsonb_agg(jsonb_build_object('kind',kind,'id',id,'bytes',bytes) order by kind,id),'[]') from bounded where total_bytes<=10000000;
$$;

create or replace function public.ges_retention_control(p_action text,p_args jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$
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
  if ges_private.retention_candidates(age_days) is distinct from candidates then raise exception 'Cleanup candidates changed. Preview again' using errcode='40001';end if;
  for item in select * from jsonb_array_elements(candidates) loop
   row_id=(item->>'id')::uuid;
   if item->>'kind'='review' then
    select to_jsonb(c) into source from golf_safe_private.conflicts c where id=row_id;
    backup=backup||jsonb_build_array(jsonb_build_object('kind','review','row',source));
    update golf_safe_private.conflicts set base_data=null,local_data='{}',remote_data='{}',original_remote=null where id=row_id;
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
   row_id=(item->'row'->>'id')::uuid;
   if item->>'kind'='review' then
    select to_jsonb(c) into source from golf_safe_private.conflicts c where id=row_id for update;
    if source is null or source is distinct from ((item->'row')||'{"base_data":null,"local_data":{},"remote_data":{},"original_remote":null}'::jsonb) then raise exception 'Recovery row changed or parent was deleted. Restore stopped without overwriting records';end if;
    update golf_safe_private.conflicts set base_data=item->'row'->'base_data',local_data=item->'row'->'local_data',remote_data=item->'row'->'remote_data',original_remote=item->'row'->'original_remote' where id=row_id;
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
end;$$;
revoke all on function ges_private.retention_candidates(integer) from public,anon,authenticated;
revoke all on function public.ges_retention_control(text,jsonb) from public,anon;
grant execute on function public.ges_retention_control(text,jsonb) to authenticated;

create or replace function ges_private.delete_group_backup_payloads() returns trigger language plpgsql security definer set search_path='' as $$
begin
 update ges_private.cleanup_batches b set backup=(select coalesce(jsonb_agg(x),'[]') from jsonb_array_elements(b.backup)x where not(x->>'kind'='notification' and x->'row'->>'group_id'=old.id::text)) where exists(select 1 from jsonb_array_elements(b.backup)x where x->>'kind'='notification' and x->'row'->>'group_id'=old.id::text);
 update ges_private.cleanup_batches set backup=null,compacted_at=now() where backup='[]';
 return old;
end;$$;
create trigger delete_group_backup_payloads before delete on public.ges_groups for each row execute function ges_private.delete_group_backup_payloads();
revoke all on function ges_private.delete_group_backup_payloads() from public,anon,authenticated;
