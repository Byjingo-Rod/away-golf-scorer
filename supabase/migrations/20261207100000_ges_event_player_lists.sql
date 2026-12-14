-- Event-only profiles live in the organiser draft. Scoring clients receive only
-- the existing public player projection, and invitations read contacts privately.
create function ges_private.event_players(p_plan jsonb)
returns table(id text,name text,details jsonb)
language sql immutable set search_path='' as $$
  with entered as (
    select r from jsonb_array_elements(case
      when p_plan->>'eventType' is distinct from 'matchplay' and jsonb_typeof(p_plan->'eventRoster')='array'
      then p_plan->'eventRoster' else '[]'::jsonb end) r
    union all
    select s from jsonb_array_elements(case
      when p_plan->>'eventType'='matchplay' and jsonb_typeof(p_plan#>'{matchplaySetup,divisions}')='array'
      then p_plan#>'{matchplaySetup,divisions}' else '[]'::jsonb end) d
      cross join lateral jsonb_array_elements(case when jsonb_typeof(d->'seeds')='array'
        then d->'seeds' else '[]'::jsonb end) s
      where s->'eventPlayer'='true'::jsonb
  )
  select r->>'id',trim(r->>'name'),r->'details'
  from entered
  where r->>'id' ~* '^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$'
    and length(trim(r->>'name')) between 1 and 120
    and jsonb_typeof(r->'name')='string';
$$;
revoke all on function ges_private.event_players(jsonb) from public,anon,authenticated;

do $$
declare definition text; before_text text;
begin
  definition=pg_get_functiondef('ges_private.event_allowance()'::regprocedure);
  before_text='for pid in select jsonb_array_elements_text(coalesce(plan->''confirmed'',''[]'')) loop';
  if strpos(definition,before_text)=0 then raise exception 'Unexpected event allowance definition'; end if;
  definition=replace(definition,before_text,$patch$
  if tg_op='UPDATE' and published and plan->'eventRoster' is null and old.planning_data#>'{event,eventRoster}' is not null then
   plan=jsonb_set(plan,'{eventRoster}',old.planning_data#>'{event,eventRoster}');
  end if;
  if plan ? 'eventRoster' then
   if jsonb_typeof(plan->'eventRoster') is distinct from 'array' then raise exception 'Invalid event player list'; end if;
   if jsonb_array_length(plan->'eventRoster')>allowance
      or jsonb_array_length(plan->'eventRoster')<>(select count(distinct id) from ges_private.event_players(plan)) then
    raise exception 'Check the event player list and approved player limit';
   end if;
  end if;
  for pid in select jsonb_array_elements_text(coalesce(plan->'confirmed','[]')) loop
$patch$);
  before_text='then raise exception ''Select active players from this group''';
  if strpos(definition,before_text)=0 then raise exception 'Unexpected event player validation'; end if;
  execute replace(definition,before_text,$patch$
   and not exists(select 1 from ges_private.event_players(plan) p where p.id=pid)
   then raise exception 'Select active group players or players saved to this event'
$patch$);

  definition=pg_get_functiondef('ges_private.live_call(text,jsonb)'::regprocedure);
  before_text='plan=payload->''event'';players=payload->''players'';';
  if strpos(definition,before_text)=0 then raise exception 'Unexpected Stroke Play event projection'; end if;
  definition=replace(definition,before_text,'plan=(payload->''event'')-''eventRoster'';players=payload->''players'';');
  before_text='then raise exception ''Publication includes a player outside the active group''';
  if strpos(definition,before_text)=0 then raise exception 'Unexpected Stroke Play player validation'; end if;
  definition=replace(definition,before_text,$patch$
    and not exists(select 1 from ges_private.event_players(d.planning_data->'event') p where p.id=row->>'id')
    then raise exception 'Publication includes a player outside this event and the active group'
$patch$);
  before_text='from public.ges_players p where p.group_id=g.id and p.id::text in (select value->>''id'' from jsonb_array_elements(payload->''players''));';
  if strpos(definition,before_text)=0 then raise exception 'Unexpected Stroke Play player projection'; end if;
  execute replace(definition,before_text,$patch$
   from (
     select id,name from ges_private.event_players(d.planning_data->'event')
     union all
     select r.id::text,r.name from public.ges_players r where r.group_id=g.id
       and not exists(select 1 from ges_private.event_players(d.planning_data->'event') v where v.id=r.id::text)
   ) p where p.id in (select value->>'id' from jsonb_array_elements(payload->'players'));
$patch$);

  definition=pg_get_functiondef('public.ges_matchplay_source(uuid,uuid)'::regprocedure);
  before_text='from public.ges_players where group_id=draft.group_id and active';
  if strpos(definition,before_text)=0 then raise exception 'Unexpected Match Play roster source'; end if;
  execute replace(definition,before_text,$patch$
    from (
      select id,name from ges_private.event_players(plan)
      union all
      select r.id::text,r.name from public.ges_players r where r.group_id=draft.group_id and r.active
        and not exists(select 1 from ges_private.event_players(plan) v where v.id=r.id::text)
    ) event_players where true
$patch$);
end $$;

create function ges_private.preserve_planning_event_roster() returns trigger
language plpgsql set search_path='' as $$
begin
  new.planning_data:=jsonb_set(new.planning_data,'{event,eventRoster}',old.planning_data#>'{event,eventRoster}');
  return new;
end $$;
create trigger preserve_planning_event_roster
before update of planning_data on public.ges_events for each row
when (new.status<>'archived'
  and jsonb_typeof(old.planning_data#>'{event,eventRoster}')='array'
  and jsonb_typeof(new.planning_data->'event')='object'
  and new.planning_data#>'{event,eventRoster}' is null)
execute function ges_private.preserve_planning_event_roster();
revoke all on function ges_private.preserve_planning_event_roster() from public,anon,authenticated;

do $$
declare definition text; before_text text;
begin
  definition=pg_get_functiondef('public.ges_stroke_invitation_event(uuid,uuid)'::regprocedure);
  before_text='where p.event_id=e.id)';
  if strpos(definition,before_text)=0 then raise exception 'Unexpected Stroke Play invitation preview source'; end if;
  definition=replace(definition,before_text,$patch$
      left join lateral ges_private.event_players(d.planning_data->'event') event_profile on event_profile.id=p.player_id
      where p.event_id=e.id)
$patch$);
  execute replace(definition,
    '''firstName'',r.details->>''firstName'',''email'',lower(trim(r.details->>''email''))',
    '''firstName'',coalesce(event_profile.details,r.details)->>''firstName'',''email'',lower(trim(coalesce(event_profile.details,r.details)->>''email''))');

  definition=pg_get_functiondef('public.ges_stroke_invitation_admin(uuid,uuid,text,jsonb)'::regprocedure);
  before_text='join public.ges_players g on g.group_id=e.group_id and g.id::text=p.player_id';
  if strpos(definition,before_text)=0 then raise exception 'Unexpected Stroke Play invitation send source'; end if;
  definition=replace(definition,before_text,$patch$
        join public.ges_events d on d.id=e.draft_id and d.group_id=e.group_id
        left join public.ges_players g on g.group_id=e.group_id and g.id::text=p.player_id
        left join lateral ges_private.event_players(d.planning_data->'event') event_profile on event_profile.id=p.player_id
$patch$);
  execute replace(definition,'lower(trim(g.details->>''email''))','lower(trim(coalesce(event_profile.details,g.details)->>''email''))');
end $$;
