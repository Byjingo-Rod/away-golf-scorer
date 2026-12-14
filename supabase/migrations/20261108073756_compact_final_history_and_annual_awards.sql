begin;
-- Pure helpers: no network, no production-row updates, no caller privileges.
create or replace function golf_safe_private.awarded_field(p jsonb,d integer) returns setof text
language sql immutable set search_path='' as $$
 select id from jsonb_array_elements_text(coalesce(p->'dayFields'->('day'||d),p->'confirmed','[]')) t(id)
 where id<>'system-no-partner' and id<>coalesce(p->'emergencyReplacements'->('day'||d)->>'missingPlayerId','')
 and (p->'dayFields'->('day'||d) is not null or coalesce(p->'dayAvailability'->id->>d::text,'true')<>'false');
$$;
create or replace function golf_safe_private.awarded_profile(p jsonb,pid text,d integer) returns text
language plpgsql immutable set search_path='' as $$
declare person text=pid;r jsonb;
begin
 if jsonb_array_length(coalesce(p->'playerSubstitutions'->pid,'[]'))>0 then
  person=p->'playerSubstitutions'->pid->0->'previous'->>'id';
  for r in select value from jsonb_array_elements(p->'playerSubstitutions'->pid) loop
   if (r->>'fromDay')::integer<=d then person=r->'replacement'->>'id';end if;
  end loop;
 end if;return person;
end;$$;
create or replace function golf_safe_private.awarded_points(p jsonb,courses jsonb,cards jsonb,pid text,d integer) returns integer
language plpgsql immutable set search_path='' as $$
declare c jsonb;card jsonb;entry jsonb;r jsonb;v jsonb;category text='men';tee text;idx text;primary_idx integer;hcp integer;shots integer;extra integer;par integer;h integer;total integer=0;g text;gi integer=0;
begin
 if coalesce(p->'scoringMethods'->>('day'||d),'holeByHole')='finalGross' or golf_safe_private.competition_on(p,'ambrose',d) then return null;end if;
 entry=coalesce(cards->pid->'_finalScore',p->'finalScores'->('day'||d)->pid);
 if entry->>'kind'='stableford' and nullif(entry->>'confirmedAt','') is not null then return (entry->>'total')::integer;end if;
 for r in select value from jsonb_array_elements(coalesce(p->'groupSetup'->('day'||d)->'groups','[]')) loop
  if r ? pid then
   entry=p->'manualScorecards'->('day'||d)->'groups'->gi::text;
   if entry->>'status'='submitted' and nullif(entry->'players'->pid->'single'->>'total','') is not null then return (entry->'players'->pid->'single'->>'total')::integer;end if;
   exit;
  end if;gi=gi+1;
 end loop;
 if coalesce(p->>'courseCategoryVersion','') not in ('','0','false') and p->'gaCategories'->>pid='women' then category='women';end if;
 tee=coalesce(nullif(p->'teeSelectionByCategory'->('day'||d)->>category,''),nullif(p->'teeSelection'->>('day'||d),''),'middle');
 select value into c from jsonb_array_elements(courses) where value->>'id'=p->>('course'||d);
 if category='women' then c=c->'womenTeeData';end if;
 card=c->'teeScorecards'->tee;
 if card is null then select value into card from jsonb_array_elements(coalesce(c->'versions','[]')) where value->>'id'=c->>'activeVersionId' limit 1;card=coalesce(card,c->'versions'->0);end if;
 if p->'courseLayouts'->('day'||d) is not null then card=golf_safe_private.layout_card(card,p->'courseLayouts'->('day'||d),category||':'||tee);end if;
 hcp=coalesce(nullif(p->'teeHandicaps'->('day'||d)->tee->>pid,'')::integer,nullif(p->'dailyHandicaps'->('day'||d)->>pid,'')::integer);
 if hcp is null or card is null then return null;end if;
 for h in 1..18 loop
  entry=p->'organiserCorrections'->('day'||d)->pid->h::text;
  if nullif(entry->>'gross','') is null then
   select value->h::text->'official' into entry from jsonb_each(cards) where value->h::text->'official'->>'playerId'=pid and nullif(value->h::text->'official'->>'gross','') is not null limit 1;
  end if;
  g=entry->>'gross';par=nullif(card->'par'->>(h-1),'')::integer;idx=card->'index'->>(h-1);
  if g is null or par is null or idx is null then return null;end if;
  if upper(g)='P' then continue;end if;
  primary_idx=split_part(idx,'/',1)::integer;shots=0;
  if hcp<0 then shots=-(abs(hcp)/18)-case when primary_idx>18-(abs(hcp)%18) then 1 else 0 end;
  elsif hcp>0 and position('/' in idx)>0 then
   select count(*)::integer into shots from unnest(string_to_array(idx,'/')) x where btrim(x)::integer>0 and btrim(x)::integer<=hcp;
   if hcp>36 and not (p->'finalResults'->>'confirmedAt' is not null and coalesce(p->'finalResults'->>'scoringRulesVersion','')<>'2') then extra=hcp-36;shots=shots+extra/18+case when primary_idx<=extra%18 then 1 else 0 end;end if;
  elsif hcp>0 then shots=hcp/18+case when primary_idx<=hcp%18 then 1 else 0 end;end if;
  total=total+greatest(0,2+par+shots-g::integer);
 end loop;return total;
