-- The live payload omits private organiser contact details by design.
-- Keep that field when the live scoring service replaces the planning event.
create function ges_private.preserve_planning_organiser_contact() returns trigger
language plpgsql set search_path='' as $$
begin
  new.planning_data:=jsonb_set(new.planning_data,'{event,organiserInformation}',
    old.planning_data#>'{event,organiserInformation}');
  return new;
end $$;

create trigger preserve_planning_organiser_contact
before update of planning_data on public.ges_events for each row
when (new.status<>'archived'
  and jsonb_typeof(old.planning_data#>'{event,organiserInformation}')='object'
  and jsonb_typeof(new.planning_data->'event')='object'
  and new.planning_data#>'{event,organiserInformation}' is null)
execute function ges_private.preserve_planning_organiser_contact();

-- Only the authenticated invitation service can read the private draft contact.
create or replace function public.ges_stroke_invitation_event(p_event uuid,p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  perform ges_matchplay_private.identify(p_actor);
  select jsonb_build_object('name',e.name,'payload',e.event_data,'playerCode',c.code,'spectatorCode',e.join_code,
    'organiserInformation',d.planning_data#>'{event,organiserInformation}',
    'players',coalesce((select jsonb_agg(jsonb_build_object('id',p.player_id,'name',p.display_name,
      'firstName',r.details->>'firstName','email',lower(trim(r.details->>'email'))) order by p.display_name,p.player_id)
      from ges_private.live_players p left join public.ges_players r on r.id::text=p.player_id and r.group_id=e.group_id
      where p.event_id=e.id),'[]'::jsonb))
    into result from ges_private.live_events e join ges_private.stroke_player_codes c on c.event_id=e.id
    left join public.ges_events d on d.id=e.draft_id
    where e.id=p_event and p_actor is not null and ges_private.live_owner(e.id)
      and e.status in ('setup','locked','playing','complete');
  return result;
end $$;
