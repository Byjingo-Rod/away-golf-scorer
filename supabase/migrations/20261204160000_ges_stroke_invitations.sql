create table ges_matchplay_private.invitation_recipients (
  event_id uuid not null references ges_private.live_events(id) on delete cascade,
  player_id text not null,
  email text not null,
  invited_at timestamptz,
  primary key (event_id,player_id)
);
create unique index ges_stroke_invitation_email_per_event
  on ges_matchplay_private.invitation_recipients(event_id,lower(email)) where email<>'';
create table ges_matchplay_private.invitation_batches (
  event_id uuid primary key references ges_private.live_events(id) on delete cascade,
  batch uuid not null default gen_random_uuid(),
  created_at timestamptz not null default now(),
  messages jsonb not null
);
alter table ges_matchplay_private.invitation_recipients enable row level security;
alter table ges_matchplay_private.invitation_batches enable row level security;
revoke all on ges_matchplay_private.invitation_recipients,ges_matchplay_private.invitation_batches from public,anon,authenticated;

create function public.ges_stroke_invitation_admin(p_event uuid,p_actor uuid,p_action text,p_data jsonb default null) returns jsonb
language plpgsql security definer set search_path='' as $$
declare job ges_matchplay_private.invitation_batches; pending jsonb;
begin
  perform ges_matchplay_private.identify(p_actor);
  perform 1 from ges_private.live_events e
    join ges_private.stroke_player_codes c on c.event_id=e.id
    where e.id=p_event and p_actor is not null and ges_private.live_owner(e.id)
      and e.status in ('setup','locked','playing','complete') for update of e;
  if not found then return null; end if;
  select * into job from ges_matchplay_private.invitation_batches where event_id=p_event;
  if p_action='addresses' then
    if job.batch is not null then return jsonb_build_object('pending',true); end if;
    -- Replace the changed, unsent recipients together so two addresses can be swapped.
    delete from ges_matchplay_private.invitation_recipients r
      where r.event_id=p_event and r.invited_at is null and p_data?r.player_id;
    insert into ges_matchplay_private.invitation_recipients(event_id,player_id,email)
      select p_event,p.player_id,p_data->>p.player_id from ges_private.live_players p
      where p.event_id=p_event and p_data?p.player_id
      on conflict(event_id,player_id) do nothing;
    return jsonb_build_object('saved',true);
  elsif p_action='preview' then
    return jsonb_build_object('pending',job.batch is not null,'recipients',
      coalesce((select jsonb_object_agg(player_id,jsonb_build_object('email',email,'sent',invited_at is not null))
        from ges_matchplay_private.invitation_recipients where event_id=p_event),'{}'::jsonb));
  elsif p_action='claim' then
    if job.batch is null then
      insert into ges_matchplay_private.invitation_recipients(event_id,player_id,email)
        select p_event,p.player_id,lower(trim(g.details->>'email'))
        from ges_private.live_players p join ges_private.live_events e on e.id=p.event_id
        join public.ges_players g on g.group_id=e.group_id and g.id::text=p.player_id
        where p.event_id=p_event and exists(select 1 from jsonb_array_elements(p_data) m
          where m->>'playerId'=p.player_id and m->>'to'=lower(trim(g.details->>'email')))
        order by p.player_id on conflict do nothing;
      select jsonb_agg(m order by m->>'playerId') into pending
      from (
        select msg.m from jsonb_array_elements(p_data) msg(m)
        join ges_matchplay_private.invitation_recipients r
          on r.event_id=p_event and r.player_id=msg.m->>'playerId'
          and r.email=msg.m->>'to' and r.invited_at is null
        order by r.player_id limit 100
      ) rows(m);
      if pending is null then return '{}'::jsonb; end if;
      insert into ges_matchplay_private.invitation_batches(event_id,messages) values(p_event,pending) returning * into job;
    end if;
    if job.created_at<now()-interval '23 hours' then return jsonb_build_object('expired',true); end if;
    return jsonb_build_object('batch',job.batch,'messages',job.messages);
  elsif p_action in ('sent','rejected') then
    if job.batch::text is distinct from (p_data #>> '{}') then return '{}'::jsonb; end if;
    if p_action='sent' then
      update ges_matchplay_private.invitation_recipients r set invited_at=now()
      from jsonb_array_elements(job.messages) m where r.event_id=p_event and r.player_id=m->>'playerId';
    end if;
    delete from ges_matchplay_private.invitation_batches where event_id=p_event;
    return jsonb_build_object('saved',true);
  end if;
  return null;
exception when unique_violation then
  return jsonb_build_object('duplicate',true);
end $$;

create table ges_matchplay_private.invitation_senders (
  event_id uuid primary key references ges_private.live_events(id) on delete cascade,
  address text not null check(length(address) between 1 and 254)
);
alter table ges_matchplay_private.invitation_senders enable row level security;
revoke all on ges_matchplay_private.invitation_senders from public,anon,authenticated;

create function public.ges_stroke_invitation_sender(p_event uuid,p_actor uuid,p_address text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare pending jsonb;
begin
  perform ges_matchplay_private.identify(p_actor);
  perform 1 from ges_private.live_events e
    join ges_private.stroke_player_codes c on c.event_id=e.id
    where e.id=p_event and p_actor is not null and ges_private.live_owner(e.id)
      and e.status in ('setup','locked','playing','complete') for update of e;
  if not found then return null; end if;
  select messages into pending from ges_matchplay_private.invitation_batches where event_id=p_event;
  if p_address is not null then
    if pending is not null then return jsonb_build_object('pending',true); end if;
    if p_address='' then
      delete from ges_matchplay_private.invitation_senders where event_id=p_event;
    else
      insert into ges_matchplay_private.invitation_senders(event_id,address) values(p_event,p_address)
        on conflict(event_id) do update set address=excluded.address;
    end if;
    return jsonb_build_object('saved',true);
  end if;
  return jsonb_build_object(
    'override',(select address from ges_matchplay_private.invitation_senders where event_id=p_event),
    'pendingMessages',pending);
end $$;
revoke all on function public.ges_stroke_invitation_sender(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.ges_stroke_invitation_sender(uuid,uuid,text) to service_role;
create function public.ges_stroke_invitation_event(p_event uuid,p_actor uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;
begin
  perform ges_matchplay_private.identify(p_actor);
  select jsonb_build_object('name',e.name,'payload',e.event_data,'playerCode',c.code,'spectatorCode',e.join_code,
    'players',coalesce((select jsonb_agg(jsonb_build_object('id',p.player_id,'name',p.display_name,
      'firstName',r.details->>'firstName','email',lower(trim(r.details->>'email'))) order by p.display_name,p.player_id)
      from ges_private.live_players p left join public.ges_players r on r.id::text=p.player_id and r.group_id=e.group_id
      where p.event_id=e.id),'[]'::jsonb))
    into result from ges_private.live_events e join ges_private.stroke_player_codes c on c.event_id=e.id
    where e.id=p_event and p_actor is not null and ges_private.live_owner(e.id)
      and e.status in ('setup','locked','playing','complete');
  return result;
end $$;
revoke all on function public.ges_stroke_invitation_event(uuid,uuid),public.ges_stroke_invitation_admin(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.ges_stroke_invitation_event(uuid,uuid),public.ges_stroke_invitation_admin(uuid,uuid,text,jsonb) to service_role;
