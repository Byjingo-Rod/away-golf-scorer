-- Completion and retention continue to use the original day numbers.
create function golf_safe_private.guard_round_cancellation() returns trigger
language plpgsql security definer set search_path='' as $$
declare
 plan jsonb := new.event_data->'event';
 previous jsonb := case when tg_op='UPDATE' then coalesce(old.event_data->'event'->'cancelledRounds','{}'::jsonb) else '{}'::jsonb end;
 cancelled jsonb := coalesce(plan->'cancelledRounds','{}'::jsonb);
 day_key text;
 day_number integer;
begin
 if jsonb_typeof(cancelled) is distinct from 'object' or not cancelled @> previous then
  raise exception 'Round cancellations cannot be overwritten' using errcode='22023';
 end if;
 for day_key in select key from jsonb_each(cancelled-ARRAY(select key from jsonb_each(previous))) loop
  if day_key !~ '^day[1-7]$' or cancelled->day_key <> 'true'::jsonb then
   raise exception 'Invalid cancelled round' using errcode='22023';
  end if;
  day_number=substring(day_key from 4)::integer;
  if tg_op <> 'UPDATE' or old.status <> 'locked' or new.status <> 'locked'
    or plan->>'eventType'='matchplay' or old.event_data->'event'->'finalResults'->>'confirmedAt' is not null
    or day_number > coalesce((old.event_data->'event'->>'days')::integer,1) then
   raise exception 'Round cancellation requires an open event' using errcode='22023';
  end if;
 end loop;
 return new;
end;$$;
revoke all on function golf_safe_private.guard_round_cancellation() from public,anon,authenticated;
create trigger event_round_cancellation_guard before insert or update of event_data
 on ges_private.live_events for each row execute function golf_safe_private.guard_round_cancellation();

-- The event row is the same lock already used by the score-save RPCs.
create function golf_safe_private.guard_cancelled_round_score() returns trigger
language plpgsql security definer set search_path='' as $$
declare cancelled boolean;
begin
 select event_data->'event'->'cancelledRounds'->('day'||new.day)='true'::jsonb
  into cancelled from ges_private.live_events where id=new.event_id for update;
 if cancelled then
  raise exception 'GOLF_ROUND_CANCELLED: This round was cancelled by the organiser.' using errcode='22023';
 end if;
 return new;
end;$$;
revoke all on function golf_safe_private.guard_cancelled_round_score() from public,anon,authenticated;
create trigger score_cancelled_round_guard before insert or update of score_data
 on ges_private.live_scores for each row execute function golf_safe_private.guard_cancelled_round_score();
create trigger score_cancelled_round_guard before insert or update of score_data
 on ges_private.live_trip_scores for each row execute function golf_safe_private.guard_cancelled_round_score();

