begin;
do $$declare gid uuid;ownerid uuid;begin
 if has_function_privilege('anon','public.ges_push_service(text,jsonb)','EXECUTE') or has_function_privilege('authenticated','public.ges_push_service(text,jsonb)','EXECUTE') then raise exception 'Push service exposed';end if;
 if has_table_privilege('authenticated','ges_private.push_config','SELECT') then raise exception 'Key storage exposed';end if;
 select user_id into ownerid from public.ges_owners limit 1;
 insert into public.ges_groups(name) values('TEST notification verification') returning id into gid;
 update public.ges_groups set setup_status='pending_review',setup_revision=setup_revision+1,organiser_name='TEST notification',submitted_by=ownerid,submitted_at=now() where id=gid;
 if (select count(*) from ges_private.push_jobs where group_id=gid)<>1 then raise exception 'Submission did not queue exactly one alert';end if;
 update public.ges_groups set additional_courses='Owner amended the record',setup_revision=setup_revision+1 where id=gid;
 if (select count(*) from ges_private.push_jobs where group_id=gid)<>1 then raise exception 'Owner edit duplicated alert';end if;
 update public.ges_groups set setup_status='active' where id=gid;
 if (select count(*) from ges_private.push_jobs where group_id=gid)<>1 then raise exception 'Approval incorrectly queued alert';end if;
end $$;
set local role service_role;
do $$declare cfg jsonb;begin cfg=public.ges_push_service('config','{}');if cfg->>'private_key' is null then raise exception 'Service configuration unavailable';end if;end $$;
rollback;
