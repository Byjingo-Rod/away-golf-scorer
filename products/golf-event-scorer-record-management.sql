-- Golf Event Scorer only. Lifecycle controls use a checked private function.
begin;
alter table public.ges_groups add column if not exists archived_at timestamptz;
create or replace function ges_private.manage_record(p_kind text,p_id uuid,p_action text,p_revision bigint,p_confirmation text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid; label text; rev bigint; eid uuid; result jsonb;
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
   update public.ges_events set status='draft',revision=revision+1,updated_at=now() where id=eid;
  elsif p_action='delete' then
   delete from ges_private.live_events where draft_id=eid;
   delete from public.ges_events where id=eid;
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
end; $$;
revoke all on function ges_private.manage_record(text,uuid,text,bigint,text) from public,anon,authenticated;
grant execute on function ges_private.manage_record(text,uuid,text,bigint,text) to authenticated;
create or replace function public.ges_manage_record(p_kind text,p_id uuid,p_action text,p_revision bigint default null,p_confirmation text default null)
returns jsonb language sql security invoker set search_path='' as $$
 select ges_private.manage_record(p_kind,p_id,p_action,p_revision,p_confirmation);
$$;
revoke all on function public.ges_manage_record(text,uuid,text,bigint,text) from public,anon;
grant execute on function public.ges_manage_record(text,uuid,text,bigint,text) to authenticated;
commit;
