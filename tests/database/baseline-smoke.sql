begin;
create temp table findings(area text,observation text);
grant select,insert on findings to authenticated;
do $$
declare owner_id uuid=gen_random_uuid();org_a uuid=gen_random_uuid();org_b uuid=gen_random_uuid();ga uuid=gen_random_uuid();gb uuid=gen_random_uuid();draft uuid;eid uuid;eid2 uuid;code text;ids text[]=array[gen_random_uuid()::text,gen_random_uuid()::text,gen_random_uuid()::text,gen_random_uuid()::text];tokens uuid[]='{}';p jsonb;doc jsonb;players jsonb;course jsonb;card jsonb;row jsonb;r jsonb;rev bigint;j integer;target text;rejected boolean;name text;
begin
 insert into auth.users(id,email,email_confirmed_at) values(owner_id,'owner@example.invalid',now()),(org_a,'a@example.invalid',now()),(org_b,'b@example.invalid',now());insert into public.ges_owners(user_id) values(owner_id);
 insert into public.ges_groups(id,name,setup_status,golfer_count) values(ga,'Synthetic A','active',4),(gb,'Synthetic B','active',4);
 insert into public.ges_organisers(group_id,user_id,approved_by,approved_at) values(ga,org_a,owner_id,now()),(gb,org_b,owner_id,now());
 for j in 1..4 loop insert into public.ges_players(id,group_id,name,ga) values(ids[j]::uuid,ga,'Synthetic '||j,0);end loop;
 select jsonb_build_object('name','Synthetic Course','available',true,'teeScorecards',jsonb_build_object('middle',jsonb_build_object('par',jsonb_agg(4),'index',jsonb_agg(i)))) into course from generate_series(1,18)i;
 insert into public.ges_courses(id,name,details) values('away-synthetic','Synthetic Course',course);
 update public.ges_groups set requested_course_ids=array['away-synthetic'] where id=ga;
 insert into ges_private.course_requests(group_id,request_key,requested_name,course_id,legacy_revision) values(ga,'synthetic','Synthetic Course','away-synthetic',1);
 select jsonb_agg(jsonb_build_object('id',id,'name','Synthetic')) into players from unnest(ids)id;
 p=jsonb_build_object('name','Synthetic Lifecycle','days',7,'fieldSize',4,'date','2080-01-01','timeZone','Australia/Sydney','locked',true,'status','locked','competitions','["single"]'::jsonb,'confirmed',to_jsonb(ids),'groupSetup',(select jsonb_object_agg('day'||d,jsonb_build_object('groups',jsonb_build_array(to_jsonb(ids)))) from generate_series(1,7)d));
 for j in 1..7 loop p=p||jsonb_build_object('course'||j,'away-synthetic');end loop;
 doc=jsonb_build_object('event',p,'players',players,'courses',jsonb_build_array(course));
 insert into public.ges_events(group_id,name,event_date,field_size,planning_data) values(ga,'Synthetic Lifecycle','2080-01-01',4,jsonb_build_object('event',p)) returning id into draft;
 perform set_config('role','authenticated',true);perform set_config('request.jwt.claim.sub',org_a::text,true);r=public.ges_live('create',jsonb_build_object('draft_id',draft,'payload',doc,'player_rows',players));eid=(r->>'event_id')::uuid;code=r->>'join_code';
 r=public.ges_live('create',jsonb_build_object('draft_id',draft,'payload',doc,'player_rows',players));eid2=(r->>'event_id')::uuid;if eid2<>eid then raise exception 'Draft identity was not idempotent';end if;
 insert into findings values('Existing strength','Repeated publication of the same draft returns one published event identity');
 perform set_config('request.jwt.claim.sub',org_b::text,true);rejected=false;begin perform public.ges_live('load',jsonb_build_object('event_id',eid));exception when sqlstate '42501' then rejected=true;end;if not rejected then raise exception 'Cross-group organiser read succeeded';end if;
 insert into findings values('Existing strength','An organiser from a second group cannot load the first group event');

end $$;
select * from findings;
rollback;
