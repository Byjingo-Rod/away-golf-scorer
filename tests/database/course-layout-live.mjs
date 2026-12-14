import assert from 'node:assert/strict';
import {randomUUID as uid} from 'node:crypto';
import {openTestDatabase} from './harness.mjs';
const {db}=await openTestDatabase(true);let checks=0;
const run=(s,p=[])=>db.query(s,p),value=async(s,p=[])=>Object.values((await run(s,p)).rows[0])[0];
async function role(r,user=''){await db.exec('reset role;set role '+r);await run("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[user,r]);}
const live=(a,p)=>value('select public.ges_live($1,$2)',[a,JSON.stringify(p)]);
async function denied(a,p,codes=['42501','P0001','22023']){await assert.rejects(()=>live(a,p),e=>{assert(codes.includes(e.code),e.message);return true;});checks++;}
try{
 const owner=uid(),org=uid(),group=uid(),ids=Array.from({length:4},uid);
 for(const [id,name] of [[owner,'owner'],[org,'organiser']])await run('insert into auth.users(id,email,email_confirmed_at)values($1,$2,now())',[id,name+'@example.invalid']);
 await run('insert into public.ges_owners(user_id)values($1)',[owner]);
 const card={par:Array(18).fill(4),index:Array.from({length:18},(_,i)=>(i+1)+'/'+(i+19)),metres:Array(18).fill(350)},doc={name:'Acceptance course',country:'Australia',available:true,teeDetails:{middle:{colour:'White',slope:113,scratch:72,par:72}},teeScorecards:{middle:card}};
 await role('service_role');await value('select public.ges_project_master_courses($1)',[JSON.stringify([{id:'acceptance',data:doc,revision:1},{id:'future',data:{...doc,name:'Future course'},revision:1}])]);
 await role('postgres');await run("insert into public.ges_groups(id,name,setup_status,golfer_count,requested_course_ids)values($1,'Acceptance','active',4,array['away-acceptance','away-future'])",[group]);await run('insert into public.ges_organisers(group_id,user_id,approved_by)values($1,$2,$3)',[group,org,owner]);await run('update ges_private.course_requests set legacy_revision=1');
 for(const id of ids)await run("insert into public.ges_players(id,group_id,name,ga)values($1,$2,'Synthetic player',0)",[id,group]);
 const base=()=>({name:'Acceptance',date:'2020-01-01',timeZone:'Australia/Sydney',days:7,fieldSize:4,locked:true,status:'locked',confirmed:ids,competitions:['single'],groupSetup:Object.fromEntries(Array.from({length:7},(_,i)=>['day'+(i+1),{groups:[ids]}])),dailyHandicaps:Object.fromEntries(Array.from({length:7},(_,i)=>['day'+(i+1),Object.fromEntries(ids.map(id=>[id,0]))]))});
 const create=async(method,extra={})=>{
  await role('authenticated',org);const draft=await value("select public.ges_create_event($1,'Acceptance','2020-01-01',4)",[group]),plan={...base(),...extra,scoringMethods:Object.fromEntries(Array.from({length:7},(_,i)=>['day'+(i+1),method]))};for(let d=1;d<=7;d++)plan['course'+d]='away-acceptance';
  const payload={event:plan,players:ids.map(id=>({id,name:'Synthetic player'}))},row=await live('create',{draft_id:draft,payload,player_rows:payload.players});await role('anon');const tokens=[];for(const id of ids)tokens.push((await live('join',{code:row.join_code,player_id:id})).token);return {draft,plan,payload,row,tokens};
 };
 const save=(e,d,i,data,expected=null)=>live('save_score',{event_id:e.row.event_id,token:e.tokens[i],player_id:ids[i],day:d,score_data:data,expected_revision:expected});
 const holes=(i,full=false)=>Object.fromEntries(Array.from({length:18},(_,h)=>[h+1,{self:{playerId:ids[i],gross:6,putts:2},official:{playerId:full?ids[i]:ids[(i+1)%4],gross:full?6:'P',putts:2}}]));

 const e=await create('holeByHole');
 await save(e,1,0,{'1':{self:{playerId:ids[0],gross:4}}});
 await role('authenticated',org);
 const change={out:3,replacement:19,placement:'before',beside:11,indexMode:'inherit',ratingMode:'retain',details:{'men:middle':{par:3,length:''}}};
 const plan=structuredClone(e.plan);plan.courseLayouts={day2:{revision:'layout-one',courseId:'away-acceptance',changes:[change]}};plan.startHoles={day2:[1]};plan.groupSetup.day2.starts=[1];
 let updated=await live('update',{event_id:e.row.event_id,payload:{...e.payload,event:plan},expected_revision:e.row.revision});checks++;
 await role('anon');
 await denied('save_score',{event_id:e.row.event_id,token:e.tokens[0],player_id:ids[0],day:2,score_data:{'10':{self:{playerId:ids[0],gross:3}}}},['PT409']);
 await save(e,2,0,{'10':{self:{playerId:ids[0],gross:3}},_meta:{layoutRevision:'layout-one'}});checks++;
 await role('authenticated',org);const tooLate=structuredClone(plan);tooLate.courseLayouts.day2.revision='layout-two';tooLate.courseLayouts.day2.changes.push({...change,out:14,replacement:14,placement:'keep'});
 await denied('update',{event_id:e.row.event_id,payload:{...e.payload,event:tooLate},expected_revision:updated.revision},['42501']);
 const next=structuredClone(plan);next.courseLayouts.day7={revision:'layout-seven',courseId:'away-acceptance',changes:[{...change,out:14,replacement:14,placement:'keep'}]};
 updated=await live('update',{event_id:e.row.event_id,payload:{...e.payload,event:next},expected_revision:updated.revision});checks++;
 await role('anon');await save(e,7,0,{'14':{self:{playerId:ids[0],gross:3}},_meta:{layoutRevision:'layout-seven'}});checks++;
 // Old, unmodified days retain their normal score protocol.
 await save(e,1,0,{'1':{self:{playerId:ids[0],gross:4}},'2':{self:{playerId:ids[0],gross:4}}},1);checks++;
 await role('postgres');const mathPlan={...next,_scoreAcceptanceCourses:[{...doc,id:'away-acceptance'}]};
 assert(await value('select golf_safe_private.gross_agree($1,$2,7,14,$3,$4)',[JSON.stringify(mathPlan),ids[0],'P','5']));assert.equal(await value('select golf_safe_private.gross_agree($1,$2,7,14,$3,$4)',[JSON.stringify(mathPlan),ids[0],'P','4']),false);checks+=2;
 const unchanged=await value("select details->'teeScorecards'->'middle'->'par' from public.ges_courses where id='away-acceptance'");assert.deepEqual(unchanged,Array(18).fill(4));checks++;
 // Non-stroke activity also freezes a layout, using real score tables.
 for(const [day,record] of [[3,{ambrose:{drivePlayerId:ids[0]}}],[4,{ntp:{confirmedAt:'2026-11-02T00:00:00Z'}}]]){
  await role('postgres');await run('insert into ges_private.live_trip_scores(event_id,day,scorer_player_id,score_data)values($1,$2,$3,$4)',[e.row.event_id,day,ids[0],JSON.stringify({'1':record})]);
  assert.equal(await value('select golf_safe_private.layout_started($1,$2)',[e.row.event_id,day]),true);checks++;
 }
 console.log('Course layout live protocol passed:',checks,'assertions; Day 1 retained, later-day changes, stale phones rejected, valid scores and same-number shortened holes.');
}catch(e){console.error('Layout live failed:',e.message,e.code||'',e.where||'');process.exitCode=1;}finally{await db.close();}
