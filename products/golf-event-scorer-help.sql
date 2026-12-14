create table public.ges_help_requests (
 id uuid primary key default gen_random_uuid(), group_id uuid not null references public.ges_groups(id) on delete cascade,
 event_id uuid not null references public.ges_events(id) on delete cascade, requested_by uuid not null references auth.users(id),
 description text not null check(length(description) between 5 and 4000), status text not null default 'open' check(status in ('open','assisting','resolved','cancelled')),
 planning_snapshot jsonb not null, device_snapshot jsonb not null default '{}', event_revision bigint not null,
 resolution text not null default '' check(length(resolution)<=4000), created_at timestamptz not null default now(), updated_at timestamptz not null default now()
);
create index ges_help_group_created on public.ges_help_requests(group_id,created_at desc);
alter table public.ges_help_requests enable row level security;
revoke all on public.ges_help_requests from anon,authenticated;
grant select on public.ges_help_requests to authenticated;
create policy help_read on public.ges_help_requests for select to authenticated using(public.ges_is_owner() or public.ges_can_access(group_id));
create function ges_private.request_help(p_event_id uuid,p_description text,p_device_snapshot jsonb) returns uuid language plpgsql security definer set search_path='' as $$
declare e public.ges_events; result uuid;
begin
 select * into e from public.ges_events where id=p_event_id;
 if auth.uid() is null or not found or not public.ges_verified_account() or not public.ges_can_access(e.group_id) then raise exception 'Event access denied' using errcode='42501';end if;
 if length(trim(coalesce(p_description,''))) not between 5 and 4000 then raise exception 'Describe the problem in 5 to 4000 characters';end if;
 if jsonb_typeof(p_device_snapshot) is distinct from 'object' or pg_column_size(p_device_snapshot)>2000000 then raise exception 'Invalid device plan snapshot';end if;
 insert into public.ges_help_requests(group_id,event_id,requested_by,description,planning_snapshot,device_snapshot,event_revision)
 values(e.group_id,e.id,auth.uid(),trim(p_description),e.planning_data,p_device_snapshot,e.revision) returning id into result;return result;
end $$;
create function public.ges_request_help(p_event_id uuid,p_description text,p_device_snapshot jsonb default '{}') returns uuid language sql security invoker set search_path='' as $$select ges_private.request_help(p_event_id,p_description,p_device_snapshot);$$;
create function ges_private.update_help(p_id uuid,p_status text,p_resolution text) returns void language plpgsql security definer set search_path='' as $$
declare r public.ges_help_requests;
begin
 select * into r from public.ges_help_requests where id=p_id for update;
 if auth.uid() is null or not found then raise exception 'Help request access denied' using errcode='42501';end if;
 if r.status not in ('open','assisting') then raise exception 'This help request is already closed';end if;
 if public.ges_is_owner() then
  if p_status not in ('assisting','resolved') then raise exception 'Invalid owner help action';end if;
 elsif not public.ges_can_access(r.group_id) or p_status<>'cancelled' then raise exception 'Help request access denied' using errcode='42501';end if;
 if length(coalesce(p_resolution,''))>4000 then raise exception 'Resolution note too long';end if;
 update public.ges_help_requests set status=p_status,resolution=coalesce(p_resolution,''),updated_at=now() where id=p_id;
end $$;
create function public.ges_update_help(p_id uuid,p_status text,p_resolution text default '') returns void language sql security invoker set search_path='' as $$select ges_private.update_help(p_id,p_status,p_resolution);$$;
revoke all on function public.ges_request_help(uuid,text,jsonb),public.ges_update_help(uuid,text,text),ges_private.request_help(uuid,text,jsonb),ges_private.update_help(uuid,text,text) from public,anon,authenticated;
grant execute on function public.ges_request_help(uuid,text,jsonb),public.ges_update_help(uuid,text,text),ges_private.request_help(uuid,text,jsonb),ges_private.update_help(uuid,text,text) to authenticated;
