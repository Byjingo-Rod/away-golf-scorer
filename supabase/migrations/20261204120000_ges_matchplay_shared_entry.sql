create table ges_matchplay_private.player_codes (
  event_id uuid primary key references ges_private.live_events(id) on delete cascade,
  code text unique not null default ('M'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,5)))
);
alter table ges_matchplay_private.player_codes enable row level security;
revoke all on ges_matchplay_private.player_codes from public, anon, authenticated;

create function ges_matchplay_private.allocate_player_code() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  for attempt in 1..10 loop
    insert into ges_matchplay_private.player_codes(event_id) values(new.event_id) on conflict do nothing;
    if exists(select 1 from ges_matchplay_private.player_codes where event_id=new.event_id) then return new; end if;
  end loop;
  raise exception 'Could not allocate a player code';
end $$;
create trigger allocate_player_code after insert on ges_matchplay_private.invitations
for each row execute function ges_matchplay_private.allocate_player_code();

create function public.ges_matchplay_player_code(p_event uuid,p_actor uuid) returns text
language plpgsql security definer set search_path='' as $$
begin
  perform ges_matchplay_private.owner_event(p_event,p_actor);
  return (select code from ges_matchplay_private.player_codes where event_id=p_event);
end $$;

create function public.ges_matchplay_shared_entry(p_code text,p_player text,p_token uuid,p_claim boolean) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e ges_private.live_events; invite ges_matchplay_private.invitations; result jsonb; connection uuid;
begin
  select live.* into e from ges_matchplay_private.player_codes codes
    join ges_private.live_events live on live.id=codes.event_id
    join public.ges_groups g on g.id=live.group_id
    where codes.code=p_code and live.status<>'archived' and g.enabled and g.archived_at is null and g.setup_status='active'
    for share of live;
  if not found then return null; end if;
  result=jsonb_build_object('eventId',e.id,'name',e.name,'role','player');
  if not p_claim then
    return result||jsonb_build_object(
      'format',(select state#>>'{config,format}' from ges_matchplay_private.draws where event_id=e.id limit 1),
      'players',(select jsonb_agg(jsonb_build_object('id',player_id,'name',name,'gradeId',grade_id,'division',division)
         order by grade_id,name,player_id) from ges_matchplay_private.invitations where event_id=e.id));
  end if;
  select * into invite from ges_matchplay_private.invitations where event_id=e.id and player_id=p_player for update;
  if not found then return null; end if;
  if invite.token is not null and invite.token is distinct from p_token then
    raise exception 'This player is already joined. Ask the organiser to release their phone.' using errcode='PT409';
  end if;
  connection=coalesce(invite.token,gen_random_uuid());
  update ges_matchplay_private.invitations set token=connection where event_id=e.id and player_id=p_player;
  return result||jsonb_build_object('player',invite.name,'division',invite.division,'token',connection);
end $$;

create function public.ges_matchplay_release_shared(p_event uuid,p_actor uuid,p_player text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform ges_matchplay_private.owner_event(p_event,p_actor);
  perform 1 from ges_private.live_events where id=p_event and status<>'archived' for update;
  if not found then return false; end if;
  if not exists(select 1 from ges_matchplay_private.player_codes where event_id=p_event) then
    return public.ges_matchplay_release(p_event,p_actor,p_player);
  end if;
  update ges_matchplay_private.invitations set token=null where event_id=p_event and player_id=p_player;
  return found;
end $$;

revoke all on function public.ges_matchplay_player_code(uuid,uuid),public.ges_matchplay_shared_entry(text,text,uuid,boolean),
  public.ges_matchplay_release_shared(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.ges_matchplay_player_code(uuid,uuid),public.ges_matchplay_shared_entry(text,text,uuid,boolean),
  public.ges_matchplay_release_shared(uuid,uuid,text) to service_role;
