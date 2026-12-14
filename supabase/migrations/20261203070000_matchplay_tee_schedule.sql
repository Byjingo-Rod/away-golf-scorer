create function public.ges_matchplay_reschedule_tees(
  p_event uuid, p_actor uuid, p_revisions jsonb, p_configs jsonb
) returns boolean language plpgsql security definer set search_path = '' as $$
declare e ges_private.live_events;
begin
  e = ges_matchplay_private.owner_event(p_event, p_actor);
  select * into e from ges_private.live_events where id = p_event for update;
  if not found or e.status = 'archived' then return false; end if;

  if (select jsonb_object_agg(d.grade_id, d.revision)
      from ges_matchplay_private.draws d where d.event_id = p_event)
        is distinct from p_revisions then
    return false;
  end if;

  update ges_matchplay_private.draws d
  set state = jsonb_set(d.state, '{config}', p_configs -> d.grade_id),
      revision = d.revision + 1
  where d.event_id = p_event and p_configs ? d.grade_id;
  return true;
end;
$$;

revoke all on function public.ges_matchplay_reschedule_tees(uuid, uuid, jsonb, jsonb) from public, anon, authenticated;
grant execute on function public.ges_matchplay_reschedule_tees(uuid, uuid, jsonb, jsonb) to service_role;


create or replace function public.ges_matchplay_control(p_event uuid,p_actor uuid,p_token uuid,p_grade text,
  p_revisions jsonb,p_action text,p_now bigint) returns boolean
language plpgsql security definer set search_path='' as $$
declare e ges_private.live_events; d ges_matchplay_private.draws; shared boolean;
begin
  e=ges_matchplay_private.owner_event(p_event,p_actor);
  -- The draft precedes the live event in closing and publication lock order.
  perform 1 from public.ges_events where id=e.draft_id for update;
  select * into e from ges_private.live_events where id=p_event for update;
  if e.status='archived' then return p_action='close'; end if;
  if exists(select 1 from ges_matchplay_private.draws where event_id=p_event
      and revision is distinct from (p_revisions->>grade_id)::bigint) then return false; end if;
  if p_action='close' then
    update ges_private.live_events set status='archived',updated_at=now(),revision=revision+1 where id=p_event;
    update public.ges_events set status='archived',updated_at=now(),revision=revision+1 where id=e.draft_id;
  elsif p_action='open_scoring' then
    select state#>>'{config,scoringScope}'='event' into shared from ges_matchplay_private.draws where event_id=p_event limit 1;
    for d in select * from ges_matchplay_private.draws where event_id=p_event and (shared or grade_id=p_grade) loop
      if d.state #> '{config,teeSchedule}' is not null then
        update ges_matchplay_private.draws
        set state=jsonb_set(d.state,'{config,openingStartedAt}',to_jsonb(least((d.state #>> '{config,openingStartedAt}')::bigint,p_now))),revision=revision+1
        where event_id=p_event and grade_id=d.grade_id;
        continue;
      end if;
      update ges_matchplay_private.draws set state=jsonb_set(d.state,'{config,scoringOpensAt}',(
        select jsonb_agg(case when value='null'::jsonb then value else to_jsonb(least(value::bigint,p_now)) end order by at)
        from jsonb_array_elements(d.state#>'{config,scoringOpensAt}') with ordinality as schedule(value,at)
      )),revision=revision+1 where event_id=p_event and grade_id=d.grade_id;
    end loop;
    if not found then return false; end if;
  else
    raise exception 'Unsupported Match Play update.' using errcode='22023';
  end if;
  return true;
end $$;
