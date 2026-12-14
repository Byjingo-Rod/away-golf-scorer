create or replace function ges_private.prepare_testable_organiser_invitation(p_request_id uuid,p_user_id uuid,p_email text,p_organiser_name text,p_is_test boolean)
returns jsonb language plpgsql security definer set search_path='' as $$
declare result jsonb;gid uuid;g public.ges_groups;prior boolean;
begin
 if not public.ges_is_owner() then raise exception 'Owner access required' using errcode='42501';end if;
 if char_length(trim(p_organiser_name)) not between 1 and 100 then raise exception 'Enter the Customer Organiser''s Name';end if;
 perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_request_id::text,0));
 select exists(select 1 from ges_private.customer_invitation_requests where request_id=p_request_id) into prior;
 result=ges_private.prepare_customer_invitation(p_request_id,p_user_id,p_email,null,(case when coalesce(p_is_test,false) then 'TEST — ' else '' end)||'Organiser: '||trim(p_organiser_name));gid=(result->>'id')::uuid;
 if not prior then
  update public.ges_groups set organiser_name=trim(p_organiser_name),group_name_pending=true where id=gid;
 end if;
 select * into g from public.ges_groups where id=gid;
 if g.organiser_name is distinct from trim(p_organiser_name) or (prior and g.is_test_customer is distinct from (coalesce(p_is_test,false) or position('TEST' in upper(p_organiser_name))>0)) then raise exception 'Invitation details changed. Prepare a fresh invitation.';end if;
 return jsonb_build_object('id',g.id,'name',g.name,'customer_no',g.customer_no,'organiser_name',g.organiser_name,'group_name_pending',g.group_name_pending,'is_test_customer',g.is_test_customer);
end $$;
revoke all on function ges_private.prepare_testable_organiser_invitation(uuid,uuid,text,text,boolean) from public,anon;
grant execute on function ges_private.prepare_testable_organiser_invitation(uuid,uuid,text,text,boolean) to authenticated;
create or replace function public.ges_prepare_testable_organiser_invitation(p_request_id uuid,p_user_id uuid,p_email text,p_organiser_name text,p_is_test boolean)
returns jsonb language sql security invoker set search_path='' as $$select ges_private.prepare_testable_organiser_invitation(p_request_id,p_user_id,p_email,p_organiser_name,p_is_test);$$;
revoke all on function public.ges_prepare_testable_organiser_invitation(uuid,uuid,text,text,boolean) from public,anon;
grant execute on function public.ges_prepare_testable_organiser_invitation(uuid,uuid,text,text,boolean) to authenticated;
