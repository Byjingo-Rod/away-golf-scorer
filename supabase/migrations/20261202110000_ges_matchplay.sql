create schema ges_matchplay_private;
revoke all on schema ges_matchplay_private from public, anon, authenticated;

create table ges_matchplay_private.draws (
  event_id uuid references ges_private.live_events(id) on delete cascade,
  grade_id text,
  state jsonb not null,
  revision bigint not null default 1,
  receipts jsonb not null default '[]',
  primary key(event_id,grade_id)
);
alter table ges_matchplay_private.draws enable row level security;
revoke all on table ges_matchplay_private.draws from public, anon, authenticated;

create function ges_matchplay_private.personal_code() returns text language sql volatile set search_path='' as $$
  select upper(substr(replace(gen_random_uuid()::text,'-',''),1,12));
$$;

create table ges_matchplay_private.invitations (
  event_id uuid not null,
  player_id text not null,
  grade_id text not null,
  name text not null,
  division text not null,
  email text not null,
  code text not null unique default ges_matchplay_private.personal_code(),
  token uuid unique,
  mail_status text not null default 'ready' check(mail_status in ('ready','sending','sent','failed')),
  batch uuid,
  batch_started_at timestamptz,
  provider_id text,
  primary key(event_id,player_id),
  foreign key(event_id,grade_id) references ges_matchplay_private.draws(event_id,grade_id) on delete cascade
);
alter table ges_matchplay_private.invitations enable row level security;
revoke all on table ges_matchplay_private.invitations from public,anon,authenticated;

-- Only the scoring edge function can attest to the verified organiser identity.
create function ges_matchplay_private.identify(actor uuid) returns void
language plpgsql set search_path='' as $$
begin
  perform set_config('request.jwt.claim.sub',coalesce(actor::text,''),true);
  perform set_config('request.jwt.claims',jsonb_build_object('sub',actor,'role','authenticated')::text,true);
end $$;

