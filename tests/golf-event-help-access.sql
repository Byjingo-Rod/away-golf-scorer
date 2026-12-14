begin;
do $$ declare oid uuid; a uuid=gen_random_uuid();b uuid=gen_random_uuid();ga uuid;gb uuid;ea uuid;eb uuid;
begin
 select user_id into oid from public.ges_owners limit 1;
 insert into auth.users(id,email,email_confirmed_at,is_anonymous) values(a,a::text||'@example.invalid',now(),false),(b,b::text||'@example.invalid',now(),false);
 insert into public.ges_groups(name,setup_status,golfer_count) values('Help fixture A','active',4) returning id into ga;
 insert into public.ges_groups(name,setup_status,golfer_count) values('Help fixture B','active',4) returning id into gb;
 insert into public.ges_organisers(group_id,user_id,approved_by) values(ga,a,oid),(gb,b,oid);
 perform set_config('request.jwt.claim.sub',oid::text,true);
 ea=public.ges_create_event(ga,'Help event A',current_date,4);eb=public.ges_create_event(gb,'Help event B',current_date,4);
 perform set_config('test.owner',oid::text,true);perform set_config('test.a',a::text,true);perform set_config('test.b',b::text,true);perform set_config('test.ea',ea::text,true);perform set_config('test.eb',eb::text,true);
end $$;
set local role authenticated;
select set_config('request.jwt.claim.sub',current_setting('test.a'),true);
do $$ declare rid uuid; begin
 rid=public.ges_request_help(current_setting('test.ea')::uuid,'Help with seven-day competitions','{"event":{"name":"unsaved device entries"}}');
 perform set_config('test.request',rid::text,true);
 if not exists(select 1 from public.ges_help_requests where id=rid and device_snapshot->'event'->>'name'='unsaved device entries') then raise exception 'Snapshot absent';end if;
 begin perform public.ges_request_help(current_setting('test.eb')::uuid,'Wrong customer');raise exception 'Cross-customer request allowed';exception when insufficient_privilege then null;end;
 begin perform public.ges_update_help(rid,'resolved','I resolved myself');raise exception 'Organiser resolution allowed';exception when insufficient_privilege then null;end;
 begin update public.ges_help_requests set group_id=(select group_id from public.ges_events where id=current_setting('test.ea')::uuid) where id=rid;raise exception 'Direct update allowed';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub',current_setting('test.b'),true);
do $$ begin
 if exists(select 1 from public.ges_help_requests where id=current_setting('test.request')::uuid) then raise exception 'Other customer read request';end if;
 begin perform public.ges_update_help(current_setting('test.request')::uuid,'cancelled');raise exception 'Other customer cancelled';exception when insufficient_privilege then null;end;
end $$;
select set_config('request.jwt.claim.sub',current_setting('test.owner'),true);
select public.ges_update_help(current_setting('test.request')::uuid,'assisting');
select public.ges_update_help(current_setting('test.request')::uuid,'resolved','Corrected the competition settings');
select set_config('request.jwt.claim.sub',current_setting('test.a'),true);
do $$ declare rid uuid; begin
 if not exists(select 1 from public.ges_help_requests where id=current_setting('test.request')::uuid and status='resolved' and resolution='Corrected the competition settings') then raise exception 'Owner response not visible';end if;
 rid=public.ges_request_help(current_setting('test.ea')::uuid,'Another help request');perform public.ges_update_help(rid,'cancelled');
end $$;
set local role anon;
do $$ begin begin perform public.ges_request_help(current_setting('test.ea')::uuid,'Anonymous request');raise exception 'Anon request allowed';exception when insufficient_privilege then null;end;end $$;
reset role;
select 'Passed: event-scoped requests, immutable snapshots, customer isolation, direct-write denial, owner assistance/resolution, customer response/cancellation and anonymous denial' result;
rollback;
