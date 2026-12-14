begin;
create table if not exists ges_private.spectator_presence (
 event_id uuid not null references ges_private.live_events(id) on delete cascade,
 token uuid not null, last_seen timestamptz not null,
 primary key(event_id,token)
);
alter table ges_private.spectator_presence enable row level security;
revoke all on ges_private.spectator_presence from public,anon,authenticated;
drop policy if exists spectator_presence_no_direct_access on ges_private.spectator_presence;
create policy spectator_presence_no_direct_access on ges_private.spectator_presence for all to anon,authenticated using(false) with check(false);
create or replace function public.ges_spectator_presence(p_event_id uuid,p_token uuid,p_active boolean default true)
returns void language plpgsql security definer set search_path='' as $$
begin
 if not exists(select 1 from ges_private.live_spectators where event_id=p_event_id and token=p_token) then
  raise exception 'Spectator connection required' using errcode='42501';
 end if;
 if p_active then
  insert into ges_private.spectator_presence(event_id,token,last_seen) values(p_event_id,p_token,now())
  on conflict(event_id,token) do update set last_seen=excluded.last_seen;
 else
  delete from ges_private.spectator_presence where event_id=p_event_id and token=p_token;
 end if;
end $$;
revoke all on function public.ges_spectator_presence(uuid,uuid,boolean) from public;
grant execute on function public.ges_spectator_presence(uuid,uuid,boolean) to anon,authenticated;
do $$
declare body text;
begin
 body=pg_get_functiondef('ges_private.live_bundle(uuid)'::regprocedure);
 if position('from ges_private.live_spectators where event_id=e.id' in body)>0 then
  body=replace(body,'from ges_private.live_spectators where event_id=e.id','from ges_private.spectator_presence where event_id=e.id and last_seen >= now() - interval ''30 seconds''');
  execute body;
 elsif position('from ges_private.spectator_presence' in body)=0 then
  raise exception 'Unexpected live_bundle definition';
 end if;
end $$;
commit;
