create table ges_matchplay_private.invitation_contacts (
  event_id uuid primary key references ges_private.live_events(id) on delete cascade,
  organiser jsonb not null default '{}' check(jsonb_typeof(organiser)='object' and octet_length(organiser::text)<1800),
  sender text check(sender in ('club','organiser'))
);
alter table ges_matchplay_private.invitation_contacts enable row level security;
revoke all on ges_matchplay_private.invitation_contacts from public,anon,authenticated;

create function public.ges_invitation_contact(p_event uuid,p_actor uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare contact ges_matchplay_private.invitation_contacts;
begin
  perform ges_matchplay_private.identify(p_actor);
  perform 1 from ges_private.live_events e
    where e.id=p_event and p_actor is not null and ges_private.live_owner(e.id)
      and e.status in ('setup','locked','playing','complete')
      and (exists(select 1 from ges_private.stroke_player_codes c where c.event_id=e.id)
        or exists(select 1 from ges_matchplay_private.draws d where d.event_id=e.id))
      for update;
  if not found then return null; end if;
  if p_data is not null and p_data<>'null'::jsonb then
    if exists(select 1 from ges_matchplay_private.invitation_batches where event_id=p_event)
    or exists(select 1 from ges_matchplay_private.invitations where event_id=p_event and mail_status='sending') then return jsonb_build_object('pending',true); end if;
    insert into ges_matchplay_private.invitation_contacts as current_contact(event_id,organiser,sender)
      values(p_event,coalesce(p_data->'organiser','{}'::jsonb),p_data->>'sender')
      on conflict(event_id) do update
      set organiser=coalesce(p_data->'organiser',current_contact.organiser),
          sender=coalesce(p_data->>'sender',current_contact.sender);
  end if;
  select * into contact from ges_matchplay_private.invitation_contacts where event_id=p_event;
  return jsonb_build_object('organiser',contact.organiser,'sender',contact.sender);
end $$;
revoke all on function public.ges_invitation_contact(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ges_invitation_contact(uuid,uuid,jsonb) to service_role;

alter table ges_matchplay_private.invitation_contacts
  add column matchplay_batch uuid,
  add column matchplay_envelope jsonb;

create function public.ges_matchplay_invitation_contact(p_event uuid,p_actor uuid,p_data jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare e ges_private.live_events; contact jsonb; club jsonb; envelope jsonb; pending boolean;
begin
  e=ges_matchplay_private.owner_event(p_event,p_actor);
  contact=public.ges_invitation_contact(p_event,p_actor,p_data);
  if contact is null or contact->>'pending'='true' then return contact; end if;
  select c.details||jsonb_build_object('name',c.name) into club
    from public.ges_events d join public.ges_courses c on c.id=d.planning_data#>>'{event,course1}'
    where d.id=e.draft_id;
  select exists(select 1 from ges_matchplay_private.invitations i
    where i.event_id=p_event and i.mail_status='sending') into pending;
  select c.matchplay_envelope into envelope from ges_matchplay_private.invitation_contacts c
    where c.event_id=p_event and exists(select 1 from ges_matchplay_private.invitations i
      where i.event_id=p_event and i.mail_status='sending' and i.batch=c.matchplay_batch);
  return contact||jsonb_build_object('club',club,'pending',pending,'envelope',envelope);
end $$;

create function public.ges_matchplay_contact_claim(p_event uuid,p_actor uuid,p_envelope jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare receipt jsonb; batch_id uuid; envelope jsonb;
begin
  receipt=public.ges_matchplay_email_claim(p_event,p_actor);
  if receipt is null then return null; end if;
  batch_id=(receipt->>'batch')::uuid;
  insert into ges_matchplay_private.invitation_contacts as existing(event_id,matchplay_batch,matchplay_envelope)
    values(p_event,batch_id,p_envelope)
    on conflict(event_id) do update set matchplay_batch=excluded.matchplay_batch,
      matchplay_envelope=case when existing.matchplay_batch=excluded.matchplay_batch then existing.matchplay_envelope else excluded.matchplay_envelope end
    returning matchplay_envelope into envelope;
  return receipt||jsonb_build_object('envelope',envelope);
end $$;
revoke all on function public.ges_matchplay_invitation_contact(uuid,uuid,jsonb),
  public.ges_matchplay_contact_claim(uuid,uuid,jsonb) from public,anon,authenticated;
grant execute on function public.ges_matchplay_invitation_contact(uuid,uuid,jsonb),
  public.ges_matchplay_contact_claim(uuid,uuid,jsonb) to service_role;