end;$$;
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
  types=case cid when 'single' then array['single','combined'] when 'combined' then array['single','combined'] when 'teamPutts' then array['putts'] when 'best3of4' then array['best3'] when 'scratch' then array['scratch','scratchaggregate'] when 'stroke' then array['strokeNet','strokeGross','strokeAggregateNet','strokeAggregateGross'] when 'par3' then array['par3','par3team','par3aggregate','par3individualaggregate'] else array[cid] end;
  if not exists(select 1 from jsonb_array_elements(s->'competitions') x where x->>'type'=any(types)) then raise exception 'A selected competition is missing from retained results';end if;
  if cid=any(array['single','combined','fourball','teamPutts','best3of4','yellowBall','ntp','ambrose']) then
   for d in 1..coalesce((p->>'days')::integer,1) loop
    if golf_safe_private.competition_on(p,cid,d) and not exists(select 1 from jsonb_array_elements(s->'competitions') x where x->>'type'=any(types) and (x->'definition'->>'day')::integer=d) then raise exception 'A selected daily result is missing';end if;
   end loop;
  end if;
 end loop;
end;$$;
create or replace function golf_safe_private.compact_awarded_document(doc jsonb,snapshot jsonb) returns jsonb
language sql immutable set search_path='' as $$
 select jsonb_build_object('event',coalesce((select jsonb_object_agg(key,value) from jsonb_each(doc->'event') where key=any(array[
 'name','date','dayDates','timeZone','days','fieldSize','confirmed','dayFields','dayAvailability','gaCategories','dailyHandicaps','teeHandicaps','courseCategoryVersion','course1','course2','course3','course4','course5','course6','course7','teeSelection','teeSelectionByCategory','courseLayouts','groupSetup','sharedPositions','playerSubstitutions','emergencyReplacements','competitions','competitionDays','scoringMethods','manualScorecards','finalScores','organiserCorrections','finalResults','historyRecordedAt','historyBaseline','handicapHistoryRecordedAt','specialRules','benefits','startMode','startHole','startHoles','firstTeeTime','teeInterval','teeIntervals','puttingFormat','scratchFormat','scratchMaxHcp','scratchScoringMode','scratchCountingRounds','strokeCountingMode','strokeDailyResults','strokeAggregateEnabled','strokeAggregateMode','strokeScoringMode','singleStablefordFormat','stablefordCountingRounds','countingRounds','fourballFormat','par3Mode','par3Format','eclecticGroups','capTeams','ambroseMinimumDrives','ambroseScoringMode','ambroseRoleAssignments','ntpSelections','ntpDay1Count','ntpDay2Count','ntpJackpot','ntpJackpotFormat','yellowBallDays','yellowBallRotation','yellowBallLost','yellowBallRules'
 ])),'{}')||jsonb_build_object('awardedResults',snapshot,'locked',true,'status','completed','retentionSchema',2),
 'players',coalesce((select jsonb_agg(jsonb_build_object('id',x->>'id','name',x->>'name','gaCategory',x->>'gaCategory')) from jsonb_array_elements(coalesce(doc->'players','[]')) x),'[]'),
 'courses',coalesce(doc->'courses',doc->'courseSnapshots',doc->'event'->'courseSnapshot','[]'));
