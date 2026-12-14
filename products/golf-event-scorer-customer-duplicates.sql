-- Reuse organiser customers on repeated invitations and reject duplicate group names.
begin;
create or replace function public.ges_create_group(p_name text)
returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid; name_key text=lower(regexp_replace(btrim(p_name),'\s+',' ','g'));
begin
 if not public.ges_is_owner() then raise exception 'Owner approval required' using errcode='42501';end if;
 if p_name is null or char_length(btrim(p_name)) not between 1 and 120 then raise exception 'Enter a group name';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ges-customer-name:'||name_key,0));
 if exists(select 1 from public.ges_groups where lower(regexp_replace(btrim(name),'\s+',' ','g'))=name_key) then
  raise exception 'This customer group already exists. Select its existing record to manage access or prepare another invitation.';
 end if;
 insert into public.ges_groups(name) values(btrim(p_name)) returning id into result;
 return result;
end;$$;
create or replace function ges_private.prepare_customer_invitation(p_request_id uuid,p_user_id uuid,p_email text,p_group_id uuid,p_name text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare gid uuid; prior ges_private.customer_invitation_requests; g public.ges_groups; matches uuid[]; created_customer boolean=false;
begin
 if not public.ges_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 if p_request_id is null then raise exception 'Invitation request ID required';end if;
 if not exists(select 1 from auth.users where id=p_user_id and lower(email)=lower(btrim(p_email)) and not is_anonymous) then raise exception 'Invitation email does not match the account';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request_id::text,0));
 select * into prior from ges_private.customer_invitation_requests where request_id=p_request_id;
 if found then
  if prior.owner_id<>auth.uid() or prior.user_id<>p_user_id or (p_group_id is not null and p_group_id<>prior.group_id) then raise exception 'Invitation request changed' using errcode='42501';end if;
  gid=prior.group_id;
 elsif p_group_id is not null then gid=p_group_id;
 else
  if p_name is null or char_length(btrim(p_name)) not between 1 and 120 then raise exception 'Enter a group name';end if;
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('ges-customer-organiser:'||p_user_id::text,0));
  select array_agg(c.id order by c.created_at,c.id) into matches
  from public.ges_groups c join public.ges_organisers o on o.group_id=c.id
  where o.user_id=p_user_id and c.is_test_customer=(position('TEST' in upper(p_name))>0);
  if cardinality(matches)>1 then
   raise exception 'This organiser already has multiple customer groups. Select the intended customer before preparing an invitation.';
  elsif cardinality(matches)=1 then gid=matches[1];
  else gid=public.ges_create_group(p_name);created_customer=true;
  end if;
 end if;
 select * into g from public.ges_groups where id=gid for update;
 if not found or not g.enabled or g.archived_at is not null then raise exception 'Restore customer access before preparing an invitation';end if;
 if exists(select 1 from public.ges_organisers where group_id=gid and user_id=p_user_id and not enabled) then raise exception 'Restore this organiser before preparing a new invitation';end if;
 insert into public.ges_organisers(group_id,user_id,approved_by) values(gid,p_user_id,auth.uid()) on conflict(group_id,user_id) do nothing;
 insert into ges_private.customer_invitation_requests(request_id,owner_id,group_id,user_id) values(p_request_id,auth.uid(),gid,p_user_id) on conflict(request_id) do nothing;
 return jsonb_build_object('id',g.id,'name',g.name,'customer_no',g.customer_no,'created',created_customer);
end;$$;
revoke all on function public.ges_create_group(text) from public,anon;
grant execute on function public.ges_create_group(text) to authenticated;
revoke all on function ges_private.prepare_customer_invitation(uuid,uuid,text,uuid,text) from public,anon;
grant execute on function ges_private.prepare_customer_invitation(uuid,uuid,text,uuid,text) to authenticated;
CREATE OR REPLACE FUNCTION ges_private.prepare_organiser_invitation(p_request_id uuid, p_user_id uuid, p_email text, p_organiser_name text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb;gid uuid;g public.ges_groups;prior boolean;
begin
 if not public.ges_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 if char_length(trim(p_organiser_name)) not between 1 and 100 then raise exception 'Enter the Customer Organiser''s Name';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request_id::text,0));
 select exists(select 1 from ges_private.customer_invitation_requests where request_id=p_request_id) into prior;
 result=ges_private.prepare_customer_invitation(p_request_id,p_user_id,p_email,null,'Organiser: '||trim(p_organiser_name));gid=(result->>'id')::uuid;
 if not prior and coalesce((result->>'created')::boolean,false) then
  update public.ges_groups set organiser_name=trim(p_organiser_name),group_name_pending=true where id=gid;
 end if;
 select * into g from public.ges_groups where id=gid;
 if g.organiser_name is distinct from trim(p_organiser_name) then raise exception 'Invitation details changed. Prepare a fresh invitation.';end if;
 return jsonb_build_object('id',g.id,'name',g.name,'customer_no',g.customer_no,'organiser_name',g.organiser_name,'group_name_pending',g.group_name_pending);
end $function$
;
CREATE OR REPLACE FUNCTION ges_private.prepare_testable_organiser_invitation(p_request_id uuid, p_user_id uuid, p_email text, p_organiser_name text, p_is_test boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare result jsonb;gid uuid;g public.ges_groups;prior boolean;
begin
 if not public.ges_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 if char_length(trim(p_organiser_name)) not between 1 and 100 then raise exception 'Enter the Customer Organiser''s Name';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request_id::text,0));
 select exists(select 1 from ges_private.customer_invitation_requests where request_id=p_request_id) into prior;
 result=ges_private.prepare_customer_invitation(p_request_id,p_user_id,p_email,null,(case when coalesce(p_is_test,false) then 'TEST — ' else '' end)||'Organiser: '||trim(p_organiser_name));gid=(result->>'id')::uuid;
 if not prior and coalesce((result->>'created')::boolean,false) then
  update public.ges_groups set organiser_name=trim(p_organiser_name),group_name_pending=true where id=gid;
 end if;
 select * into g from public.ges_groups where id=gid;
 if g.organiser_name is distinct from trim(p_organiser_name) or (prior and g.is_test_customer is distinct from (coalesce(p_is_test,false) or position('TEST' in upper(p_organiser_name))>0)) then raise exception 'Invitation details changed. Prepare a fresh invitation.';end if;
 return jsonb_build_object('id',g.id,'name',g.name,'customer_no',g.customer_no,'organiser_name',g.organiser_name,'group_name_pending',g.group_name_pending,'is_test_customer',g.is_test_customer);
end $function$
;
commit;
