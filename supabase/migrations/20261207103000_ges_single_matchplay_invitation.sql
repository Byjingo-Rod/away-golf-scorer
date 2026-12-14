-- Claim one selected recipient or the existing bulk invitation batch.

create function ges_matchplay_private.claim_invitation_emails(p_event uuid,p_actor uuid,p_player text,p_email text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e ges_private.live_events; batch_id uuid; started timestamptz; format text; messages jsonb; pending_player text;
begin
  e=ges_matchplay_private.owner_event(p_event,p_actor);
  perform 1 from ges_private.live_events where id=p_event and status<>'archived' for update;
  if not found then raise exception 'This Match Play event has closed.' using errcode='42501'; end if;
  select batch,batch_started_at into batch_id,started from ges_matchplay_private.invitations
    where event_id=p_event and mail_status='sending' limit 1;
  if found and started<now()-interval '23 hours' then
    raise exception 'An earlier send needs verification in the club email account before retrying.' using errcode='PT409';
  end if;
  if batch_id is not null then
    select matchplay_envelope->>'selectedPlayerId' into pending_player
      from ges_matchplay_private.invitation_contacts where event_id=p_event and matchplay_batch=batch_id;
    if pending_player is distinct from p_player then
      raise exception 'An invitation send is already in progress. Retry it from the original send button.' using errcode='PT409';
    end if;
  end if;
  if p_player is not null and not exists (
    select 1 from ges_matchplay_private.invitations
      where event_id=p_event and player_id=p_player and email=p_email
        and email<>'' and lower(email) not like '%.invalid'
  ) then
    raise exception 'The recipient address changed or cannot receive email. Refresh the preview.' using errcode='22023';
  end if;
  if batch_id is null then
    batch_id=gen_random_uuid();
    update ges_matchplay_private.invitations set batch=batch_id,batch_started_at=now(),mail_status='sending'
      where event_id=p_event and email<>''
        and ((p_player is null and mail_status in ('ready','failed'))
          or (player_id=p_player and (mail_status in ('ready','failed')
            or (mail_status='sent' and coalesce(batch_started_at, '-infinity')<now()-interval '30 seconds'))));
  end if;
  select state#>>'{config,format}' into format from ges_matchplay_private.draws where event_id=p_event limit 1;
  select jsonb_agg(jsonb_build_object('to',email,'name',name,'code',code,'division',division) order by player_id)
    into messages from ges_matchplay_private.invitations where event_id=p_event and batch=batch_id and mail_status='sending';
  if messages is null then return null; end if;
  return jsonb_build_object('batch',batch_id,'title',e.name,'format',format,'messages',messages);
end $$;

revoke all on function ges_matchplay_private.claim_invitation_emails(uuid,uuid,text,text) from public,anon,authenticated;

create or replace function public.ges_matchplay_email_claim(p_event uuid,p_actor uuid) returns jsonb
language sql security definer set search_path='' as $$
  select ges_matchplay_private.claim_invitation_emails(p_event,p_actor,null,null);
$$;

create or replace function public.ges_matchplay_contact_claim(p_event uuid,p_actor uuid,p_envelope jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare receipt jsonb; batch_id uuid; envelope jsonb;
begin
  receipt=ges_matchplay_private.claim_invitation_emails(p_event,p_actor,
    p_envelope->>'selectedPlayerId',p_envelope->>'selectedEmail');
  if receipt is null then return null; end if;
  batch_id=(receipt->>'batch')::uuid;
  insert into ges_matchplay_private.invitation_contacts as existing(event_id,matchplay_batch,matchplay_envelope)
    values(p_event,batch_id,p_envelope)
    on conflict(event_id) do update set matchplay_batch=excluded.matchplay_batch,
      matchplay_envelope=case when existing.matchplay_batch=excluded.matchplay_batch then existing.matchplay_envelope else excluded.matchplay_envelope end
    returning matchplay_envelope into envelope;
  return receipt||jsonb_build_object('envelope',envelope);
end $$;

create or replace function public.ges_matchplay_email_result(p_event uuid,p_actor uuid,p_batch uuid,p_ids jsonb,p_rejected boolean) returns void
language plpgsql security definer set search_path='' as $$
declare expected integer;
begin
  perform ges_matchplay_private.owner_event(p_event,p_actor);
  perform 1 from ges_private.live_events where id=p_event for update;
  select count(*) into expected from ges_matchplay_private.invitations where event_id=p_event and batch=p_batch and mail_status='sending';
  if expected=0 then return; end if;
  if p_rejected then
    update ges_matchplay_private.invitations set mail_status=case when provider_id is null then 'failed' else 'sent' end where event_id=p_event and batch=p_batch and mail_status='sending';
  else
    if jsonb_array_length(p_ids) is distinct from expected then
      raise exception 'Incomplete email submission receipt.' using errcode='22023';
    end if;
    with recipients as (
      select player_id,row_number() over(order by player_id) as position from ges_matchplay_private.invitations
        where event_id=p_event and batch=p_batch and mail_status='sending'
    )
    update ges_matchplay_private.invitations i set mail_status='sent',provider_id=receipt.value
      from recipients r join jsonb_array_elements_text(p_ids) with ordinality as receipt(value,position) using(position)
      where i.event_id=p_event and i.player_id=r.player_id;
  end if;
end $$;
