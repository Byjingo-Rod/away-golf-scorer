create table ges_private.stroke_player_codes (
  event_id uuid primary key references ges_private.live_events(id) on delete cascade,
  code text unique not null default ('P'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,5)))
);
alter table ges_private.stroke_player_codes enable row level security;
revoke all on ges_private.stroke_player_codes from public,anon,authenticated;

create function ges_private.allocate_stroke_player_code() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if new.event_data#>>'{event,eventType}' is distinct from 'matchplay' and new.status<>'archived' and new.event_data#>>'{event,joiningProtocol}'='role-codes' then
    for attempt in 1..10 loop
      insert into ges_private.stroke_player_codes(event_id) values(new.id) on conflict (code) do nothing;
      if found then return new; end if;
    end loop;
    raise exception 'Could not allocate a player code';
  end if;
  return new;
end $$;
create trigger allocate_stroke_player_code after insert on ges_private.live_events
for each row execute function ges_private.allocate_stroke_player_code();

create function public.ges_organiser_role_codes(p_event uuid) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('playerCode',coalesce(c.code,e.join_code),'spectatorCode',case when c.code is not null then e.join_code end)
  from ges_private.live_events e left join ges_private.stroke_player_codes c on c.event_id=e.id
  where e.id=p_event and ges_private.live_owner(e.id);
$$;

create function public.ges_role_code_lookup(p_code text) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_object('role',case when e.join_code=upper(trim(p_code)) then 'spectator' else 'player' end,
    'eventName',e.name)
  from ges_private.live_events e join ges_private.stroke_player_codes c on c.event_id=e.id
  join public.ges_groups g on g.id=e.group_id
  where (e.join_code=upper(trim(p_code)) or c.code=upper(trim(p_code))) and e.status<>'archived'
    and g.enabled and g.archived_at is null and g.setup_status='active';
$$;

create or replace function public.ges_live(p_action text,p_args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare entry_code text; mapped text; hint jsonb;
begin
  if p_action is null or length(p_action)>32 or jsonb_typeof(p_args) is distinct from 'object' or pg_column_size(p_args)>4600000 then
    raise exception 'Invalid event request' using errcode='22023';
  end if;
  if p_action in ('invitation','join','spectate') then
    entry_code=coalesce(upper(trim(p_args->>'code')),'');
    if entry_code!~'^[A-Z0-9]{6}$' then raise exception 'Enter the six-character event code' using errcode='22023'; end if;
    hint=ges_private.matchplay_entry_hint(entry_code);
    if hint is null and exists(select 1 from ges_matchplay_private.player_codes c
      join ges_private.live_events e on e.id=c.event_id join public.ges_groups g on g.id=e.group_id
      where c.code=entry_code and e.status<>'archived' and g.enabled and g.archived_at is null and g.setup_status='active')
    then hint=jsonb_build_array(jsonb_build_object('event_type','matchplay')); end if;
    if hint is not null then
      if p_action='invitation' then return hint; end if;
      raise exception 'Use the Match Play entry page.' using errcode='42501';
    end if;
    if p_action in ('invitation','join') then
      select e.join_code into mapped from ges_private.stroke_player_codes c join ges_private.live_events e on e.id=c.event_id where c.code=entry_code;
      if mapped is not null then p_args=jsonb_set(p_args,'{code}',to_jsonb(mapped));
      elsif exists(select 1 from ges_private.stroke_player_codes c join ges_private.live_events e on e.id=c.event_id where e.join_code=entry_code) then
        if p_action='invitation' then return '[]'::jsonb; end if;
        raise exception 'Use the Player code to join as a player.' using errcode='42501';
      end if;
    end if;
  end if;
  return ges_private.live_call(p_action,p_args);
end $$;
revoke all on function public.ges_organiser_role_codes(uuid),public.ges_role_code_lookup(text) from public;
grant execute on function public.ges_organiser_role_codes(uuid) to authenticated;
grant execute on function public.ges_role_code_lookup(text) to anon,authenticated;
