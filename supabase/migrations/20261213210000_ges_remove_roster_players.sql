begin;

create function public.ges_remove_roster_players(p_group_id uuid, p_players jsonb)
returns integer language plpgsql security definer set search_path='' as $$
declare
 expected integer;
 matched integer;
 removed integer;
begin
 if auth.uid() is null or not coalesce(public.ges_can_access(p_group_id),false) then
  raise exception 'Approved organiser access required' using errcode='42501';
 end if;
 perform 1 from public.ges_groups where id=p_group_id and enabled and setup_status='active' for update;
 if not found then
  raise exception 'An active group is required';
 end if;
 if jsonb_typeof(p_players) is distinct from 'array' then
  raise exception 'Select players to remove';
 end if;
 expected := jsonb_array_length(p_players);
 if expected not between 1 and 10000 then
  raise exception 'Select between 1 and 10,000 players';
 end if;
 select count(*) into matched from (
  select p.id
  from public.ges_players p
  join jsonb_to_recordset(p_players) as selection(id uuid, revision bigint)
   on p.id=selection.id and p.revision=selection.revision
  where p.group_id=p_group_id
  order by p.id for update of p
 ) locked_players;
 if matched<>expected or (select count(distinct id) from jsonb_to_recordset(p_players) as selection(id uuid))<>expected then
  raise exception 'The player selection changed. Refresh the roster before continuing.' using errcode='PT409';
 end if;

 if exists (
  select 1
  from jsonb_to_recordset(p_players) as selection(id uuid)
  join public.ges_events e on e.group_id=p_group_id
  where e.status<>'archived'
   and (strpos(coalesce(e.planning_data::text,''),selection.id::text)>0
     or strpos(coalesce(e.results_data::text,''),selection.id::text)>0)
 ) or exists (
  select 1
  from jsonb_to_recordset(p_players) as selection(id uuid)
  join ges_private.live_events e on e.group_id=p_group_id and e.status<>'archived'
  where strpos(coalesce(e.event_data::text,''),selection.id::text)>0
     or exists(select 1 from ges_private.live_players p where p.event_id=e.id and p.player_id=selection.id::text)
 ) then
  raise exception 'At least one selected player is in an open event. Finish it or remove the player from that event first.';
 end if;

 delete from public.ges_players
 where group_id=p_group_id and id in (select id from jsonb_to_recordset(p_players) as selection(id uuid));
 get diagnostics removed = row_count;
 return removed;
end;
$$;

revoke all on function public.ges_remove_roster_players(uuid,jsonb) from public,anon;
grant execute on function public.ges_remove_roster_players(uuid,jsonb) to authenticated;

commit;
