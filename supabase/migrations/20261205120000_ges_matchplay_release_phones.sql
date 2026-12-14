create function public.ges_matchplay_release_phones(p_event uuid,p_actor uuid,p_players text[]) returns integer
language plpgsql security definer set search_path='' as $$
declare released integer;
begin
  perform ges_matchplay_private.owner_event(p_event,p_actor);
  perform 1 from ges_private.live_events where id=p_event and status<>'archived' for update;
  if not found then
    raise exception 'This Match Play event has closed.' using errcode='22023';
  end if;
  if not exists(select 1 from ges_matchplay_private.player_codes where event_id=p_event) then
    raise exception 'Release phones together only for events with a shared Player code.' using errcode='22023';
  end if;
  if coalesce(cardinality(p_players),0) not between 1 and 96 or
     (select count(*) from ges_matchplay_private.invitations where event_id=p_event and player_id=any(p_players))<>cardinality(p_players) then
    raise exception 'Select players from this event and try again.' using errcode='22023';
  end if;
  update ges_matchplay_private.invitations
    set token=null
    where event_id=p_event and player_id=any(p_players) and token is not null;
  get diagnostics released=row_count;
  return released;
end;
$$;

revoke all on function public.ges_matchplay_release_phones(uuid,uuid,text[]) from public,anon,authenticated;
grant execute on function public.ges_matchplay_release_phones(uuid,uuid,text[]) to service_role;
