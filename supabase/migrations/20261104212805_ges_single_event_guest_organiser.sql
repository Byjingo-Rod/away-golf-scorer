-- Event-only delegation. No group membership or customer data is granted.
begin;
create table ges_private.guest_access (
 event_id uuid primary key references ges_private.live_events(id) on delete cascade,
 access_hash text, expires_at timestamptz, user_id uuid references auth.users(id) on delete cascade,
 granted_at timestamptz, revoked_at timestamptz
);
alter table ges_private.guest_access enable row level security;
revoke all on ges_private.guest_access from public,anon,authenticated;

create function ges_private.guest_active(eid uuid) returns boolean language sql stable security definer set search_path='' as $$
 select auth.uid() is not null and exists(select 1 from ges_private.guest_access a
 join ges_private.live_events e on e.id=a.event_id join public.ges_groups g on g.id=e.group_id
 where a.event_id=eid and a.user_id=auth.uid() and a.revoked_at is null
 and e.status not in ('complete','archived') and coalesce(e.event_data->'event'->>'status','') not in ('complete','completed','archived')
 and e.event_data->'event'->'finalResults'->>'cloudAcceptedAt' is null
 and g.enabled and g.setup_status='active' and g.archived_at is null);
$$;
revoke all on function ges_private.guest_active(uuid) from public,anon,authenticated;

create function ges_private.guest_call(action text,args jsonb) returns jsonb language plpgsql security definer set search_path='' as $$
declare e ges_private.live_events; a ges_private.guest_access; code text; eid uuid;
begin
 if auth.uid() is null then raise exception 'Guest Organiser sign-in required' using errcode='42501';end if;
 if action='claim' then
  if coalesce(args->>'code','')!~'^[A-Z0-9]{6}$' or coalesce(args->>'access','')!~'^[A-Z0-9]{10}$' then raise exception 'Enter both invitation codes' using errcode='22023';end if;
  select * into e from ges_private.live_events where join_code=args->>'code' for update;
 else select * into e from ges_private.live_events where id=(args->>'event_id')::uuid for update;end if;
 if not found then raise exception 'Event invitation unavailable' using errcode='42501';end if;
 eid=e.id;
 if action='active' then return to_jsonb(ges_private.guest_active(eid));end if;
 if action in ('create','revoke') then
  if not ges_private.live_owner(eid) then raise exception 'Only the event organiser can delegate or revoke access' using errcode='42501';end if;
  if action='revoke' then delete from ges_private.guest_access where event_id=eid;return 'true';end if;
  if e.status in ('complete','archived') or coalesce(e.event_data->'event'->>'status','') in ('complete','completed','archived') then raise exception 'Closed events cannot be delegated' using errcode='42501';end if;
  code=upper(substr(encode(extensions.gen_random_bytes(10),'hex'),1,10));
  insert into ges_private.guest_access(event_id,access_hash,expires_at) values(eid,extensions.crypt(code,extensions.gen_salt('bf')),now()+interval '14 days')
  on conflict(event_id) do update set access_hash=excluded.access_hash,expires_at=excluded.expires_at,user_id=null,granted_at=null,revoked_at=null;
  return to_jsonb(code);
 elsif action='claim' then
  if ges_private.guest_active(eid) then return to_jsonb(eid);end if;
  select * into a from ges_private.guest_access where event_id=eid for update;
  if a.access_hash is null or a.expires_at<=now() or a.revoked_at is not null
   or e.status in ('complete','archived') or coalesce(e.event_data->'event'->>'status','') in ('complete','completed','archived')
   or not exists(select 1 from public.ges_groups where id=e.group_id and enabled and setup_status='active' and archived_at is null)
   or extensions.crypt(args->>'access',a.access_hash) is distinct from a.access_hash then
   raise exception 'The event code or Guest Organiser code is incorrect or expired' using errcode='42501';end if;
  update ges_private.guest_access set user_id=auth.uid(),access_hash=null,expires_at=null,granted_at=now() where event_id=eid;
  return to_jsonb(eid);
 end if;
 raise exception 'Unknown guest request' using errcode='22023';
end;$$;
revoke all on function ges_private.guest_call(text,jsonb) from public,anon;
grant execute on function ges_private.guest_call(text,jsonb) to authenticated;
create function public.ges_guest(p_action text,p_args jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$select ges_private.guest_call(p_action,p_args);$$;
revoke all on function public.ges_guest(text,jsonb) from public,anon;
grant execute on function public.ges_guest(text,jsonb) to authenticated;

-- Preserve every existing publication, course, revision and score safeguard.
-- Delegates use only the event-scoped operations, never group/list/archive APIs.
do $$declare definition text;needle text='is_owner=ges_private.live_owner(eid);';begin
 select pg_get_functiondef('ges_private.live_call(text,jsonb)'::regprocedure) into definition;
 if position(needle in definition)=0 then raise exception 'Live access definition changed; review delegation patch';end if;
 definition=replace(definition,needle,$patch$is_owner=ges_private.live_owner(eid);
  if not coalesce(is_owner,false) and ges_private.guest_active(eid) then
   if p_action not in ('load','load_round','update','sync_players','release','save_score','correct_score','safe_retain','safe_list','safe_status','safe_resolve','confirm') then raise exception 'Guest Organiser access is limited to this event' using errcode='42501';end if;
   is_owner=true;
  end if;$patch$);
 execute definition;
end$$;
create function ges_private.close_guest_access() returns trigger language plpgsql security definer set search_path='' as $$begin
 if new.status in ('complete','archived') then update ges_private.guest_access set revoked_at=now(),access_hash=null where event_id=new.id;end if;return new;end;$$;
revoke all on function ges_private.close_guest_access() from public,anon,authenticated;
create trigger ges_close_guest_access after update of status on ges_private.live_events for each row execute function ges_private.close_guest_access();
commit;
