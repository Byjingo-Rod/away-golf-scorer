do $$
declare m jsonb;
begin
 m=golf_safe_private.merge_value('{"a":1,"b":1}', '{"a":2,"b":1}', '{"a":1,"b":3}');
 if m->'data'<>'{"a":2,"b":3}' then raise exception 'Independent merge failed';end if;
 m=golf_safe_private.merge_value('{"a":1}', '{}', '{"a":2}', '[{"path":["a"],"choice":"local"}]');
 if m->'data'<>'{}' then raise exception 'Chosen deletion failed';end if;
 begin perform golf_safe_private.validate_score('{"19":{}}','{"days":1}', 'a',1,true);raise exception 'Bad hole accepted';exception when others then if sqlerrm='Bad hole accepted' then raise;end if;end;
 begin perform golf_safe_private.validate_score('{"1":{"self":{"gross":31}}}','{"days":1}', 'a',1,true);raise exception 'Bad gross accepted';exception when others then if sqlerrm='Bad gross accepted' then raise;end if;end;
end;$$;
do $$
declare seed public.away_events;e uuid=gen_random_uuid();owner_id uuid;member_id uuid;data jsonb;res jsonb;rev bigint;conf jsonb;
begin
 select * into seed from public.away_events limit 1;if not found then raise exception 'No event fixture';end if;
 owner_id=seed.organiser_id;select id into member_id from auth.users where id<>owner_id limit 1;if member_id is null then raise exception 'No member fixture';end if;
 seed.id=e;seed.join_code=upper(substr(replace(e::text,'-',''),1,6));seed.event_data='{"event":{"name":"Safe save rollback fixture","days":1,"status":"planned","locked":true,"groupSetup":{"day1":{"groups":[["fixture-a","fixture-b"]]}},"competitions":[]},"players":[{"id":"fixture-a","name":"A"},{"id":"fixture-b","name":"B"}],"courses":[]}';seed.status='locked';seed.revision=1;
 insert into public.away_events select seed.*;
 insert into public.away_event_players(event_id,player_id,display_name,member_user_id) values(e,'fixture-a','A',member_id),(e,'fixture-b','B',null);
 perform set_config('request.jwt.claim.sub',member_id::text,true);
 data='{"1":{"self":{"gross":4,"playerId":"fixture-a"},"official":{"gross":5,"playerId":"fixture-b"}}}';
 res=public.golf_safe_away_save('score',e,1,'fixture-a',data,null,false,null,null);rev=(res->>'revision')::bigint;
 data=jsonb_set(data,'{1,self,gross}','5');res=public.golf_safe_away_save('score',e,1,'fixture-a',data,rev,false,null,null);rev=(res->>'revision')::bigint;
 begin perform public.golf_safe_away_save('score',e,1,'fixture-a',data,rev-1,false,null,null);raise exception 'Stale write accepted';exception when serialization_failure then null;end;
 begin perform public.golf_safe_away_save('score',e,1,'fixture-a',jsonb_set(data,'{1,official,playerId}','"other"'),rev,false,null,null);raise exception 'Wrong marker accepted';exception when insufficient_privilege then null;end;
 begin perform public.golf_safe_away_save('score',e,1,'fixture-a',data||'{"_meta":{"finalisedAt":"2026-10-12"}}',rev,false,null,null);raise exception 'Incomplete finalisation accepted';exception when others then if sqlerrm='Incomplete finalisation accepted' then raise;end if;end;
 update public.away_events set event_data=jsonb_set(event_data,'{event,status}','"complete"') where id=e;
 begin perform public.golf_safe_away_save('score',e,1,'fixture-a',jsonb_set(data,'{1,self,gross}','6'),rev,false,null,null);raise exception 'Closed card changed';exception when insufficient_privilege then null;end;
 begin perform public.golf_safe_away_save('score',e,1,'fixture-a',jsonb_set(data,'{1,self,gross}','6'),rev,true,'Fake organiser',null);raise exception 'Player correction accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 data=jsonb_set(data,'{1,self,gross}','6');res=public.golf_safe_away_save('score',e,1,'fixture-a',data,rev,true,'Emergency Recovery rollback test',null);rev=(res->>'revision')::bigint;
 if not exists(select 1 from golf_safe_private.corrections where event_id=e) then raise exception 'Correction audit missing';end if;
 select revision into rev from public.away_events where id=e;
 begin perform public.golf_safe_away_save('event',e,null,null,seed.event_data,rev-1,false,null,'locked');raise exception 'Stale plan accepted';exception when serialization_failure then null;end;
 conf=public.golf_safe_control('retain',jsonb_build_object('event_id',e,'kind','score','day',1,'player_id','fixture-a','base',jsonb_set(data,'{1,self,gross}','4'),'local',jsonb_set(data,'{1,self,gross}','7'),'remote',data,'revision',(select revision from public.away_round_scores where event_id=e and day=1 and scorer_player_id='fixture-a')));
 res=public.golf_safe_control('resolve',jsonb_build_object('id',conf->>'id','choices','[{"path":["1","self","gross"],"choice":"local"}]'::jsonb));
 if res->'data'->'1'->'self'->>'gross'<>'7' then raise exception 'Conflict resolution failed';end if;
 if has_table_privilege('authenticated','public.away_round_scores','UPDATE') or has_table_privilege('authenticated','public.away_events','UPDATE') then raise exception 'Unsafe direct writes remain';end if;
end;$$;
select 'Away: atomic stale score/plan rejection, marker validation, completion protection, audited recovery and conflict resolution passed' as result;