create function public.ges_matchplay_source(p_draft uuid,p_actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare draft public.ges_events; plan jsonb; publication jsonb;
begin
  perform ges_matchplay_private.identify(p_actor);
  select * into draft from public.ges_events where id=p_draft;
  if not found or not exists (
    select 1 from public.ges_groups where id=draft.group_id and enabled and archived_at is null
      and setup_status='active' and public.ges_can_access(id)
  ) then raise exception 'Approved organiser access required' using errcode='42501'; end if;
  select jsonb_build_object('eventId',e.id,'code',e.join_code,'archived',e.status='archived')
    into publication from ges_private.live_events e
    where e.draft_id=p_draft and exists(select 1 from ges_matchplay_private.draws where event_id=e.id);
  plan=draft.planning_data->'event';
  if publication is not null or draft.status='archived' or plan->>'eventType' is distinct from 'matchplay' then
    return jsonb_build_object('publication',publication,'revision',draft.revision);
  end if;
  return jsonb_build_object(
    'revision',draft.revision,
    'plan',plan,
    'course',golf_master_private.event_cards(plan,draft.planning_data->'courseSnapshots')->0,
    'players', (select coalesce(jsonb_agg(jsonb_build_object('id',id,'name',name)),'[]')
      from public.ges_players where group_id=draft.group_id and active
        and id::text in (select jsonb_array_elements_text(plan->'confirmed')))
  );
end $$;

-- Preserve stroke-event field limits while allowing a full Championship draw.
alter table public.ges_events drop constraint ges_events_field_size_check;
alter table public.ges_events add constraint ges_events_field_size_check check (
  field_size between 1 and case when planning_data#>>'{event,eventType}'='matchplay' then 96 else 60 end
);

create function public.ges_create_matchplay_event(p_group_id uuid,p_name text,p_date date,p_field_size integer,p_course text) returns uuid
language plpgsql security definer set search_path='' as $$
declare draft uuid;
begin
  if not public.ges_can_access(p_group_id) or not exists(select 1 from public.ges_groups where id=p_group_id
    and enabled and archived_at is null and setup_status='active' and p_field_size between 8 and least(96,golfer_count)) then
    raise exception 'The draw exceeds this group’s approved Match Play access.' using errcode='42501';
  end if;
  insert into public.ges_events(group_id,name,event_date,field_size,planning_data)
    values(p_group_id,trim(p_name),p_date,p_field_size,jsonb_build_object('event',jsonb_build_object(
      'eventType','matchplay','fieldSize',p_field_size,'days',4,'course1',p_course,'course2',p_course,
      'course3',p_course,'course4',p_course
    ))) returning id into draft;
  return draft;
end $$;
revoke all on function public.ges_create_matchplay_event(uuid,text,date,integer,text) from public,anon;
grant execute on function public.ges_create_matchplay_event(uuid,text,date,integer,text) to authenticated;

create function ges_matchplay_private.owner_event(p_event uuid,p_actor uuid) returns ges_private.live_events
language plpgsql security definer set search_path='' as $$
declare e ges_private.live_events;
begin
  perform ges_matchplay_private.identify(p_actor);
  select * into e from ges_private.live_events where id=p_event;
  if not found or p_actor is null or not coalesce(ges_private.live_owner(p_event),false)
      or not exists(select 1 from ges_matchplay_private.draws where event_id=p_event) then
    raise exception 'Approved organiser access required.' using errcode='42501';
  end if;
  return e;
end $$;

create function public.ges_matchplay_publish(p_draft uuid,p_actor uuid,p_revision bigint,p_state jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare draft public.ges_events; source jsonb; plan jsonb; live ges_private.live_events; g public.ges_groups;
begin
  select * into draft from public.ges_events where id=p_draft for update;
  source=public.ges_matchplay_source(p_draft,p_actor);
  if source->>'publication' is not null then return source->'publication'; end if;
  if draft.revision<>p_revision then
    raise exception 'The saved draw changed. Reopen it before publishing.' using errcode='PT409';
  end if;
  select * into g from public.ges_groups where id=draft.group_id for share;
  plan=source->'plan';
  if plan->>'eventType' is distinct from 'matchplay'
     or (plan->>'fieldSize')::integer<>draft.field_size or draft.field_size not between 8 and least(96,g.golfer_count)
     or jsonb_array_length(source->'players')<>draft.field_size
     or jsonb_array_length(p_state->'invitations')<>draft.field_size
     or not public.ges_plan_courses_allowed(plan,ges_private.event_course_ids(g.id,draft.id)) then
    raise exception 'Confirm the approved field and course before publishing.' using errcode='22023';
  end if;
  perform ges_private.assert_current_course_snapshots(plan,draft.planning_data->'courseSnapshots');
  if exists(select 1 from ges_private.live_events where draft_id=p_draft) then
    raise exception 'This draft already has a live event.' using errcode='PT409';
  end if;
  perform set_config('ges.matchplay_publish','yes',true);
  insert into ges_private.live_events(draft_id,group_id,name,event_data,status)
    values(draft.id,g.id,draft.name,jsonb_build_object('event',
      jsonb_build_object('name',draft.name,'eventType','matchplay','date',draft.event_date,'fieldSize',draft.field_size)),
      'locked') returning * into live;
  update public.ges_events set planning_data=jsonb_set(planning_data,'{event,publishedAt}',to_jsonb(now())),
    revision=revision+1,updated_at=now() where id=p_draft;
  insert into ges_matchplay_private.draws(event_id,grade_id,state)
    select live.id,key,value from jsonb_each(p_state->'states');
  insert into ges_matchplay_private.invitations(event_id,player_id,grade_id,name,division,email)
    select live.id,v->>'playerId',v->>'gradeId',v->>'name',v->>'division',v->>'email'
      from jsonb_array_elements(p_state->'invitations') v;
  return jsonb_build_object('eventId',live.id,'code',live.join_code,'archived',false);
end $$;

create function public.ges_matchplay_entry(p_code text,p_claim boolean,p_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e ges_private.live_events; invite ges_matchplay_private.invitations; connection uuid; result jsonb;
begin
  if length(p_code)=12 then
    select * into invite from ges_matchplay_private.invitations where code=p_code;
    if not found then return null; end if;
    select * into e from ges_private.live_events where id=invite.event_id and status<>'archived' for share;
  else
    select * into e from ges_private.live_events where join_code=p_code and status<>'archived' for share;
  end if;
  if not found or not exists(select 1 from ges_matchplay_private.draws where event_id=e.id)
    or not exists(select 1 from public.ges_groups where id=e.group_id and enabled and archived_at is null and setup_status='active') then
    return null;
  end if;
  result=jsonb_build_object('eventId',e.id,'name',e.name,'role',case when invite.player_id is null then 'spectator' else 'player' end);
  if invite.player_id is not null then
    result=result||jsonb_build_object('player',invite.name,'division',invite.division);
    if p_claim then
      select * into invite from ges_matchplay_private.invitations where code=p_code for update;
      if not found then return null; end if;
      if invite.token is not null and invite.token is distinct from p_token then
        raise exception 'This player is already joined. Ask the organiser to reissue their code.' using errcode='PT409';
      end if;
      connection=coalesce(invite.token,gen_random_uuid());
      update ges_matchplay_private.invitations set token=connection where code=p_code;
    end if;
  elsif p_claim then
    if exists(select 1 from ges_private.live_spectators where event_id=e.id and token=p_token) then
      connection=p_token;
    else
      insert into ges_private.live_spectators(event_id,token) values(e.id,gen_random_uuid()) returning token into connection;
    end if;
  end if;
  return result||jsonb_build_object('token',connection);
end $$;

create function ges_matchplay_private.access(p_event uuid,p_actor uuid,p_token uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e ges_private.live_events; invite ges_matchplay_private.invitations;
begin
  perform ges_matchplay_private.identify(p_actor);
  select * into e from ges_private.live_events where id=p_event;
  if not found or not exists(select 1 from public.ges_groups where id=e.group_id
        and enabled and archived_at is null and setup_status='active') then
    raise exception 'This Match Play event is unavailable.' using errcode='42501';
  end if;
  select * into invite from ges_matchplay_private.invitations where event_id=p_event and token=p_token;
  if found then return jsonb_build_object('role','player','playerId',invite.player_id,'gradeId',invite.grade_id); end if;
  if exists(select 1 from ges_private.live_spectators where event_id=p_event and token=p_token) then
    return jsonb_build_object('role','spectator');
  end if;
  if p_actor is not null and ges_private.live_owner(p_event) then return jsonb_build_object('role','organiser'); end if;
  raise exception 'Join this Match Play event with your event code.' using errcode='42501';
end $$;

create function public.ges_matchplay_read(p_event uuid,p_actor uuid,p_token uuid,p_grade text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e ges_private.live_events; d ges_matchplay_private.draws; membership jsonb; archived timestamptz;
begin
  membership=ges_matchplay_private.access(p_event,p_actor,p_token);
  select * into e from ges_private.live_events where id=p_event;
  if e.status='archived' then archived=e.updated_at; end if;
  if p_grade is null then
    return jsonb_build_object('name',e.name,'access',membership,'archivedAt',archived,'draws',(
      select jsonb_object_agg(grade_id,jsonb_build_object('state',state,'revision',revision))
        from ges_matchplay_private.draws where event_id=p_event
    ));
  end if;
  if membership->>'role'='player' and membership->>'gradeId'<>p_grade then
    raise exception 'Use your assigned division.' using errcode='42501';
  end if;
  select * into d from ges_matchplay_private.draws where event_id=p_event and grade_id=p_grade;
  if not found then raise exception 'This division is unavailable.' using errcode='22023'; end if;
  return jsonb_build_object('access',membership,'state',d.state,'revision',d.revision,
    'receipts',case when membership->>'role'='player' then d.receipts else '[]' end,'archivedAt',archived);
end $$;

create function public.ges_matchplay_write(p_event uuid,p_actor uuid,p_token uuid,p_grade text,
  p_revision bigint,p_state jsonb,p_receipts jsonb,p_action text) returns boolean
language plpgsql security definer set search_path='' as $$
declare event_status text; membership jsonb;
begin
  select status into event_status from ges_private.live_events where id=p_event for share;
  membership=ges_matchplay_private.access(p_event,p_actor,p_token);
  if p_action<>'score' or event_status='archived' or membership->>'role'<>'player'
      or membership->>'gradeId' is distinct from p_grade then
    raise exception 'This connection cannot make that change.' using errcode='42501';
  end if;
  update ges_matchplay_private.draws set state=p_state, receipts=p_receipts, revision=revision+1
    where event_id=p_event and grade_id=p_grade and revision=p_revision;
  return found;
end $$;

create function public.ges_matchplay_control(p_event uuid,p_actor uuid,p_token uuid,p_grade text,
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

create function public.ges_matchplay_roster(p_event uuid,p_actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
begin
  perform ges_matchplay_private.owner_event(p_event,p_actor);
  return (select jsonb_agg(jsonb_build_object('playerId',player_id,'name',name,'division',division,
    'email',email,'joined',token is not null,'mail',mail_status,'code',code) order by division,name,player_id)
    from ges_matchplay_private.invitations where event_id=p_event);
end $$;

create function public.ges_matchplay_release(p_event uuid,p_actor uuid,p_player text) returns boolean
language plpgsql security definer set search_path='' as $$
begin
  perform ges_matchplay_private.owner_event(p_event,p_actor);
  perform 1 from ges_private.live_events where id=p_event and status<>'archived' for update;
  if not found then return false; end if;
  update ges_matchplay_private.invitations set token=null,code=ges_matchplay_private.personal_code(),
    mail_status='ready',batch=null,batch_started_at=null,provider_id=null
    where event_id=p_event and player_id=p_player and mail_status<>'sending';
  return found;
end $$;

-- The original batch is reused on retries with uncertain delivery. A sending
-- batch is never replaced while the provider might already have accepted it.
create function public.ges_matchplay_email_claim(p_event uuid,p_actor uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare e ges_private.live_events; batch_id uuid; started timestamptz; format text; messages jsonb;
begin
  e=ges_matchplay_private.owner_event(p_event,p_actor);
  perform 1 from ges_private.live_events where id=p_event and status<>'archived' for update;
  if not found then raise exception 'This Match Play event has closed.' using errcode='42501'; end if;
  select batch,batch_started_at into batch_id,started from ges_matchplay_private.invitations
    where event_id=p_event and mail_status='sending' limit 1;
  if found and started<now()-interval '23 hours' then
    raise exception 'An earlier send needs verification in the club email account before retrying.' using errcode='PT409';
  end if;
  if batch_id is null then
    batch_id=gen_random_uuid();
    update ges_matchplay_private.invitations set batch=batch_id,batch_started_at=now(),mail_status='sending'
      where event_id=p_event and mail_status in ('ready','failed');
  end if;
  select state#>>'{config,format}' into format from ges_matchplay_private.draws where event_id=p_event limit 1;
  select jsonb_agg(jsonb_build_object('to',email,'name',name,'code',code,'division',division) order by player_id)
    into messages from ges_matchplay_private.invitations where event_id=p_event and batch=batch_id and mail_status='sending';
  if messages is null then return null; end if;
  return jsonb_build_object('batch',batch_id,'title',e.name,'format',format,'messages',messages);
end $$;

create function public.ges_matchplay_email_result(p_event uuid,p_actor uuid,p_batch uuid,p_ids jsonb,p_rejected boolean) returns void
language plpgsql security definer set search_path='' as $$
declare expected integer;
begin
  perform ges_matchplay_private.owner_event(p_event,p_actor);
  perform 1 from ges_private.live_events where id=p_event for update;
  select count(*) into expected from ges_matchplay_private.invitations where event_id=p_event and batch=p_batch and mail_status='sending';
  if expected=0 then return; end if;
  if p_rejected then
    update ges_matchplay_private.invitations set mail_status='failed' where event_id=p_event and batch=p_batch and mail_status='sending';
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

revoke all on function public.ges_matchplay_source(uuid,uuid),public.ges_matchplay_publish(uuid,uuid,bigint,jsonb),
  public.ges_matchplay_entry(text,boolean,uuid),public.ges_matchplay_read(uuid,uuid,uuid,text),
  public.ges_matchplay_write(uuid,uuid,uuid,text,bigint,jsonb,jsonb,text),
  public.ges_matchplay_control(uuid,uuid,uuid,text,jsonb,text,bigint),public.ges_matchplay_roster(uuid,uuid),
  public.ges_matchplay_release(uuid,uuid,text),public.ges_matchplay_email_claim(uuid,uuid),
  public.ges_matchplay_email_result(uuid,uuid,uuid,jsonb,boolean) from public,anon,authenticated;
grant execute on function public.ges_matchplay_source(uuid,uuid),public.ges_matchplay_publish(uuid,uuid,bigint,jsonb),
  public.ges_matchplay_entry(text,boolean,uuid),public.ges_matchplay_read(uuid,uuid,uuid,text),
  public.ges_matchplay_write(uuid,uuid,uuid,text,bigint,jsonb,jsonb,text),
  public.ges_matchplay_control(uuid,uuid,uuid,text,jsonb,text,bigint),public.ges_matchplay_roster(uuid,uuid),
  public.ges_matchplay_release(uuid,uuid,text),public.ges_matchplay_email_claim(uuid,uuid),
  public.ges_matchplay_email_result(uuid,uuid,uuid,jsonb,boolean) to service_role;

-- Existing Scorer entry accepts the public code and routes to the spectator page.
create function ges_private.matchplay_entry_hint(code text) returns jsonb
language sql stable security definer set search_path='' as $$
  select jsonb_build_array(jsonb_build_object('event_type','matchplay'))
    from ges_private.live_events e join public.ges_groups g on g.id=e.group_id
    where e.join_code=code and e.status<>'archived' and g.enabled and g.archived_at is null and g.setup_status='active'
      and exists(select 1 from ges_matchplay_private.draws m where m.event_id=e.id);
$$;
revoke all on function ges_private.matchplay_entry_hint(text) from public;
grant execute on function ges_private.matchplay_entry_hint(text) to anon,authenticated;
create or replace function public.ges_live(p_action text,p_args jsonb default '{}') returns jsonb
language plpgsql set search_path='' as $$
declare hint jsonb;
begin
  if p_action is null or length(p_action)>32 or jsonb_typeof(p_args) is distinct from 'object' or pg_column_size(p_args)>4600000 then
    raise exception 'Invalid event request' using errcode='22023';
  end if;
  if p_action in ('invitation','join','spectate') then
    if coalesce(upper(trim(p_args->>'code')),'')!~'^[A-Z0-9]{6}$' then
      raise exception 'Enter the six-character event code' using errcode='22023';
    end if;
    hint=ges_private.matchplay_entry_hint(upper(trim(p_args->>'code')));
    if hint is not null then
      if p_action='invitation' then return hint; end if;
      raise exception 'Use the Match Play entry page.' using errcode='42501';
    end if;
  end if;
  return ges_private.live_call(p_action,p_args);
end $$;

-- Existing ordinary-event clients must never rewrite a published draw or score it as stroke play.
create function ges_matchplay_private.guard_event() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if tg_op='UPDATE' then
    if old.event_data->'event'->>'eventType'='matchplay' and
       (new.event_data is distinct from old.event_data or new.name is distinct from old.name
        or (old.status='archived' and new.status<>'archived')) then
      raise exception 'Use the Match Play organiser page.' using errcode='42501';
    end if;
    if old.event_data->'event'->>'eventType'='matchplay' then return new; end if;
  end if;
  if new.event_data->'event'->>'eventType'='matchplay' and
    current_setting('ges.matchplay_publish',true) is distinct from 'yes' then
    raise exception 'Publish from the Match Play organiser page.' using errcode='42501';
  end if;
  return new;
end $$;
create trigger guard_matchplay_event before insert or update on ges_private.live_events
  for each row execute function ges_matchplay_private.guard_event();

create function ges_matchplay_private.guard_scores() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if exists(select 1 from ges_matchplay_private.draws where event_id=new.event_id) then
    raise exception 'Use the Match Play scorecard.' using errcode='42501';
  end if;
  return new;
end $$;
create trigger guard_matchplay_scores before insert or update on ges_private.live_scores
  for each row execute function ges_matchplay_private.guard_scores();
create trigger guard_matchplay_trip_scores before insert or update on ges_private.live_trip_scores
  for each row execute function ges_matchplay_private.guard_scores();

create function ges_matchplay_private.guard_draft() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if (new.planning_data is distinct from old.planning_data or new.name is distinct from old.name
      or new.event_date is distinct from old.event_date or new.field_size is distinct from old.field_size)
    and exists(select 1 from ges_private.live_events e join ges_matchplay_private.draws m on m.event_id=e.id
      where e.draft_id=old.id) then
    raise exception 'This Match Play draw is already published.' using errcode='42501';
  end if;
  return new;
end $$;
create trigger guard_published_matchplay_draft before update on public.ges_events
  for each row execute function ges_matchplay_private.guard_draft();
