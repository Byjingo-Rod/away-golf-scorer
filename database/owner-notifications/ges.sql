begin;
create table if not exists ges_private.push_config(singleton boolean primary key default true check(singleton),public_key text not null,private_key text not null,webhook_secret text not null);
create table if not exists ges_private.push_subscriptions(endpoint text primary key,owner_id uuid not null references auth.users(id) on delete cascade,subscription jsonb not null,created_at timestamptz not null default now());
create table if not exists ges_private.push_jobs(id uuid primary key default gen_random_uuid(),group_id uuid references public.ges_groups(id) on delete cascade,revision bigint,payload jsonb not null,attempts integer not null default 0,next_attempt timestamptz not null default now(),lease_until timestamptz,finished_at timestamptz,unique(group_id,revision));
create table if not exists ges_private.push_deliveries(job_id uuid references ges_private.push_jobs(id) on delete cascade,endpoint text not null,primary key(job_id,endpoint));
alter table ges_private.push_config enable row level security;
alter table ges_private.push_subscriptions enable row level security;
alter table ges_private.push_jobs enable row level security;
alter table ges_private.push_deliveries enable row level security;
revoke all on ges_private.push_config,ges_private.push_subscriptions,ges_private.push_jobs,ges_private.push_deliveries from public,anon,authenticated;
create or replace function ges_private.wake_push_worker() returns void language plpgsql security definer set search_path='' as $$declare secret text;begin
 select webhook_secret into secret from ges_private.push_config where singleton;
 if secret is not null then perform net.http_post(url:='https://rlkyibpyezzoadowcdre.supabase.co/functions/v1/owner-notifications',headers:=jsonb_build_object('Content-Type','application/json','x-notification-secret',secret),body:='{"action":"deliver"}'::jsonb,timeout_milliseconds:=5000);end if;
end $$;
revoke all on function ges_private.wake_push_worker() from public,anon,authenticated;
create or replace function ges_private.queue_setup_notification() returns trigger language plpgsql security definer set search_path='' as $$begin
 if new.setup_status='pending_review' and new.enabled and new.archived_at is null and new.submitted_at is distinct from old.submitted_at and new.submitted_by is not null then
 insert into ges_private.push_jobs(group_id,revision,payload) values(new.id,new.setup_revision,jsonb_build_object('title','New setup request','body',coalesce(nullif(new.organiser_name,''),new.name)||' has submitted a setup request. Tap to review.','groupId',new.id,'tag','setup-'||new.id)) on conflict do nothing;
 -- A notification transport failure must never roll back the customer's setup.
 begin perform ges_private.wake_push_worker();exception when others then null;end;
 end if;return new;
end $$;
revoke all on function ges_private.queue_setup_notification() from public,anon,authenticated;
drop trigger if exists ges_setup_notification on public.ges_groups;
create trigger ges_setup_notification after update on public.ges_groups for each row execute function ges_private.queue_setup_notification();
create or replace function ges_private.push_service(p_action text,p_args jsonb default '{}') returns jsonb language plpgsql security definer set search_path='' as $$declare result jsonb;job ges_private.push_jobs;uid uuid;ep text;begin
 if p_action='config' then select to_jsonb(c)-'singleton' into result from ges_private.push_config c where singleton;return result;
 elsif p_action in ('subscribe','unsubscribe') then
 uid=(p_args->>'owner_id')::uuid;ep=p_args->>'endpoint';
 if not exists(select 1 from public.ges_owners o join auth.users u on u.id=o.user_id where o.user_id=uid and not coalesce(u.is_anonymous,false) and u.email_confirmed_at is not null) then raise exception 'Owner access required' using errcode='42501';end if;
 if p_action='subscribe' then
 insert into ges_private.push_subscriptions(endpoint,owner_id,subscription) values(ep,uid,p_args->'subscription') on conflict(endpoint) do update set owner_id=excluded.owner_id,subscription=excluded.subscription;
 else delete from ges_private.push_subscriptions where endpoint=ep and owner_id=uid;end if;return '{"ok":true}';
 elsif p_action='claim' then
 update ges_private.push_jobs j set finished_at=now() from public.ges_groups g where j.group_id=g.id and j.finished_at is null and (g.setup_status<>'pending_review' or not g.enabled or g.archived_at is not null or g.setup_revision<>j.revision);
 select * into job from ges_private.push_jobs where finished_at is null and attempts<5 and next_attempt<=now() and (lease_until is null or lease_until<now()) order by next_attempt for update skip locked limit 1;
 if not found then return null;end if;
 update ges_private.push_jobs set lease_until=now()+interval '2 minutes',attempts=attempts+1 where id=job.id;
 select coalesce(jsonb_agg(s.subscription),'[]') into result from ges_private.push_subscriptions s join public.ges_owners o on o.user_id=s.owner_id join auth.users u on u.id=o.user_id where u.email_confirmed_at is not null and not coalesce(u.is_anonymous,false) and not exists(select 1 from ges_private.push_deliveries d where d.job_id=job.id and d.endpoint=s.endpoint);
 return jsonb_build_object('id',job.id,'payload',job.payload,'subscriptions',result);
 elsif p_action='delivered' then
 insert into ges_private.push_deliveries(job_id,endpoint) values((p_args->>'job_id')::uuid,p_args->>'endpoint') on conflict do nothing;return '{}';
 elsif p_action='expired' then delete from ges_private.push_subscriptions where endpoint=p_args->>'endpoint';return '{}';
 elsif p_action='finish' then update ges_private.push_jobs set finished_at=case when (p_args->>'retry')::boolean then null else now() end,lease_until=null,next_attempt=now()+interval '1 minute' where id=(p_args->>'job_id')::uuid;return '{}';
 end if;raise exception 'Unknown notification operation';
end $$;
revoke all on function ges_private.push_service(text,jsonb) from public,anon,authenticated;
grant usage on schema ges_private to service_role;
grant execute on function ges_private.push_service(text,jsonb) to service_role;
create or replace function public.ges_push_service(p_action text,p_args jsonb default '{}') returns jsonb language sql security invoker set search_path='' as $$select ges_private.push_service(p_action,p_args);$$;
revoke all on function public.ges_push_service(text,jsonb) from public,anon,authenticated;
grant execute on function public.ges_push_service(text,jsonb) to service_role;
-- Retry queued notifications if the immediate webhook encounters a network failure.
select cron.schedule('ges-owner-setup-notifications','* * * * *','select ges_private.wake_push_worker() where exists(select 1 from ges_private.push_jobs where finished_at is null and attempts<5 and next_attempt<=now());');
commit;
