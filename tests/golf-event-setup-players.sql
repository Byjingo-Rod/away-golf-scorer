-- Reversible integration checks: no customer data or auth accounts are changed.
begin;
do $$
declare owner_id uuid; outsider uuid=gen_random_uuid(); g uuid; legacy uuid; course_id text; rev bigint; result jsonb; failed boolean; saved_id uuid;
 list jsonb='[{"firstName":"Jane","lastName":"Smith","registration":"0001234567","noOfficialHandicap":false},{"firstName":"Alex","lastName":"Brown","registration":"","noOfficialHandicap":true}]';
begin
 select user_id into owner_id from public.ges_owners limit 1;
 if owner_id is null then raise exception 'No owner available for integration test'; end if;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 select id into course_id from public.ges_courses limit 1;
 insert into public.ges_groups(name) values('TEST temporary player import verification') returning id into g;
 perform public.ges_submit_setup_with_players(g,1,3,array[course_id],'',list);
 if (select requested_players from public.ges_groups where id=g)<>list then raise exception 'Submitted player list not stored'; end if;
 if exists(select 1 from public.ges_players where group_id=g) then raise exception 'Players imported before approval'; end if;
 failed=false;
 begin perform public.ges_activate_group(g,1,array[course_id],false);exception when serialization_failure then failed=true;end;
 if not failed then raise exception 'Stale approval accepted'; end if;
 perform public.ges_activate_group(g,2,array[course_id],false);
 if (select count(*) from public.ges_players where group_id=g)<>2 then raise exception 'Approval failed to populate roster'; end if;
 select id into saved_id from public.ges_players where group_id=g and details->>'registration'='0001234567';
 if saved_id is null then raise exception 'Leading zeros lost'; end if;
 update public.ges_players set ga=12.5,details=details||'{"cellPhone":"0400000000","notes":"Keep these details"}'::jsonb where id=saved_id;
 result=public.ges_import_player_list(g,list);
 if result<>'{"added":0,"existing":2}'::jsonb then raise exception 'Repeated import duplicated players: %',result; end if;
 if not exists(select 1 from public.ges_players where id=saved_id and ga=12.5 and details->>'cellPhone'='0400000000' and details->>'notes'='Keep these details') then raise exception 'Existing details changed'; end if;
 result=public.ges_import_player_list(g,'[{"firstName":"Alex","lastName":"Brown","registration":"0007654321"}]');
 if result->>'added'<>'0' or not exists(select 1 from public.ges_players where group_id=g and name='Alex Brown' and details->>'registration'='0007654321') then raise exception 'Missing ID not safely filled'; end if;
 list=jsonb_set(jsonb_set(list,'{1,registration}','"0007654321"'),'{1,noOfficialHandicap}','false');
 -- One remaining slot: a two-player batch must roll back the first insert too.
 failed=false;
 begin perform public.ges_import_player_list(g,'[{"firstName":"Sam","lastName":"Green","registration":"111"},{"firstName":"Pat","lastName":"White","registration":"222"}]');exception when others then failed=true;end;
 if not failed or (select count(*) from public.ges_players where group_id=g)<>2 then raise exception 'Allowance failure did not roll back entire list'; end if;
 failed=false;
 begin perform public.ges_import_player_list(g,'[{"firstName":"Sam","lastName":"Green","registration":"111"},{"firstName":"Pat","lastName":"White","registration":"1 11"}]');exception when others then failed=true;end;
 if not failed then raise exception 'Duplicate ID accepted'; end if;
 -- Approval also rolls back status and revision when importing exceeds allowance.
 perform public.ges_submit_setup_with_players(g,3,2,array[course_id],'','[{"firstName":"Sam","lastName":"Green","registration":"111"}]');
 failed=false;
 begin perform public.ges_activate_group(g,4,array[course_id],false);exception when others then failed=true;end;
 if not failed or not exists(select 1 from public.ges_groups where id=g and setup_status='pending_review' and setup_revision=4) then raise exception 'Failed approval did not roll back group status'; end if;
 perform public.ges_submit_setup_with_players(g,4,3,array[course_id],'',list);
 perform public.ges_activate_group(g,5,array[course_id],false);
 -- Mandatory explicit choice and mutually exclusive ID/status are enforced online.
 failed=false;
 begin perform public.ges_import_player_list(g,'[{"firstName":"Blank","lastName":"Choice","registration":""}]');exception when others then failed=true;end;
 if not failed then raise exception 'Missing mandatory ID choice accepted'; end if;
 failed=false;
 begin perform public.ges_save_player_details(g,gen_random_uuid(),0,'{"firstName":"Guest","lastName":"Golfer","registration":"123","noOfficialHandicap":true}',null,true);exception when others then failed=true;end;
 if not failed then raise exception 'Conflicting ID and no-official status accepted'; end if;
 result=public.ges_save_player_details(g,gen_random_uuid(),0,'{"firstName":"Guest","lastName":"Golfer","registration":"","noOfficialHandicap":true,"cellPhone":"0400111222","addressDetails":{"suburb":"Sydney"}}',null,true);
 if result->'details'->>'noOfficialHandicap'<>'true' or result->'details'->>'cellPhone'<>'0400111222' then raise exception 'Guest details not retrievable'; end if;
 -- Legacy requests with no names remain approvable.
 insert into public.ges_groups(name) values('TEST temporary legacy request verification') returning id into legacy;
 perform public.ges_submit_setup(legacy,1,2,array[course_id],'');
 perform public.ges_activate_group(legacy,2,array[course_id],false);
 if exists(select 1 from public.ges_players where group_id=legacy) then raise exception 'Legacy activation added players'; end if;
 perform set_config('request.jwt.claim.sub',outsider::text,true);
 failed=false;
 begin perform public.ges_import_player_list(g,list);exception when insufficient_privilege then failed=true;end;
 if not failed then raise exception 'Unauthorised group import allowed'; end if;
 failed=false;
 begin perform public.ges_submit_setup_with_players(g,6,3,array[course_id],'',list);exception when insufficient_privilege then failed=true;end;
 if not failed then raise exception 'Unauthorised setup allowed'; end if;
 if has_function_privilege('anon','public.ges_import_player_list(uuid,jsonb)','EXECUTE') or has_function_privilege('authenticated','ges_private.apply_player_list(uuid,jsonb)','EXECUTE') then raise exception 'Internal import helper exposed'; end if;
 if not has_function_privilege('authenticated','public.ges_submit_setup_with_players(uuid,bigint,integer,text[],text,jsonb)','EXECUTE') then raise exception 'Setup RPC unavailable to authenticated users'; end if;
end; $$;
select 'Passed: staged submission, approval import, leading zeros, duplicate detection, detail preservation, ID completion, atomic allowance rollback, stale review, legacy approval, access denial and RPC privileges. All fixtures rolled back.' as verification;
rollback;
