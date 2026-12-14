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
 if coalesce(season.revision,0) is distinct from p_expected_revision then raise exception 'Season changed on another device. Reload before saving' using errcode='PT409';end if;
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
