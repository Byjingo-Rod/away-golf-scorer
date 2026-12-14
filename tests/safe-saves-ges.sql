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
declare seed ges_private.live_events;draft public.ges_events;e uuid=gen_random_uuid();d uuid=gen_random_uuid();owner_id uuid;tok uuid=gen_random_uuid();data jsonb;res jsonb;rev bigint;conf jsonb;base_plan jsonb;local_plan jsonb;remote_plan jsonb;draft_rev bigint;
begin
 select * into seed from ges_private.live_events limit 1;if not found then raise exception 'No live fixture';end if;
 select * into draft from public.ges_events where id=seed.draft_id;draft.id=d;insert into public.ges_events select draft.*;
 select user_id into owner_id from public.ges_owners limit 1;
 seed.id=e;seed.draft_id=d;seed.join_code=upper(substr(replace(e::text,'-',''),1,6));seed.event_data='{"event":{"name":"Safe save rollback fixture","days":1,"status":"planned","locked":true,"groupSetup":{"day1":{"groups":[["fixture-a","fixture-b"]]}},"competitions":[]},"players":[],"courses":[]}';seed.status='locked';seed.revision=1;insert into ges_private.live_events select seed.*;
 insert into ges_private.live_players(event_id,player_id,display_name,token) values(e,'fixture-a','A',tok),(e,'fixture-b','B',null);
 perform set_config('request.jwt.claim.sub','',true);
 data='{"1":{"self":{"gross":4,"playerId":"fixture-a"},"official":{"gross":5,"playerId":"fixture-b"}}}';
 res=ges_private.live_call('save_score',jsonb_build_object('event_id',e,'day',1,'player_id','fixture-a','token',tok,'score_data',data,'expected_revision',null));rev=(res->>'revision')::bigint;
 data=jsonb_set(data,'{1,self,gross}','5');res=ges_private.live_call('save_score',jsonb_build_object('event_id',e,'day',1,'player_id','fixture-a','token',tok,'score_data',data,'expected_revision',rev));rev=(res->>'revision')::bigint;
 begin perform ges_private.live_call('save_score',jsonb_build_object('event_id',e,'day',1,'player_id','fixture-a','token',tok,'score_data',data,'expected_revision',rev-1));raise exception 'Stale write accepted';exception when serialization_failure then null;end;
 begin perform ges_private.live_call('save_score',jsonb_build_object('event_id',e,'day',1,'player_id','fixture-a','token',tok,'score_data',jsonb_set(data,'{1,official,playerId}','"other"'),'expected_revision',rev));raise exception 'Wrong marker accepted';exception when insufficient_privilege then null;end;
 update ges_private.live_events set event_data=jsonb_set(event_data,'{event,status}','"complete"') where id=e;
 begin perform ges_private.live_call('save_score',jsonb_build_object('event_id',e,'day',1,'player_id','fixture-a','token',tok,'score_data',jsonb_set(data,'{1,self,gross}','6'),'expected_revision',rev));raise exception 'Closed card changed';exception when insufficient_privilege then null;end;
 begin perform ges_private.live_call('correct_score',jsonb_build_object('event_id',e,'day',1,'player_id','fixture-a','token',tok,'score_data',data,'expected_revision',rev,'reason','Fake organiser'));raise exception 'Player correction accepted';exception when insufficient_privilege then null;end;
 perform set_config('request.jwt.claim.sub',owner_id::text,true);
 data=jsonb_set(data,'{1,self,gross}','6');res=ges_private.live_call('correct_score',jsonb_build_object('event_id',e,'day',1,'player_id','fixture-a','score_data',data,'expected_revision',rev,'reason','Emergency Recovery rollback test'));rev=(res->>'revision')::bigint;
 if not exists(select 1 from golf_safe_private.corrections where event_id=e) then raise exception 'Correction audit missing';end if;
 begin perform ges_private.live_call('update',jsonb_build_object('event_id',e,'payload',draft.planning_data,'expected_revision',-1));raise exception 'Stale plan accepted';exception when others then if sqlerrm='Stale plan accepted' then raise;end if;end;
 conf=ges_private.live_call('safe_retain',jsonb_build_object('event_id',e,'kind','score','day',1,'player_id','fixture-a','base',jsonb_set(data,'{1,self,gross}','4'),'local',jsonb_set(data,'{1,self,gross}','7'),'remote',data,'revision',rev));
 res=ges_private.live_call('safe_resolve',jsonb_build_object('id',conf->>'id','choices','[{"path":["1","self","gross"],"choice":"local"}]'::jsonb));
 if res->'data'->'1'->'self'->>'gross'<>'7' then raise exception 'Conflict resolution failed';end if;
 select planning_data,revision into base_plan,draft_rev from public.ges_events where id=d;
 local_plan=jsonb_set(base_plan,'{event,name}',to_jsonb('Incoming draft change'::text));
 remote_plan=jsonb_set(base_plan,'{event,name}',to_jsonb('Online draft change'::text));
 draft_rev=public.ges_save_event(d,draft_rev,'Online draft change',(remote_plan->'event'->>'date')::date,(remote_plan->'event'->>'fieldSize')::integer,remote_plan);
 select planning_data into remote_plan from public.ges_events where id=d;
 begin perform public.ges_save_event(d,draft_rev-1,'Stale',(remote_plan->'event'->>'date')::date,(remote_plan->'event'->>'fieldSize')::integer,remote_plan);raise exception 'Stale draft accepted';exception when serialization_failure then null;end;
 conf=public.golf_safe_draft_control('retain',jsonb_build_object('event_id',d,'kind','draft','base',base_plan,'local',local_plan,'remote',remote_plan,'revision',draft_rev));
 res=public.golf_safe_draft_control('resolve',jsonb_build_object('id',conf->>'id','choices','[{"path":["event","name"],"choice":"local"}]'::jsonb));
 if res->'data'->'event'->>'name'<>'Incoming draft change' then raise exception 'Draft conflict resolution failed';end if;
 if (select planning_data->'courseSnapshots' from public.ges_events where id=d) is distinct from remote_plan->'courseSnapshots' then raise exception 'Draft snapshot changed during save';end if;

end;$$;
select 'GES: atomic stale scores, marker validation, completion protection, audited recovery, draft conflict review and course snapshot preservation passed' as result;
