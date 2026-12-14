begin;
lock table public.ges_groups in share row exclusive mode;
alter table public.ges_groups add column if not exists is_test_customer boolean not null default false;
-- Preserve the original test designation after the organiser nominates a group name.
update public.ges_groups set is_test_customer=true where customer_no is null and (position('TEST' in upper(name))>0 or position('TEST' in upper(coalesce(organiser_name,'')))>0);
create or replace function ges_private.assign_customer_number()
returns trigger language plpgsql security definer set search_path='' as $$
declare n bigint;yr integer;
begin
 if TG_OP='UPDATE' then
  if new.customer_no is distinct from old.customer_no then raise exception 'Customer numbers cannot be changed';end if;
  new.is_test_customer=old.is_test_customer or (old.customer_no is null and (position('TEST' in upper(new.name))>0 or position('TEST' in upper(coalesce(new.organiser_name,'')))>0));
 else
  new.customer_no=null;
  new.is_test_customer=position('TEST' in upper(new.name))>0 or position('TEST' in upper(coalesce(new.organiser_name,'')))>0;
 end if;
 if new.customer_no is null and not new.is_test_customer then
  update ges_private.customer_counter set next_no=next_no+1 where singleton returning next_no-1 into n;
  yr=extract(year from new.created_at at time zone 'Australia/Sydney');
  new.customer_no=lpad(n::text,greatest(3,length(n::text)),'0')||'-'||yr::text;
 end if;
 return new;
end $$;
-- Repair only Rod's confirmed test customer. Keep its players, approval and setup.
-- The table lock and transactional trigger suspension prevent concurrent bypass.
alter table public.ges_groups disable trigger ges_customer_number;
update public.ges_groups set is_test_customer=true,customer_no=null
where id='4c65d122-cf46-4ad0-92de-d0b9e1e5548c' and organiser_name='TEST - Ruston' and customer_no='002-2026';
alter table public.ges_groups enable trigger ges_customer_number;
commit;
