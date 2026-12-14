import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openTestDatabase} from './harness.mjs';
const {db}=await openTestDatabase(true,async db=>{
 await db.exec(`insert into golf_catalogue_private.conflicts(id,course_id,local_hash,incoming) values(gen_random_uuid(),'retired-course','old-hash','{"name":"Preserved old card"}');
 insert into golf_catalogue_private.outbox(course_id,payload) values('retired-course','{"historical":true}');`);
}),uid=()=>randomUUID();
let checked=0;
const run=(sql,args=[])=>db.query(sql,args);
const scalar=async(sql,args=[])=>Object.values((await run(sql,args)).rows[0])[0];
async function identity(role,user=null){await db.exec('reset role;set role '+role);await run("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[user||'',role]);}
async function deny(sql,args=[],codes=['42501']){await assert.rejects(()=>run(sql,args),e=>{assert(codes.includes(e.code),e.message+' ['+e.code+']');return true;});checked++;}
const live=(action,args)=>scalar('select public.ges_live($1,$2)',[action,JSON.stringify(args)]);
const denyLive=(action,args,codes=['42501'])=>deny('select public.ges_live($1,$2)',[action,JSON.stringify(args)],codes);
try{
 const owner=uid(),a=uid(),b=uid(),pending=uid(),stranger=uid(),unverified=uid(),anonymous=uid(),ga=uid(),gb=uid(),gp=uid();
 const pa=Array.from({length:4},uid),pb=Array.from({length:4},uid);
 for(const [id,email,confirmed,isAnon] of [[owner,'owner',true,false],[a,'a',true,false],[b,'b',true,false],[pending,'pending',true,false],[stranger,'stranger',true,false],[unverified,'unverified',false,false],[anonymous,'anonymous',true,true]])await run('insert into auth.users(id,email,email_confirmed_at,is_anonymous) values($1,$2,$3,$4)',[id,email+'@example.invalid',confirmed?'2026-01-01':null,isAnon]);
 await run('insert into public.ges_owners(user_id) values($1)',[owner]);
 const card={par:Array(18).fill(4),index:Array.from({length:18},(_,i)=>i+1),metres:Array(18).fill(350)};
 const course=name=>({name,country:'Australia',available:true,teeDetails:{middle:{name:'Middle',colour:'White',slope:113,scratch:72,par:72}},teeScorecards:{middle:card}});
 const docA=course('Course A'),docB=course('Course B'),rows=[{id:'synthetic-a',revision:8,data:docA},{id:'ges-synthetic-b',revision:5,data:docB}];
 await identity('service_role');const projected=await scalar('select public.ges_project_master_courses($1)',[JSON.stringify(rows)]);assert.equal(projected[0].reference_revision,1);checked++;
 await identity('postgres');
 for(const [id,name,status,cid] of [[ga,'Group A','active','away-synthetic-a'],[gb,'Group B','active','synthetic-b'],[gp,'Pending','awaiting_setup','away-synthetic-a']])await run('insert into public.ges_groups(id,name,setup_status,golfer_count,requested_course_ids) values($1,$2,$3,4,$4)',[id,name,status,[cid]]);
 for(const [group,user] of [[ga,a],[gb,b],[gp,pending],[ga,unverified],[ga,anonymous]])await run('insert into public.ges_organisers(group_id,user_id,approved_by) values($1,$2,$3)',[group,user,owner]);
 await run('update ges_private.course_requests set legacy_revision=1');
 for(const [group,ids] of [[ga,pa],[gb,pb]])for(let i=0;i<ids.length;i++)await run('insert into public.ges_players(id,group_id,name,ga,details) values($1,$2,$3,0,$4)',[ids[i],group,'Player '+i,JSON.stringify({phone:'private-phone',notes:'private-roster-note',registration:'private-golf-id'})]);
 const create=async(group,ids,cid,organiser)=>{
  await identity('authenticated',organiser);
  const draft=await scalar("select public.ges_create_event($1,'Security rehearsal','2026-01-01',4)",[group]);
  const plan={name:'Security rehearsal',date:'2026-01-01',days:7,fieldSize:4,locked:true,status:'locked',confirmed:ids,competitions:['single'],groupSetup:Object.fromEntries(Array.from({length:7},(_,i)=>['day'+(i+1),{groups:[ids]}]))};for(let d=1;d<=7;d++)plan['course'+d]=cid;
  const payload={event:plan,players:ids.map(id=>({id,name:'Ignored client name'}))};
  const event=await live('create',{draft_id:draft,payload,player_rows:payload.players});
  return {draft,event,payload};
 };
 const A=await create(ga,pa,'away-synthetic-a',a),B=await create(gb,pb,'synthetic-b',b);
 // Actual RLS requests as each API role, not owner-only function simulations.
 await identity('authenticated',a);
 assert.deepEqual((await run('select id from public.ges_groups order by id')).rows.map(r=>r.id),[ga]);checked++;
 assert.equal((await run('select count(*)::int n from public.ges_events')).rows[0].n,1);checked++;
 assert.equal((await run('select count(*)::int n from public.ges_players')).rows[0].n,4);checked++;
 assert.equal((await run("select count(*)::int n from public.ges_courses where id='synthetic-b'")).rows[0].n,0);checked++;
 await denyLive('load',{event_id:B.event.event_id});
 await denyLive('update',{event_id:B.event.event_id,payload:B.payload,expected_revision:1});
 await deny('select public.ges_save_event($1,1,\'Changed\',\'2026-01-01\',4,\'{}\')',[B.draft]);
 await deny('select public.ges_set_group_enabled($1,false)',[gb]);
 await deny('select public.ges_request_help($1,\'Wrong customer\',\'{}\')',[B.draft]);
 await deny('select public.ges_project_master_courses($1)',[JSON.stringify(rows)]);
 await deny('select ges_private.project_master_courses($1)',[JSON.stringify(rows)]);
 await deny('select golf_master_private.write_course(\'x\',\'{}\',null,\'forged-owner\',true,false)');
 await deny('select golf_safe_private.control(\'list\',\'{}\',true,true)');
 const scope=await scalar('select public.ges_course_master_identity()');assert.deepEqual(scope.courseIds,['away-synthetic-a']);assert.equal(scope.owner,false);checked++;
 const help=await scalar("select public.ges_request_help($1,'Please assist this event','{}')",[A.draft]);checked++;
 await identity('authenticated',b);assert.equal((await run('select count(*)::int n from public.ges_help_requests')).rows[0].n,0);checked++;
 await deny("select public.ges_update_help($1,'cancelled','')",[help]);
 await identity('authenticated',owner);await run("select public.ges_update_help($1,'assisting','Owner assistance')",[help]);assert.equal((await run('select count(*)::int n from public.ges_help_requests')).rows[0].n,1);checked++;
 await identity('authenticated',stranger);assert.equal((await scalar('select public.ges_course_master_identity()')).discovery,false);await deny('select public.golf_master_catalogue()');checked++;
 await identity('authenticated',owner);
 // Invitations are idempotent and cannot be replayed into another group.
 const request=uid(),invite=await scalar("select public.ges_prepare_customer_invitation($1,$2,'stranger@example.invalid',$3,'ignored')",[request,stranger,ga]);
 assert.equal(invite.id,ga);assert.equal((await scalar("select public.ges_prepare_customer_invitation($1,$2,'stranger@example.invalid',$3,'ignored')",[request,stranger,ga])).id,ga);checked++;
 await deny("select public.ges_prepare_customer_invitation($1,$2,'stranger@example.invalid',$3,'ignored')",[request,stranger,gb]);
 await deny("select public.ges_prepare_customer_invitation($1,$2,'wrong@example.invalid',$3,'ignored')",[uid(),stranger,ga],['P0001']);
 await identity('authenticated',b);await deny("select public.ges_prepare_customer_invitation($1,$2,'stranger@example.invalid',$3,'ignored')",[uid(),stranger,gb]);
 // Pending accounts get names, never full unapproved scorecards.
 await identity('authenticated',pending);const catalogue=await scalar('select public.golf_master_catalogue()');assert.equal(catalogue.length,2);assert(!JSON.stringify(catalogue).includes('teeScorecards'));assert.equal((await scalar('select public.ges_course_master_identity()')).editor,false);checked++;
 await denyLive('create',{draft_id:A.draft,payload:A.payload});
 // An expired identity or user-editable metadata cannot manufacture ownership.
 for(const user of [unverified,anonymous,null]){await identity('authenticated',user);await run("select set_config('request.jwt.claims',$1,false)",[JSON.stringify({user_metadata:{owner:true,role:'service_role'}})]);assert.equal(await scalar('select public.ges_is_owner()'),false);await denyLive('load',{event_id:A.event.event_id});}
 // Bearer connections: own card only; spectators never inherit organiser rights.
 await identity('anon');const joinA=await live('join',{code:A.event.join_code,player_id:pa[0]}),joinB=await live('join',{code:B.event.join_code,player_id:pb[0]}),spectator=await live('spectate',{code:A.event.join_code});
 const bundle=await live('load',{event_id:A.event.event_id,token:joinA.token});assert(!JSON.stringify(bundle).includes(joinA.token));assert(!JSON.stringify(bundle).includes('private-roster'));assert(!JSON.stringify(bundle).includes('private-phone'));checked++;
 await denyLive('load',{event_id:A.event.event_id,token:joinB.token});
 await denyLive('load',{event_id:A.event.event_id,token:uid(),owner:true});
 const scores={1:{self:{playerId:pa[0],gross:4},official:{playerId:pa[1],gross:4}}};
 for(const day of [1,2,3,7]){await live('save_score',{event_id:A.event.event_id,token:joinA.token,day,player_id:pa[0],score_data:scores,expected_revision:null});checked++;}
 await denyLive('save_score',{event_id:A.event.event_id,token:joinA.token,day:4,player_id:pa[1],score_data:scores});
 await denyLive('correct_score',{event_id:A.event.event_id,token:joinA.token,day:1,player_id:pa[0],score_data:scores,reason:'Forged correction'});
 for(const action of ['save_score','correct_score','release','archive','safe_list'])await denyLive(action,{event_id:A.event.event_id,token:spectator.token,day:1,player_id:pa[0],score_data:scores,reason:'Forged role',organiser:true});
 await live('load',{event_id:A.event.event_id,token:spectator.token});checked++;
 const retained=await live('safe_retain',{event_id:A.event.event_id,token:joinA.token,kind:'score',day:1,player_id:pa[0],base:{},local:{1:{self:{gross:5}}},remote:scores,revision:1});checked++;
 await identity('authenticated',b);await denyLive('safe_resolve',{event_id:B.event.event_id,id:retained.id,choices:{}});
 await identity('anon');await denyLive('safe_status',{event_id:A.event.event_id,token:joinB.token,id:retained.id});
 // Request sizes are checked on server entry points.
 await denyLive('load',{padding:'x'.repeat(4700000)},['22023']);
 await denyLive('invitation',{code:'not-a-valid-code'},['22023']);
 await denyLive('save_score',{event_id:A.event.event_id,token:joinA.token,day:4,player_id:pa[0],score_data:{padding:'x'.repeat(121000)}},['P0001']);
 // Organiser suspension removes privileges; group suspension removes all tokens.
 await identity('authenticated',owner);await run('select public.ges_set_organiser_enabled($1,$2,false)',[ga,a]);
 await identity('authenticated',a);await denyLive('load',{event_id:A.event.event_id});assert.equal((await scalar('select public.ges_course_master_identity()')).editor,false);checked++;
 await identity('authenticated',owner);await run('select public.ges_set_organiser_enabled($1,$2,true)',[ga,a]);await run('select public.ges_set_group_enabled($1,false)',[ga]);
 await identity('anon');for(const token of [joinA.token,spectator.token])await denyLive('load',{event_id:A.event.event_id,token});await denyLive('join',{code:A.event.join_code,player_id:pa[1]});await denyLive('spectate',{code:A.event.join_code});
 await identity('authenticated',owner);await run('select public.ges_set_group_enabled($1,true)',[ga]);await denyLive('release',{event_id:A.event.event_id,player_id:pa[0]});await live('safe_list',{event_id:A.event.event_id});await live('safe_resolve',{id:retained.id,choices:[{path:['1','self','gross'],choice:'remote'}]});await live('release',{event_id:A.event.event_id,player_id:pa[0]});
 await identity('anon');await denyLive('load',{event_id:A.event.event_id,token:joinA.token});assert.notEqual((await live('join',{code:A.event.join_code,player_id:pa[0]})).token,joinA.token);checked++;
 // Legacy inconsistent archive flags must also fail closed.
 await identity('postgres');await run('update public.ges_groups set archived_at=now(),enabled=true where id=$1',[ga]);
 await identity('authenticated',a);assert.equal((await scalar('select public.ges_course_master_identity()')).discovery,false);await denyLive('load',{event_id:A.event.event_id});checked++;
 await identity('anon');await denyLive('load',{event_id:A.event.event_id,token:spectator.token});
 await identity('postgres');await run('update public.ges_groups set archived_at=null where id=$1',[ga]);
 // No public/legacy path can write a competing master, even with a valid HMAC.
 await identity('postgres');await deny("select golf_master_private.write_course('retired','{}',null,'owner',true,false)",[],['55000']);await deny("select golf_catalogue_private.put_doc('retired','{}')",[],['55000']);await deny("select golf_catalogue_private.receive('{}','signature')",[],['55000']);
 await identity('service_role');await deny("select public.golf_master_away('save','{}',gen_random_uuid(),true)");
 await identity('authenticated',owner);await deny("select public.ges_create_requested_course($1,'missing',1)",[ga],['55000']);
 await deny("select public.ges_refresh_away_course_reference('away-synthetic-a','Forged','{}',8)",[],['PT409']);
 // A reference refresh preserves event snapshots and scope, with distinct master/local revisions.
 await identity('service_role');const changed=structuredClone(rows[0]);changed.revision=9;changed.data.teeScorecards.middle.metres[0]=351;const next=await scalar('select public.ges_project_master_courses($1)',[JSON.stringify([changed])]);assert.equal(next[0].reference_revision,2);checked++;
 await deny('select public.ges_project_master_courses($1)',[JSON.stringify([rows[0]])],['PT409']);
 await identity('authenticated',a);assert.deepEqual((await scalar('select public.ges_course_master_identity()')).courseIds,['away-synthetic-a']);const original=await live('load',{event_id:A.event.event_id});assert.equal(original.event.event_data.courses[0].teeScorecards.middle.metres[0],350);checked++;
 await identity('authenticated',owner);await run("select public.ges_set_master_course_confirmation('away-synthetic-a',9,false)");await identity('authenticated',a);assert.deepEqual((await scalar('select public.ges_course_master_identity()')).courseIds,[]);checked++;
 await identity('authenticated',owner);await run("select public.ges_set_master_course_confirmation('away-synthetic-a',9,true)");
 await identity('authenticated',owner);const archive=await scalar('select public.ges_retired_course_records()');assert.equal(archive.records.length,2);assert(archive.records.some(r=>r.data.incoming?.name==='Preserved old card'));checked++;
 await identity('authenticated',b);await deny('select public.ges_retired_course_records()');
 console.log('Customer/course security matrix passed:',checked,'assertions across actual API roles, two groups, pending/unverified/expired identities, invitations, support, bearer tokens, Days 1/2/3/7, projections and retired writers.');
}catch(e){console.error('Customer security matrix failed:',e.message,e.code||'');process.exitCode=1;}finally{await db.close();}
