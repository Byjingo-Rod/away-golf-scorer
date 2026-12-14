begin;
do $$
declare owner_id uuid;user_id uuid;email text;r jsonb;gid uuid;rev bigint;cid text:='synthetic-retired-'||gen_random_uuid()::text;
begin
 select i.owner_id,i.user_id,u.email into owner_id,user_id,email from ges_private.customer_invitation_requests i join auth.users u on u.id=i.user_id order by i.created_at desc limit 1;
 if owner_id is null then raise exception 'Verified invitation fixture required';end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 insert into public.ges_courses(id,name,details) values(cid,'Synthetic retired course',jsonb_build_object('name','Synthetic retired course','available',false));
 if not exists(select 1 from jsonb_array_elements(public.golf_master_catalogue()) c where c->>'id'=cid) then raise exception 'Owner maintenance access lost';end if;
 r:=public.ges_prepare_testable_organiser_invitation(gen_random_uuid(),user_id,email,'Synthetic unavailable course trial',true);gid=(r->>'id')::uuid;
 select setup_revision into rev from public.ges_groups where id=gid;
 perform set_config('request.jwt.claim.sub',user_id::text,true);
 if exists(select 1 from jsonb_array_elements(public.golf_master_catalogue()) c where c->>'id'=cid) then raise exception 'Inactive course exposed to new customer';end if;
 begin perform public.ges_submit_named_setup(gid,rev,'Synthetic Requested Group',20,array[cid],'','[]'::jsonb);raise exception 'FAIL inactive course accepted';exception when others then if sqlerrm='FAIL inactive course accepted' or position('no longer available' in sqlerrm)=0 then raise;end if;end;
 if (select setup_status from public.ges_groups where id=gid)<>'awaiting_setup' then raise exception 'Rejected submission changed setup';end if;
 -- Existing requested access remains available for historic/approved records.
 update public.ges_groups set requested_course_ids=array[cid],group_name_pending=false where id=gid;
 perform public.ges_submit_setup(gid,rev,20,array[cid],'');
 if (select requested_course_ids from public.ges_groups where id=gid)<>array[cid] then raise exception 'Existing access changed';end if;
end $$;
rollback;
