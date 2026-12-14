-- Permit organisers to correct invitation addresses before provider acceptance.
create or replace function public.ges_matchplay_player_email(p_event uuid,p_actor uuid,p_player text,p_email text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform ges_matchplay_private.owner_event(p_event,p_actor);
  perform 1 from ges_private.live_events where id=p_event and status<>'archived' for update;
  if not found then return false; end if;
  p_email=btrim(p_email);
  if p_email is null or length(p_email)>254 or p_email !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][^[:space:]@,;<>]+$' then
    raise exception 'Enter a valid email address' using errcode='22023';
  end if;
  if exists(select 1 from ges_matchplay_private.invitations where event_id=p_event and player_id<>p_player and lower(email)=lower(p_email)) then
    raise exception 'This email address belongs to another qualifier' using errcode='22023';
  end if;
  update ges_matchplay_private.invitations set email=p_email
    where event_id=p_event and player_id=p_player and mail_status in ('ready','failed');
  return found;
end $$;
