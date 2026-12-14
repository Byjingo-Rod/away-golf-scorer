-- This capability is set only after authenticated scope, revision and exact-name
-- checks. The trigger independently verifies both the TEST name and actor scope.
create or replace function ges_private.test_purge_allowed(p_draft uuid) returns boolean
language sql security definer set search_path='' as $$
 select coalesce(auth.uid() is not null and current_setting('ges.test_purge_draft',true)=p_draft::text
 and exists(select 1 from public.ges_events e where e.id=p_draft and btrim(e.name) ~* '^TEST([^[:alnum:]_]|$)' and public.ges_can_access(e.group_id)),false);
$$;
revoke all on function ges_private.test_purge_allowed(uuid) from public,anon,authenticated;

create or replace function golf_safe_private.guard_awarded_results() returns trigger language plpgsql security definer set search_path='' as $$
declare eid uuid; stamp text;
begin
 if tg_table_name='live_events' or tg_table_name='away_events' then
  if tg_op='DELETE' then
   if tg_table_name='live_events' and ges_private.test_purge_allowed(old.draft_id) then return old;end if;
   if old.event_data->'event'->'awardedResults'->>'finishedAt' is not null then raise exception 'GOLF_FINISHED: Awarded results must be retained' using errcode='42501';end if;return old;
  end if;
  if old.event_data->'event'->'awardedResults'->>'finishedAt' is not null and
    (new.event_data is distinct from old.event_data or new.status is distinct from old.status) then raise exception 'GOLF_FINISHED: Awarded results are final' using errcode='42501';end if;
  return new;
 end if;
 if tg_op='DELETE' then eid=old.event_id;else eid=new.event_id;end if;
 select event_data->'event'->'awardedResults'->>'finishedAt' into stamp from ges_private.live_events where id=eid for update;
 if stamp is not null then raise exception 'GOLF_FINISHED: Awarded results are final' using errcode='42501';end if;
 if tg_op='DELETE' then return old;end if;return new;
end;$$;

create or replace function golf_safe_private.protect_finished_draft() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='DELETE' and ges_private.test_purge_allowed(old.id) then return old;end if;
 if old.planning_data->'event'->'awardedResults'->>'finishedAt' is not null then
  if tg_op='DELETE' then raise exception 'GOLF_FINISHED: Retained event reference cannot be deleted' using errcode='42501';end if;
  if (new.planning_data,new.results_data,new.name,new.event_date,new.status,new.field_size) is distinct from (old.planning_data,old.results_data,old.name,old.event_date,old.status,old.field_size) then raise exception 'GOLF_FINISHED: Retained event reference is final' using errcode='42501';end if;
 end if;
 if tg_op='DELETE' then return old;end if;return new;
end;$$;

