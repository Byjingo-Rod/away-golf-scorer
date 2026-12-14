-- Golf Event Scorer only: permanent customer numbers and owner invitations.
begin;
alter table public.ges_groups add column customer_no text unique;
create table ges_private.customer_counter(singleton boolean primary key default true check(singleton), next_no bigint not null check(next_no>0));
insert into ges_private.customer_counter values(true,1);
alter table ges_private.customer_counter enable row level security;
create policy customer_counter_deny on ges_private.customer_counter for all to authenticated using(false) with check(false);
revoke all on ges_private.customer_counter from public,anon,authenticated;
create function ges_private.assign_customer_number() returns trigger language plpgsql security definer set search_path='' as $$
declare n bigint; yr integer;
begin
 if TG_OP='UPDATE' and new.customer_no is distinct from old.customer_no then raise exception 'Customer numbers cannot be changed'; end if;
 if new.customer_no is null and position('TEST' in upper(new.name))=0 then
  update ges_private.customer_counter set next_no=next_no+1 where singleton returning next_no-1 into n;
  yr=extract(year from new.created_at at time zone 'Australia/Sydney');
  new.customer_no=lpad(n::text,greatest(3,length(n::text)),'0')||'-'||yr::text;
 elsif TG_OP='INSERT' then new.customer_no=null;
 end if;
 return new;
end; $$;
revoke all on function ges_private.assign_customer_number() from public,anon,authenticated;
-- Deterministic backfill before installing immutability checks.
with numbered as(select id,row_number() over(order by created_at,id) n,extract(year from created_at at time zone 'Australia/Sydney') yr from public.ges_groups where position('TEST' in upper(name))=0)
update public.ges_groups g set customer_no=lpad(n.n::text,greatest(3,length(n.n::text)),'0')||'-'||n.yr::integer::text from numbered n where n.id=g.id;
update ges_private.customer_counter set next_no=(select count(*)+1 from public.ges_groups where customer_no is not null);
create trigger ges_customer_number before insert or update on public.ges_groups for each row execute function ges_private.assign_customer_number();
create table ges_private.customer_invitation_requests(request_id uuid primary key,owner_id uuid not null references auth.users(id),group_id uuid not null references public.ges_groups(id) on delete cascade,user_id uuid not null references auth.users(id),created_at timestamptz not null default now());
alter table ges_private.customer_invitation_requests enable row level security;
create policy customer_invitation_requests_deny on ges_private.customer_invitation_requests for all to authenticated using(false) with check(false);
revoke all on ges_private.customer_invitation_requests from public,anon,authenticated;
create function ges_private.prepare_customer_invitation(p_request_id uuid,p_user_id uuid,p_email text,p_group_id uuid,p_name text) returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid; prior ges_private.customer_invitation_requests; g public.ges_groups;
begin
 if not public.ges_is_owner() then raise exception 'Owner access required' using errcode='42501'; end if;
 if not exists(select 1 from auth.users where id=p_user_id and lower(email)=lower(trim(p_email)) and not is_anonymous) then raise exception 'Invitation email does not match the account'; end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request_id::text,0));
 select * into prior from ges_private.customer_invitation_requests where request_id=p_request_id;
 if found then
  if prior.owner_id<>auth.uid() or prior.user_id<>p_user_id then raise exception 'Invitation request changed'; end if;
  gid=prior.group_id;
 else
  if p_group_id is null then
   if char_length(trim(p_name)) not between 1 and 120 then raise exception 'Enter a group name'; end if;
   insert into public.ges_groups(name) values(trim(p_name)) returning id into gid;
  else gid=p_group_id; end if;
 end if;
 select * into g from public.ges_groups where id=gid for update;
 if not found or not g.enabled or g.archived_at is not null then raise exception 'Restore customer access before preparing an invitation'; end if;
 if exists(select 1 from public.ges_organisers where group_id=gid and user_id=p_user_id and not enabled) then raise exception 'Restore this organiser before preparing a new invitation'; end if;
 insert into public.ges_organisers(group_id,user_id,approved_by) values(gid,p_user_id,auth.uid()) on conflict(group_id,user_id) do nothing;
 insert into ges_private.customer_invitation_requests(request_id,owner_id,group_id,user_id) values(p_request_id,auth.uid(),gid,p_user_id) on conflict(request_id) do nothing;
 return jsonb_build_object('id',g.id,'name',g.name,'customer_no',g.customer_no);
end; $$;
revoke all on function ges_private.prepare_customer_invitation(uuid,uuid,text,uuid,text) from public,anon;
grant execute on function ges_private.prepare_customer_invitation(uuid,uuid,text,uuid,text) to authenticated;
create function public.ges_prepare_customer_invitation(p_request_id uuid,p_user_id uuid,p_email text,p_group_id uuid,p_name text) returns jsonb language sql security invoker set search_path='' as $$select ges_private.prepare_customer_invitation(p_request_id,p_user_id,p_email,p_group_id,p_name);$$;
revoke all on function public.ges_prepare_customer_invitation(uuid,uuid,text,uuid,text) from public,anon;
grant execute on function public.ges_prepare_customer_invitation(uuid,uuid,text,uuid,text) to authenticated;
commit;
