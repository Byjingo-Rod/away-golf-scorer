-- Select reserves in the order the organiser saved, excluding any already promoted.
create function ges_matchplay_private.available_replacement_reserves(p_reserves jsonb,p_state jsonb)
returns table(reserve jsonb,list_order bigint) language sql stable set search_path='' as $$
  select r,position
  from jsonb_array_elements(p_reserves) with ordinality as listed(r,position)
  where nullif(r->>'id','') is not null and nullif(btrim(r->>'name'),'') is not null
    and not exists(select 1 from jsonb_array_elements(p_state->'audit') a
      where a->>'action'='reserve promoted' and a->>'player'=r->>'id');
$$;

revoke all on function ges_matchplay_private.available_replacement_reserves(jsonb,jsonb)
  from public,anon,authenticated;

create or replace function public.ges_matchplay_replace_player(
  p_event uuid,p_actor uuid,p_outgoing text,p_reserve text
) returns jsonb language plpgsql security definer set search_path='' as $$
declare
  event_row ges_private.live_events;
  draft public.ges_events;
  draw ges_matchplay_private.draws;
  invitation ges_matchplay_private.invitations;
  division jsonb;
  substitute jsonb;
  seed_index integer;
  replacement_name text;
  replacement_email text;
  handicap bigint;
  next_state jsonb;
begin
  event_row=ges_matchplay_private.owner_event(p_event,p_actor);
  if p_outgoing is null and p_reserve is null then
    if event_row.status='archived' then return '[]'::jsonb; end if;
    return (
      select coalesce(jsonb_agg(jsonb_build_object(
        'gradeId',d.grade_id,'name',d.state#>>'{config,division}',
        'players',d.state->'players',
        'reserves',(select coalesce(jsonb_agg(jsonb_build_object('id',r->>'id','name',r->>'name') order by position),'[]'::jsonb)
          from ges_matchplay_private.available_replacement_reserves(v->'reserves',d.state) as listed(r,position))
      ) order by d.grade_id),'[]'::jsonb)
      from ges_matchplay_private.draws d
      join public.ges_events plan on plan.id=event_row.draft_id
      cross join lateral jsonb_array_elements(plan.planning_data#>'{event,matchplaySetup,divisions}') v
      where d.event_id=p_event and v->>'name'=d.state#>>'{config,division}'
        and ges_matchplay_private.replacement_open(d.state)
    );
  end if;
  if p_outgoing is null or p_reserve is null or p_outgoing=p_reserve then
    raise exception 'Choose a player and a different reserve.' using errcode='22023';
  end if;

  -- Same draft/event locking order as opening or closing the draw.
  select * into draft from public.ges_events where id=event_row.draft_id for update;
  select * into event_row from ges_private.live_events where id=p_event for update;
  if not found or event_row.status='archived' then
    raise exception 'This event has closed.' using errcode='PT409';
  end if;
  select * into invitation from ges_matchplay_private.invitations
    where event_id=p_event and player_id=p_outgoing for update;
  if not found then raise exception 'The player list changed. Reopen Replace Player.' using errcode='PT409'; end if;
  select * into draw from ges_matchplay_private.draws where event_id=p_event and grade_id=invitation.grade_id for update;
  if not found or not ges_matchplay_private.replacement_open(draw.state) then
    raise exception 'Scoring has opened for this draw. Player replacements are closed.' using errcode='PT409';
  end if;
  if exists(select 1 from ges_matchplay_private.invitations where event_id=p_event and mail_status='sending') then
    raise exception 'Finish the invitation send before replacing a player.' using errcode='PT409';
  end if;
  select (position-1)::integer into seed_index
    from jsonb_array_elements_text(draw.state->'seats') with ordinality as seats(id,position)
    where id=p_outgoing;
  if seed_index is null then raise exception 'The player list changed. Reopen Replace Player.' using errcode='PT409'; end if;

  select v into division
    from jsonb_array_elements(draft.planning_data#>'{event,matchplaySetup,divisions}') v
    where v->>'name'=draw.state#>>'{config,division}';
  select r into substitute
    from ges_matchplay_private.available_replacement_reserves(division->'reserves',draw.state) as listed(r,position)
    order by position limit 1;
  if substitute->>'id' is distinct from p_reserve then
    raise exception 'The first available reserve changed. Reopen Replace Player to review the replacement.' using errcode='PT409';
  end if;
  replacement_name=btrim(substitute->>'name');
  replacement_email=coalesce(btrim(substitute->>'email'),'');
  if nullif(replacement_name,'') is null or length(replacement_name)>100 then
    raise exception 'The reserve or seed changed. Reopen Replace Player.' using errcode='PT409';
  end if;
  if replacement_email<>'' and (length(replacement_email)>254
      or replacement_email !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+[.][^[:space:]@,;<>]+$') then
    raise exception 'The reserve has an invalid email address.' using errcode='22023';
  end if;
  if exists(select 1 from ges_matchplay_private.invitations where event_id=p_event and player_id<>p_outgoing
      and (player_id=p_reserve or lower(btrim(name))=lower(replacement_name)
        or replacement_email<>'' and lower(email)=lower(replacement_email))) then
    raise exception 'That reserve already has a place in this event.' using errcode='22023';
  end if;
  handicap=0;
  if draw.state#>>'{config,format}'='handicapped' then
    if jsonb_typeof(substitute->'playingHcp') is distinct from 'number'
        or substitute->>'playingHcp' !~ '^-?[0-9]+$' then
      raise exception 'The reserve is missing a valid playing handicap.' using errcode='22023';
    end if;
    if abs((substitute->>'playingHcp')::numeric)>9007199254740991 then
      raise exception 'The reserve is missing a valid playing handicap.' using errcode='22023';
    end if;
    handicap=(substitute->>'playingHcp')::bigint;
  end if;

  next_state=jsonb_set(draw.state,array['seats',seed_index::text],to_jsonb(p_reserve));
  next_state=jsonb_set(next_state,'{players}',(
    select jsonb_agg(case when value->>'id'=p_outgoing then jsonb_build_object(
      'id',p_reserve,'name',replacement_name,'seed',seed_index+1,'playingHcp',handicap,'status','accepted'
    ) else value end order by position)
    from jsonb_array_elements(next_state->'players') with ordinality players(value,position)
  ));
  if draw.state#>>'{config,format}'='handicapped' then
    next_state=jsonb_set(next_state,'{qualifyingHandicaps}',
      (coalesce(next_state->'qualifyingHandicaps','{}'::jsonb)-p_outgoing)||jsonb_build_object(p_reserve,handicap));
  end if;
  next_state=jsonb_set(next_state,'{audit}',coalesce(next_state->'audit','[]'::jsonb)||jsonb_build_array(
    jsonb_build_object('action','reserve promoted','withdrawn',p_outgoing,'player',p_reserve,'seed',seed_index+1,'at',now())
  ));
  update ges_matchplay_private.draws set state=next_state,revision=revision+1
    where event_id=p_event and grade_id=draw.grade_id;
  delete from ges_matchplay_private.invitations where event_id=p_event and player_id=p_outgoing;
  insert into ges_matchplay_private.invitations(event_id,player_id,grade_id,name,division,email)
    values(p_event,p_reserve,draw.grade_id,replacement_name,invitation.division,replacement_email);
  return jsonb_build_object('name',replacement_name,'seed',seed_index+1,'gradeId',draw.grade_id,'playerId',p_reserve);
end $$;
