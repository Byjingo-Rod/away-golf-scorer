begin;
-- Explicit DEMO flags survive renaming; legacy TEST/DEMO names are conservatively excluded.
-- No existing scores, awards, profiles or events are rewritten by this migration.
create or replace function ges_private.is_demonstration_event(p_group_id uuid,p_name text,p_data jsonb) returns boolean
language sql stable security definer set search_path='' as $$
 select coalesce((select is_test_customer from public.ges_groups where id=p_group_id),false) or
 
 coalesce(p_name,'') ~* '(^|[^[:alnum:]_])(TEST|DEMO|DEMONSTRATION)([^[:alnum:]_]|$)' or
 coalesce(p_data->'event'->>'testMode','false')='true' or
 coalesce(p_data->'event'->>'ridgeTestMode','false')='true' or
 coalesce(p_data->'event'->>'demonstration','false')='true' or
 nullif(p_data->'event'->>'demoBatch','') is not null or
 coalesce(p_data->'event'->'awardedResults'->>'test','false')='true' or
 exists(select 1 from jsonb_array_elements(case when jsonb_typeof(p_data->'players')='array' then p_data->'players' else '[]'::jsonb end) p where nullif(p->>'demoBatch','') is not null);
$$;
revoke all on function ges_private.is_demonstration_event(uuid,text,jsonb) from public,anon,authenticated;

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
 snapshot=snapshot||jsonb_build_object('finishedAt',clock_timestamp(),'finishedBy',auth.uid(),'name',e.name,'date',e.event_data->'event'->>'date','retentionReceipt',receipt,'test',ges_private.is_demonstration_event(e.group_id,e.name,e.event_data),'originalOutcomes',coalesce(e.event_data->'event'->'finalResults'->'outcomes','{}'));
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
create or replace function public.golf_annual_season(p_group_id uuid,p_year integer,p_action text default 'load',p_expected_revision bigint default 0,p_settings jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare season ges_private.annual_seasons;chosen jsonb;item jsonb;eid text;drop_n integer;n integer;report jsonb;award_doc jsonb;versions jsonb; season_start date; season_end date;
begin
 if auth.uid() is null or not coalesce(public.ges_can_access(p_group_id),false) then raise exception 'Group organiser access required' using errcode='42501';end if;
 if p_year is null or p_action is null or p_year not between 2000 and 2200 or p_action not in ('load','save','award','cancel') then raise exception 'Invalid annual season';end if;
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
 if season.settings ? 'cancelledAt' then
  raise exception 'This annual season has been cancelled';
 end if;
 if p_action='cancel' then
  if season.settings is null then raise exception 'Save the season before cancelling it';end if;
  update ges_private.annual_seasons
  set settings=settings||jsonb_build_object('cancelledAt',clock_timestamp()), revision=revision+1, updated_at=clock_timestamp()
  where group_id=p_group_id and year=p_year returning * into season;
  return jsonb_build_object('groupId',p_group_id,'year',p_year,'revision',season.revision,'settings',season.settings,'award',season.award);
 end if;
 if jsonb_typeof(p_settings->'drop') is distinct from 'number' or (p_settings->>'drop') !~ '^[1-5]$' or jsonb_typeof(p_settings->'eventIds') is distinct from 'array' then raise exception 'Choose one to five dropped rounds and a season event list';end if;
 if p_settings-array['drop','eventIds','startMonth','months']<>'{}'::jsonb then raise exception 'Unexpected season setting fields';end if;
 if p_settings ? 'startMonth' or p_settings ? 'months' then
  if coalesce(p_settings->>'startMonth','') !~ '^(0[1-9]|1[0-2])$' or coalesce(p_settings->>'months','') !~ '^([6-9]|1[0-2])$' then
   raise exception 'Choose a start month and a season lasting 6 to 12 months';
  end if;
  season_start=make_date(p_year,(p_settings->>'startMonth')::integer,1);
  season_end=(season_start+make_interval(months=>(p_settings->>'months')::integer))::date;
 else
  season_start=make_date(p_year,1,1);
  season_end=make_date(p_year+1,1,1);
 end if;
 drop_n=(p_settings->>'drop')::integer;chosen=p_settings->'eventIds';
 if (p_action='award' and jsonb_array_length(chosen)=0) or jsonb_array_length(chosen)>2000 or (select count(distinct value) from jsonb_array_elements_text(chosen))<>jsonb_array_length(chosen) then raise exception 'Choose distinct finished events';end if;
 for eid in select jsonb_array_elements_text(chosen) loop
  select event_data->'event'->'awardedResults' into item from ges_private.live_events where id::text=eid and group_id=p_group_id and not ges_private.is_demonstration_event(group_id,name,event_data);
  if item->>'finishedAt' is null or item->>'version' is distinct from '2' or coalesce((item->>'test')::boolean,false) or not exists(select 1 from jsonb_array_elements(item->'rounds') r where r->>'eligible'='true' and r->>'date'>=season_start::text and r->>'date'<season_end::text) then raise exception 'A selected event has no verified finished Stableford history within this season';end if;
 end loop;
 if p_action='award' then
  with events as (
   select e.id,e.name,e.event_data->'event'->'awardedResults' snapshot from ges_private.live_events e where e.group_id=p_group_id and chosen ? e.id::text
  ),rounds as (
   select (row_number() over(order by r->>'date',e.id,(r->>'day')::integer)-1)::integer idx,r||jsonb_build_object('eventId',e.id,'name',e.name) data
   from events e cross join lateral jsonb_array_elements(e.snapshot->'rounds') r where r->>'eligible'='true' and r->>'date'>=season_start::text and r->>'date'<season_end::text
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
