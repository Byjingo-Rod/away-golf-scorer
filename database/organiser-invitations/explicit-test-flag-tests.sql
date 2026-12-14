begin;
do $$
declare owner_id uuid;user_id uuid;email text;request_id uuid:=gen_random_uuid();r jsonb;again jsonb;counter_before bigint;
begin
 select i.owner_id,i.user_id,u.email into owner_id,user_id,email from ges_private.customer_invitation_requests i join auth.users u on u.id=i.user_id order by i.created_at desc limit 1;
 if owner_id is null then raise exception 'Verified invitation fixture required';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 select next_no into counter_before from ges_private.customer_counter where singleton;
 r:=public.ges_prepare_testable_organiser_invitation(request_id,user_id,email,'Synthetic Customer',true);
 if r->>'customer_no' is not null or r->>'is_test_customer'<>'true' then raise exception 'Test invitation received a number';end if;
 if (select next_no from ges_private.customer_counter where singleton)<>counter_before then raise exception 'Test consumed a number';end if;
 again:=public.ges_prepare_testable_organiser_invitation(request_id,user_id,email,'Synthetic Customer',true);
 if again->>'id'<>r->>'id' then raise exception 'Retry created another customer';end if;
 begin perform public.ges_prepare_testable_organiser_invitation(request_id,user_id,email,'Synthetic Customer',false);raise exception 'FAIL changed classification accepted';exception when others then if sqlerrm='FAIL changed classification accepted' then raise;end if;end;
 update public.ges_groups set name='A Group Name Without Prefix',group_name_pending=false where id=(r->>'id')::uuid;
 if not (select is_test_customer and customer_no is null from public.ges_groups where id=(r->>'id')::uuid) then raise exception 'Test status lost after naming group';end if;
 r:=public.ges_prepare_testable_organiser_invitation(gen_random_uuid(),user_id,email,'Synthetic Normal Customer',false);
 if r->>'customer_no' is null or r->>'is_test_customer'<>'false' then raise exception 'Normal invitation not numbered';end if;
 perform set_config('request.jwt.claim.sub',user_id::text,true);
 begin perform public.ges_prepare_testable_organiser_invitation(gen_random_uuid(),user_id,email,'Unauthorised',true);raise exception 'FAIL non-owner allowed';exception when insufficient_privilege then null;end;
end $$;
rollback;