CREATE OR REPLACE FUNCTION golf_safe_private.assert_event_complete(eid uuid, doc jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare p jsonb=doc->'event';d integer;g jsonb;idx integer;pid text;card jsonb;cards jsonb;roles jsonb;paper jsonb;h text;official jsonb;method text;revisions jsonb;
begin
 if coalesce((p->>'days')::integer,0) not between 1 and 7 then raise exception 'Invalid playing-day count';end if;
 if exists(select 1 from golf_safe_private.conflicts where event_id=eid and resolved_at is null
  and not coalesce(p->'cancelledRounds'->('day'||day)='true'::jsonb,false)) then raise exception 'Review saved copies before confirming final results';end if;
 for d in 1..coalesce((p->>'days')::integer,1) loop
   if p->'cancelledRounds'->('day'||d)='true'::jsonb then continue;end if;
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

create or replace function golf_safe_private.validate_awarded_snapshot(p jsonb,courses jsonb,all_cards jsonb,s jsonb) returns void
language plpgsql immutable set search_path='' as $$
declare d integer;r jsonb;person jsonb;pid text;points integer;eligible boolean;expected_count integer;comp jsonb;label text;winners jsonb;cid text;types text[];
begin
 if s->>'version' is distinct from '2' or jsonb_typeof(s->'rounds') is distinct from 'array' or jsonb_typeof(s->'competitions') is distinct from 'array' then raise exception 'Update the app before finishing this event';end if;
 if jsonb_array_length(s->'rounds')<>coalesce((p->>'days')::integer,1) then raise exception 'Every event day must be retained';end if;
 for d in 1..coalesce((p->>'days')::integer,1) loop
  if (select count(*) from jsonb_array_elements(s->'rounds') x where (x->>'day')::integer=d)<>1 then raise exception 'Missing or duplicate retained day';end if;
  select value into r from jsonb_array_elements(s->'rounds') where (value->>'day')::integer=d;
  if r->>'date' is distinct from coalesce(nullif(p->'dayDates'->>('day'||d),''),((p->>'date')::date+d-1)::text) or jsonb_typeof(r->'eligible') is distinct from 'boolean' or jsonb_typeof(r->'players') is distinct from 'array' then raise exception 'Invalid retained round';end if;
  eligible=not golf_safe_private.competition_on(p,'ambrose',d) and coalesce(p->'scoringMethods'->>('day'||d),'holeByHole')<>'finalGross';
  if p->'cancelledRounds'->('day'||d)='true'::jsonb then
   if r->'eligible' <> 'false'::jsonb or jsonb_array_length(r->'players') <> 0 then
    raise exception 'Cancelled rounds are excluded from award history';
   end if;
   continue;
  end if;
  expected_count=0;
  for pid in select * from golf_safe_private.awarded_field(p,d) loop
   expected_count=expected_count+1;points=golf_safe_private.awarded_points(p,courses,coalesce(all_cards->d::text,'{}'),pid,d);
   if points is null then eligible=false;end if;
   if (r->>'eligible')::boolean then
    if (select count(*) from jsonb_array_elements(r->'players') x where x->>'sourceId'=pid)<>1 then raise exception 'Missing or duplicate accepted player';end if;
    select value into person from jsonb_array_elements(r->'players') where value->>'sourceId'=pid;
    if person->>'id' is distinct from golf_safe_private.awarded_profile(p,pid,d) or jsonb_typeof(person->'points') is distinct from 'number' or (person->>'points')::numeric is distinct from points::numeric then raise exception 'Retained Stableford points differ from accepted scores';end if;
   end if;
  end loop;
  if expected_count=0 then eligible=false;end if;
  if eligible is distinct from (r->>'eligible')::boolean or jsonb_array_length(r->'players')<>(case when eligible then expected_count else 0 end) then raise exception 'Individual history eligibility does not match accepted cards';end if;
 end loop;
 if (select count(distinct x->>'id') from jsonb_array_elements(s->'competitions') x)<>jsonb_array_length(s->'competitions') then raise exception 'Duplicate retained competition';end if;
 for comp in select value from jsonb_array_elements(s->'competitions') loop
  if nullif(comp->>'id','') is null or comp->'definition'->>'id' is distinct from comp->>'id' or comp->'definition'->>'type' is distinct from comp->>'type' or (comp->'result'->>'complete') is distinct from 'true' or jsonb_typeof(comp->'rows') is distinct from 'array' or jsonb_typeof(comp->'winnerIds') is distinct from 'array' then raise exception 'Incomplete retained prize leaderboard';end if;
  if p->'cancelledRounds'->('day'||(comp->'definition'->>'day'))='true'::jsonb
   or exists(select 1 from jsonb_array_elements_text(coalesce(comp->'definition'->'days','[]'::jsonb)) as included(day)
     where p->'cancelledRounds'->('day'||included.day)='true'::jsonb) then
   raise exception 'Cancelled rounds cannot be included in prize results';
  end if;
  if comp->>'type'='single' then
   d=(comp->'definition'->>'day')::integer;
   select value into r from jsonb_array_elements(s->'rounds') where (value->>'day')::integer=d;
   if r is null or (r->>'eligible') is distinct from 'true' or jsonb_array_length(comp->'rows')<>jsonb_array_length(r->'players') then raise exception 'Daily leaderboard does not match accepted players';end if;
   for person in select value from jsonb_array_elements(r->'players') loop
    if (select count(*) from jsonb_array_elements(comp->'rows') x where x->>'id'=person->>'sourceId' and x->'total'=person->'points')<>1 then raise exception 'Daily leaderboard points differ from accepted cards';end if;
   end loop;
  end if;
  label=comp->>'label';
  select coalesce(jsonb_agg(key order by key),'[]') into winners from jsonb_each(coalesce(p->'finalResults'->'outcomes','{}')) where value ? label;
  if winners is distinct from (select coalesce(jsonb_agg(value order by value),'[]') from jsonb_array_elements_text(comp->'winnerIds')) then raise exception 'Retained prize winners differ from the original sign-off';end if;
 end loop;
 for label in select distinct jsonb_array_elements_text(value) from jsonb_each(coalesce(p->'finalResults'->'outcomes','{}')) loop
  if not exists(select 1 from jsonb_array_elements(s->'competitions') x where x->>'label'=label) then raise exception 'An awarded prize is missing';end if;
 end loop;
 for cid in select jsonb_array_elements_text(coalesce(p->'competitions','[]')) loop
  if p ? 'cancelledRounds' and not exists(
   select 1 from generate_series(1,coalesce((p->>'days')::integer,1)) as active(day)
   where not coalesce(p->'cancelledRounds'->('day'||active.day)='true'::jsonb,false)
    and golf_safe_private.competition_on(p,cid,active.day)) then continue;end if;
  if cid='eclectic' and p ? 'cancelledRounds' and not exists(
   select 1 from generate_series(1,coalesce((p->>'days')::integer,1)) as active(day)
   where not coalesce(p->'cancelledRounds'->('day'||active.day)='true'::jsonb,false)
    and golf_safe_private.competition_on(p,cid,active.day)
   group by p->>('course'||active.day) having count(*)>=2) then continue;end if;
  types=case cid when 'single' then array['single','combined'] when 'combined' then array['single','combined'] when 'teamPutts' then array['putts'] when 'best3of4' then array['best3'] when 'scratch' then array['scratch','scratchaggregate'] when 'stroke' then array['strokeNet','strokeGross','strokeAggregateNet','strokeAggregateGross'] when 'par3' then array['par3','par3team','par3aggregate','par3individualaggregate'] else array[cid] end;
  if not exists(select 1 from jsonb_array_elements(s->'competitions') x where x->>'type'=any(types)) then raise exception 'A selected competition is missing from retained results';end if;
  if cid=any(array['single','combined','fourball','teamPutts','best3of4','yellowBall','ntp','ambrose']) then
   for d in 1..coalesce((p->>'days')::integer,1) loop
    if not coalesce(p->'cancelledRounds'->('day'||d)='true'::jsonb,false) and golf_safe_private.competition_on(p,cid,d) and not exists(select 1 from jsonb_array_elements(s->'competitions') x where x->>'type'=any(types) and (x->'definition'->>'day')::integer=d) then raise exception 'A selected daily result is missing';end if;
   end loop;
  end if;
 end loop;
end;$$;

create or replace function public.golf_finish_awarded_event(p_event_id uuid,p_snapshot jsonb,p_expected_revision bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare e ges_private.live_events; snapshot jsonb; revisions jsonb; cards jsonb; legacy boolean; receipt jsonb; compact jsonb;
begin
 if auth.uid() is null or not coalesce(ges_private.live_owner(p_event_id),false) then raise exception 'Organiser access required' using errcode='42501';end if;
 select * into e from ges_private.live_events where id=p_event_id for update;
 if not found then raise exception 'Event unavailable';end if;
 if e.event_data->'event'->'awardedResults'->>'finishedAt' is not null then return e.event_data->'event'->'awardedResults';end if;
 if e.revision is distinct from p_expected_revision then raise exception 'Results changed. Reload before finishing' using errcode='PT409';end if;
 select coalesce(jsonb_object_agg(day::text||':'||scorer_player_id,revision),'{}') into revisions from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where event_id=p_event_id;
 legacy=e.status='archived' and e.event_data->'event'->'finalResults'->>'confirmedAt' is not null and e.event_data->'event'->'finalResults'->>'cloudAcceptedAt' is null;
 if legacy then
  if p_snapshot->>'legacy' is distinct from 'true' or jsonb_typeof(e.event_data->'event'->'finalResults'->'outcomes') is distinct from 'object' then raise exception 'Original awarded outcomes are required for legacy preservation';end if;
  snapshot=jsonb_build_object('version',2,'legacy',true,'eventId',p_event_id,'name',e.name,'date',e.event_data->'event'->>'date','originalFinalResults',e.event_data->'event'->'finalResults','rounds','[]'::jsonb,'competitions','[]'::jsonb,'historicalLeaderboardAvailable',false);
 else
  if e.event_data->'event'->'finalResults'->>'cloudAcceptedAt' is null then raise exception 'Final online sign-off required';end if;
  if p_snapshot->>'signoff' is distinct from e.event_data->'event'->'finalResults'->>'confirmedAt' or p_snapshot->>'eventId' is distinct from p_event_id::text then raise exception 'Invalid awarded sign-off';end if;
  if revisions is distinct from e.event_data->'event'->'finalResults'->'acceptedScoreRevisions' then raise exception 'Scorecards changed after sign-off';end if;
  select coalesce(jsonb_object_agg(d,c),'{}') into cards from (select day::text d,jsonb_object_agg(scorer_player_id,score_data) c from (select * from ges_private.live_scores union all select * from ges_private.live_trip_scores) s where event_id=p_event_id group by day) days;
  perform golf_safe_private.validate_awarded_snapshot(e.event_data->'event',coalesce(e.event_data->'courses','[]'),cards,p_snapshot);
  snapshot=jsonb_set(p_snapshot,'{rounds}',(
   select jsonb_agg(
    case when e.event_data->'event'->'cancelledRounds'->('day'||(r->>'day'))='true'::jsonb
     then r||jsonb_build_object('cancelled',true,'scorecards',coalesce(cards->(r->>'day'),'{}'::jsonb))
     else r - 'cancelled' - 'scorecards' end order by (r->>'day')::integer)
   from jsonb_array_elements(p_snapshot->'rounds') r
  ));
 end if;
 receipt=jsonb_build_object('schema',2,'eventId',p_event_id,'workspaceId',e.event_data->'event'->>'workspaceId','acceptedScoreRevisions',revisions,'sourceDigest',encode(sha256(convert_to(e.event_data::text||revisions::text,'UTF8')),'hex'),'clearedReviews',(select count(*) from golf_safe_private.conflicts where event_id=p_event_id),'clearedCorrections',(select count(*) from golf_safe_private.corrections where event_id=p_event_id));
 snapshot=snapshot||jsonb_build_object('finishedAt',clock_timestamp(),'finishedBy',auth.uid(),'name',e.name,'date',e.event_data->'event'->>'date','retentionReceipt',receipt,'test',ges_private.is_demonstration_event(e.group_id,e.name,e.event_data),'originalOutcomes',coalesce(e.event_data->'event'->'finalResults'->'outcomes','{}'));
 snapshot=snapshot||jsonb_build_object('groupId',e.group_id,'retentionReceipt',receipt||jsonb_build_object('draftId',e.draft_id));
 compact=golf_safe_private.compact_awarded_document(e.event_data,snapshot);
 if e.event_data->'event' ? 'cancelledRounds' then
  compact=jsonb_set(compact,'{event,cancelledRounds}',e.event_data->'event'->'cancelledRounds');
 end if;
 update ges_private.live_events set event_data=compact,status='archived' ,revision=revision+1,updated_at=clock_timestamp() where id=p_event_id;
 update public.ges_events set status='archived',planning_data=jsonb_build_object('event',(compact->'event')||jsonb_build_object('awardedResults',jsonb_build_object('eventId',p_event_id,'finishedAt',snapshot->>'finishedAt','referenceOnly',true)),'courseSnapshots',compact->'courses'),revision=revision+1,updated_at=clock_timestamp() where id=e.draft_id;
 delete from golf_safe_private.conflicts where event_id=p_event_id;
 delete from golf_safe_private.corrections where event_id=p_event_id;
 delete from golf_safe_private.conflicts where event_id=e.draft_id;delete from golf_safe_private.corrections where event_id=e.draft_id;delete from ges_private.event_signoffs where event_id=p_event_id;
 return snapshot;
end;$$;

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
 if source.revision is distinct from p_expected_revision then raise exception 'Source event changed. Refresh first' using errcode='PT409';end if;
 doc=source.planning_data;plan=coalesce(doc->'event','{}');
 plan=plan-array['scoring','roundFinalised','prizesAwarded','awardedResults','finalResults','lastFinalResults','historyRecordedAt','cloudEventId','pastCloudEventId','publicationId','workspaceId','id','joinCode','courseSnapshot','roundClosedAt','scoringOpenedEarly','manualScorecards','finalScores','fullCardDrafts','organiserCorrections','emergencyRecoveryLog','emergencyReplacements','lockedAt','publishedAt','finalUpdateAt','previewPublishedAt','cancelledAt','playerStartingHoleNotice','playerVerificationStage','returnToMarkedVerification','handicapHistoryRecordedAt','playerPreviewAck','pastEventReadOnly','archivedJoinCode','draftStep','setupStage'];
 for key in select jsonb_object_keys(plan) loop if key like 'player%' and key not in ('playerSubstitutions') then plan=plan-key;end if;end loop;
 -- Never copy layout overlays/history or player acknowledgement state to the next event.
 plan=plan-'courseLayouts'-'layoutHistory'-'playerLayoutAck'-'cancelledRounds';
 -- Event-specific substitutions must never become the next event's player identity.
 plan=plan-'playerSubstitutions';
 plan=plan||jsonb_build_object('name',trim(p_name),'date',p_date,'status','planned','locked',false);
 if jsonb_typeof(plan->'dayDates')='object' then
  for key,value in select * from jsonb_each(plan->'dayDates') loop
   plan=jsonb_set(plan,array['dayDates',key],to_jsonb(((value#>>'{}')::date+(p_date-source.event_date))::text));
  end loop;
 end if;
 -- Keep the source event's official course card snapshots unchanged.
 doc=jsonb_build_object('event',plan,'courseSnapshots',coalesce(doc->'courseSnapshots','[]'),'repeatedFrom',source.id,'repeatActor',auth.uid());
 insert into public.ges_events(id,group_id,name,event_date,field_size,status,planning_data,results_data) values(p_request_id,source.group_id,trim(p_name),p_date,source.field_size,'draft',doc,'{}');
 return p_request_id;
end;$$;
revoke all on function public.ges_repeat_event(uuid,bigint,text,date,uuid) from public,anon;
grant execute on function public.ges_repeat_event(uuid,bigint,text,date,uuid) to authenticated;