$$;
revoke all on function golf_safe_private.awarded_field(jsonb,integer),golf_safe_private.awarded_profile(jsonb,text,integer),golf_safe_private.awarded_points(jsonb,jsonb,jsonb,text,integer),golf_safe_private.validate_awarded_snapshot(jsonb,jsonb,jsonb,jsonb),golf_safe_private.compact_awarded_document(jsonb,jsonb) from public,anon,authenticated;

create or replace function public.golf_finish_awarded_event(p_event_id uuid,p_snapshot jsonb,p_expected_revision bigint)
returns jsonb language plpgsql security definer set search_path='' as $$
declare e ges_private.live_events; snapshot jsonb; revisions jsonb; cards jsonb; legacy boolean; receipt jsonb; compact jsonb;
begin
 if auth.uid() is null or not coalesce(ges_private.live_owner(p_event_id),false) then raise exception 'Organiser access required' using errcode='42501';end if;
 select * into e from ges_private.live_events where id=p_event_id for update;
 if not found then raise exception 'Event unavailable';end if;
 if e.event_data->'event'->'awardedResults'->>'finishedAt' is not null then return e.event_data->'event'->'awardedResults';end if;
 if e.revision is distinct from p_expected_revision then raise exception 'Results changed. Reload before finishing' using errcode='40001';end if;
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
  snapshot=p_snapshot;
 end if;
 receipt=jsonb_build_object('schema',2,'eventId',p_event_id,'workspaceId',e.event_data->'event'->>'workspaceId','acceptedScoreRevisions',revisions,'sourceDigest',encode(sha256(convert_to(e.event_data::text||revisions::text,'UTF8')),'hex'),'clearedReviews',(select count(*) from golf_safe_private.conflicts where event_id=p_event_id),'clearedCorrections',(select count(*) from golf_safe_private.corrections where event_id=p_event_id));
 snapshot=snapshot||jsonb_build_object('finishedAt',clock_timestamp(),'finishedBy',auth.uid(),'name',e.name,'date',e.event_data->'event'->>'date','retentionReceipt',receipt,'test',coalesce((e.event_data->'event'->>'testMode')::boolean,false) or coalesce((e.event_data->'event'->>'ridgeTestMode')::boolean,false) or e.name ~* E'\\mTEST\\M','originalOutcomes',coalesce(e.event_data->'event'->'finalResults'->'outcomes','{}'));
 snapshot=snapshot||jsonb_build_object('groupId',e.group_id,'retentionReceipt',receipt||jsonb_build_object('draftId',e.draft_id));
 compact=golf_safe_private.compact_awarded_document(e.event_data,snapshot);
 update ges_private.live_events set event_data=compact,status='archived' ,revision=revision+1,updated_at=clock_timestamp() where id=p_event_id;
 update public.ges_events set status='archived',planning_data=jsonb_build_object('event',(compact->'event')||jsonb_build_object('awardedResults',jsonb_build_object('eventId',p_event_id,'finishedAt',snapshot->>'finishedAt','referenceOnly',true)),'courseSnapshots',compact->'courses'),revision=revision+1,updated_at=clock_timestamp() where id=e.draft_id;
 delete from golf_safe_private.conflicts where event_id=p_event_id;
 delete from golf_safe_private.corrections where event_id=p_event_id;
 delete from golf_safe_private.conflicts where event_id=e.draft_id;delete from golf_safe_private.corrections where event_id=e.draft_id;delete from ges_private.event_signoffs where event_id=p_event_id;
 return snapshot;
