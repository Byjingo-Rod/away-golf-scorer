CREATE OR REPLACE FUNCTION public.can_write_away_round(p_event_id uuid, p_player_id text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
  select public.is_away_event_organiser(p_event_id) or exists (
    select 1 from public.away_event_players ep
    where ep.event_id = p_event_id
      and ep.player_id = p_player_id
      and ep.member_user_id = auth.uid()
  );
$function$
;