CREATE OR REPLACE FUNCTION ges_private.manage_record(p_kind text, p_id uuid, p_action text, p_revision bigint, p_confirmation text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare linked uuid;gid uuid; label text; rev bigint; eid uuid; result jsonb; test_purge boolean; live_ids jsonb;
begin
 if auth.uid() is null then raise exception 'Sign in required' using errcode='42501'; end if;
 if p_kind='group' then
  if not public.ges_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
  select id,name,setup_revision into gid,label,rev from public.ges_groups where id=p_id for update;
 elsif p_kind in ('event','live_event') then
  eid=p_id;
  if p_kind='live_event' then select draft_id into eid from ges_private.live_events where id=p_id; end if;
  select group_id,name,revision into gid,label,rev from public.ges_events where id=eid for update;
 elsif p_kind='player' then
  select group_id,name,revision into gid,label,rev from public.ges_players where id=p_id for update;
 else raise exception 'Unknown record type'; end if;
 if gid is null then raise exception 'Record no longer exists. Refresh the page.'; end if;
 if not public.ges_can_access(gid) then raise exception 'Approved organiser access required' using errcode='42501'; end if;
 perform 1 from public.ges_groups where id=gid for update;
 if p_revision is not null and p_revision<>rev then raise exception 'Record changed. Refresh before continuing.' using errcode='PT409'; end if;
 if p_action='delete' and p_confirmation is distinct from label then raise exception 'Enter the exact name to confirm permanent deletion'; end if;
 -- TEST is a whole first word; ordinary events retain every existing guard.
 test_purge=p_action='delete' and p_kind in ('event','live_event') and btrim(label) ~* '^TEST([^[:alnum:]_]|$)';
 if test_purge then
  perform set_config('ges.test_purge_draft',eid::text,true);
  select coalesce(jsonb_agg(id),'[]') into live_ids from ges_private.live_events where draft_id=eid;
 end if;
 if p_action in ('archive','delete') and not test_purge then
  if exists(select 1 from golf_safe_private.conflicts c where c.resolved_at is null and (c.event_id=eid or (p_kind='group' and c.event_id in(select id from public.ges_events where group_id=gid)))) then raise exception 'Resolve retained draft reviews first' using errcode='42501';end if;
  for linked in select id from ges_private.live_events where (p_kind='group' and group_id=gid) or (p_kind in ('event','live_event') and draft_id=eid) order by id loop
   perform ges_private.assert_archiveable(linked);
   if p_action='delete' and exists(select 1 from ges_private.live_events where id=linked and status<>'archived') then raise exception 'Archive the published event before permanent deletion' using errcode='42501';end if;
  end loop;
 end if;
 result=jsonb_build_object('name',label,'id',p_id,'action',p_action);
 if p_kind='group' then
  if p_action='archive' then update public.ges_groups set archived_at=now(),enabled=false,setup_revision=setup_revision+1 where id=gid;
  elsif p_action='restore' then update public.ges_groups set archived_at=null,enabled=true,setup_revision=setup_revision+1 where id=gid;
  elsif p_action='delete' then
   delete from ges_private.live_events where group_id=gid;
   delete from public.ges_groups where id=gid;
  else raise exception 'Unknown customer action'; end if;
 elsif p_kind in ('event','live_event') then
  if p_action='archive' then
   update public.ges_events set status='archived',revision=revision+1,updated_at=now() where id=eid;
   update ges_private.live_events set status='archived',revision=revision+1,updated_at=now() where draft_id=eid;
  elsif p_action='restore' then
   if exists(select 1 from ges_private.live_events where draft_id=eid) then raise exception 'Published history stays archived. Use Create next event for a fresh plan';end if;
   update public.ges_events set status='draft',revision=revision+1,updated_at=now() where id=eid;
  elsif p_action='delete' then
   delete from ges_private.live_events where draft_id=eid;
   delete from public.ges_events where id=eid;
   if test_purge then
    delete from ges_private.customer_event_use where event_id=eid;
    perform set_config('ges.test_purge_draft','',true);
    result=result||jsonb_build_object('purged',true,'draftId',eid,'liveIds',live_ids);
   end if;
  else raise exception 'Unknown event action'; end if;
 elsif p_kind='player' then
  if p_action<>'delete' then raise exception 'Unknown player action'; end if;
  if exists(select 1 from public.ges_events where group_id=gid and (planning_data::text like '%'||p_id::text||'%' or results_data::text like '%'||p_id::text||'%'))
   or exists(select 1 from ges_private.live_players p join ges_private.live_events e on e.id=p.event_id where e.group_id=gid and p.player_id=p_id::text) then
   raise exception 'This player appears in a retained event. Move them to Inactive to keep that history, or delete the event first.';
  end if;
  delete from public.ges_players where id=p_id;
 end if;
 return result;
end; $function$;


DO $patch$
declare definition text; old_text text := ' if eid is not null then
  is_owner=ges_private.live_owner(eid);';
begin
 select pg_get_functiondef('ges_private.live_call(text,jsonb)'::regprocedure) into definition;
 if position(old_text in definition)=0 then raise exception 'Unexpected live_call definition';end if;
 execute replace(definition,old_text,' if eid is not null and p_action in (''load'',''load_round'',''save_score'',''correct_score'') and not exists(select 1 from ges_private.live_events where id=eid) then raise exception ''Event no longer exists'' using errcode=''PT410'';end if;
' || old_text);
end;$patch$;