end;$$;
revoke all on function public.golf_finish_awarded_event(uuid,jsonb,bigint) from public,anon;
grant execute on function public.golf_finish_awarded_event(uuid,jsonb,bigint) to authenticated;
create or replace function golf_safe_private.protect_finished_draft() returns trigger language plpgsql set search_path='' as $$
begin
 if old.planning_data->'event'->'awardedResults'->>'finishedAt' is not null then
  if tg_op='DELETE' then raise exception 'GOLF_FINISHED: Retained event reference cannot be deleted' using errcode='42501';end if;
  if (new.planning_data,new.results_data,new.name,new.event_date,new.status,new.field_size) is distinct from (old.planning_data,old.results_data,old.name,old.event_date,old.status,old.field_size) then raise exception 'GOLF_FINISHED: Retained event reference is final' using errcode='42501';end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end;$$;
revoke all on function golf_safe_private.protect_finished_draft() from public,anon,authenticated;
create trigger golf_finished_draft_guard before update or delete on public.ges_events for each row execute function golf_safe_private.protect_finished_draft();
commit;

-- Group-scoped settings and immutable annual awards. No existing season is created.
begin;
create table ges_private.annual_seasons(
 group_id uuid not null references public.ges_groups(id),
 year integer not null check(year between 2000 and 2200),
 revision bigint not null default 1,
 settings jsonb not null,
 award jsonb,
 updated_at timestamptz not null default clock_timestamp(),
 primary key(group_id,year)
);
alter table ges_private.annual_seasons enable row level security;
revoke all on ges_private.annual_seasons from public,anon,authenticated;
create or replace function ges_private.protect_annual_award() returns trigger language plpgsql set search_path='' as $$
begin
 if old.award is not null then raise exception 'The awarded annual prize must be retained unchanged' using errcode='42501';end if;
 if tg_op='DELETE' then return old;end if;return new;
end;$$;
create trigger annual_award_immutable before update or delete on ges_private.annual_seasons for each row execute function ges_private.protect_annual_award();
revoke all on function ges_private.protect_annual_award() from public,anon,authenticated;
create or replace function public.golf_annual_season(p_group_id uuid,p_year integer,p_action text default 'load',p_expected_revision bigint default 0,p_settings jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare season ges_private.annual_seasons;chosen jsonb;item jsonb;eid text;drop_n integer;n integer;report jsonb;award_doc jsonb;versions jsonb;
begin
 if auth.uid() is null or not coalesce(public.ges_can_access(p_group_id),false) then raise exception 'Group organiser access required' using errcode='42501';end if;
 if p_year is null or p_action is null or p_year not between 2000 and 2200 or p_action not in ('load','save','award') then raise exception 'Invalid annual season';end if;
 if p_action<>'load' then
  perform 1 from public.ges_groups where id=p_group_id and enabled and archived_at is null and setup_status='active' for update;
  if not found then raise exception 'Active group required';end if;
 end if;
 select * into season from ges_private.annual_seasons where group_id=p_group_id and year=p_year for update;
 if p_action='load' then return jsonb_build_object('groupId',p_group_id,'year',p_year,'revision',coalesce(season.revision,0),'settings',season.settings,'award',season.award);end if;
 if season.award is not null then
  if p_action='award' and season.settings=p_settings then return jsonb_build_object('revision',season.revision,'settings',season.settings,'award',season.award);end if;
  raise exception 'The annual prize is already awarded; its settings and results are final';
 end if;
 if coalesce(season.revision,0) is distinct from p_expected_revision then raise exception 'Season changed on another device. Reload before saving' using errcode='40001';end if;
 if jsonb_typeof(p_settings->'drop') is distinct from 'number' or (p_settings->>'drop') !~ '^[1-5]$' or jsonb_typeof(p_settings->'eventIds') is distinct from 'array' then raise exception 'Choose one to five dropped rounds and a season event list';end if;
 if p_settings-array['drop','eventIds']<>'{}'::jsonb then raise exception 'Unexpected season setting fields';end if;
 drop_n=(p_settings->>'drop')::integer;chosen=p_settings->'eventIds';
 if jsonb_array_length(chosen)=0 or jsonb_array_length(chosen)>2000 or (select count(distinct value) from jsonb_array_elements_text(chosen))<>jsonb_array_length(chosen) then raise exception 'Choose distinct finished events';end if;
 for eid in select jsonb_array_elements_text(chosen) loop
  select event_data->'event'->'awardedResults' into item from ges_private.live_events where id::text=eid and group_id=p_group_id;
  if item->>'finishedAt' is null or item->>'version' is distinct from '2' or coalesce((item->>'test')::boolean,false) or not exists(select 1 from jsonb_array_elements(item->'rounds') r where r->>'eligible'='true' and left(r->>'date',5)=p_year::text||'-') then raise exception 'A selected event has no verified finished Stableford history for this year';end if;
 end loop;
 if p_action='award' then
  with events as (
   select e.id,e.name,e.event_data->'event'->'awardedResults' snapshot from ges_private.live_events e where e.group_id=p_group_id and chosen ? e.id::text
  ),rounds as (
   select (row_number() over(order by r->>'date',e.id,(r->>'day')::integer)-1)::integer idx,r||jsonb_build_object('eventId',e.id,'name',e.name) data
   from events e cross join lateral jsonb_array_elements(e.snapshot->'rounds') r where r->>'eligible'='true' and left(r->>'date',5)=p_year::text||'-'
  ),members as (
   select distinct on(id) id,name from (
    select p.id::text id,p.name,0 priority from public.ges_players p where p.group_id=p_group_id
    union all select p->>'id',p->>'name',1 from rounds r cross join lateral jsonb_array_elements(r.data->'players') p
   ) all_members order by id,priority,name
  ),scores as (
   select m.id,m.name,r.idx,coalesce((p->>'points')::integer,0) points,p is null missed
   from members m cross join rounds r left join lateral (select value p from jsonb_array_elements(r.data->'players') where value->>'id'=m.id) player on true
  ),ordered as (
   select *,row_number() over(partition by id order by points desc,idx) <= greatest(0,(select count(*) from rounds)-drop_n) counted from scores
  ),totals as (
   select id,name,sum(case when counted then points else 0 end)::integer total,count(*) filter(where not missed)::integer played,
   jsonb_agg(jsonb_build_object('index',idx,'points',points,'missed',missed,'counted',counted) order by idx) scores from ordered group by id,name
  ),ranked as (select *,rank() over(order by total desc) place from totals)
  select jsonb_build_object('year',p_year,'drop',drop_n,'count',greatest(0,(select count(*) from rounds)-drop_n),'rounds',coalesce((select jsonb_agg(data order by idx) from rounds),'[]'),
   'rows',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'total',total,'played',played,'rank',place,'scores',scores) order by total desc,name,id) from ranked),'[]')) into report;
  if (report->>'count')::integer<1 then raise exception 'More finished eligible rounds are needed before awarding the annual prize';end if;
  select jsonb_agg(jsonb_build_object('eventId',id,'finishedAt',event_data->'event'->'awardedResults'->>'finishedAt','sourceDigest',event_data->'event'->'awardedResults'->'retentionReceipt'->>'sourceDigest') order by id) into versions from ges_private.live_events where group_id=p_group_id and chosen ? id::text;
  award_doc=report||jsonb_build_object('awardedAt',clock_timestamp(),'awardedBy',auth.uid(),'eventVersions',versions,'tieRule','Equal aggregate totals share a place');
 end if;
 insert into ges_private.annual_seasons(group_id,year,settings,award) values(p_group_id,p_year,p_settings,award_doc)
 on conflict(group_id,year) do update set settings=excluded.settings,award=excluded.award,revision=annual_seasons.revision+1,updated_at=clock_timestamp() returning * into season;
 return jsonb_build_object('groupId',p_group_id,'year',p_year,'revision',season.revision,'settings',season.settings,'award',season.award);
end;$$;
revoke all on function public.golf_annual_season(uuid,integer,text,bigint,jsonb) from public,anon;
grant execute on function public.golf_annual_season(uuid,integer,text,bigint,jsonb) to authenticated;
commit;
