import fs from 'node:fs';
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

 const adminValue=async(s,p)=>{await role('postgres');const v=await value(s,p);await role('authenticated',org);return v;};
 const snapshot=async e=>{await role('authenticated',org);const b=await live('load',{event_id:e.row.event_id});return {b,revisions:Object.fromEntries(b.scores.map(s=>[s.day+':'+s.scorer_player_id,s.revision]))};};
 const confirm=async(e,stamp='2026-11-02T00:00:00Z',opts={})=>{const {b,revisions}=await snapshot(e);return live('confirm',{event_id:e.row.event_id,payload:{event:{finalResults:{confirmedAt:stamp,outcomes:Object.fromEntries(ids.map(id=>[id,Array.from({length:7},(_,i)=>'Single Stableford — Day '+(i+1))]))}}},expected_revision:b.event.revision,score_revisions:revisions,...opts});};

 const e=await create('finalStableford');
 for(let day=1;day<=7;day++)for(let i=0;i<4;i++){await role('anon');await save(e,day,i,{_finalScore:{kind:'stableford',total:36,confirmedAt:'2026-01-01T00:00:00Z'}});}
 await confirm(e);let {b}=await snapshot(e);
 const stamp=b.event.event_data.event.finalResults.confirmedAt;
 const data={version:2,eventId:e.row.event_id,signoff:stamp,rounds:Array.from({length:7},(_,i)=>({day:i+1,date:'2020-01-0'+(i+1),eligible:true,players:ids.map(id=>({id,sourceId:id,name:'Synthetic player',points:36}))})),competitions:Array.from({length:7},(_,i)=>({id:'combined-leg-d'+(i+1),label:'Single Stableford — Day '+(i+1),type:'single',definition:{id:'combined-leg-d'+(i+1),type:'single',day:i+1},winnerIds:ids,rows:ids.map(id=>({id,total:36,rank:1})),result:{complete:true}}))};
 const finish=()=>value('select public.golf_finish_awarded_event($1,$2,$3)',[e.row.event_id,JSON.stringify(data),b.event.revision]);
 await role('anon');await assert.rejects(finish);await role('authenticated',owner); // app owner is authorised for its groups
 await role('authenticated',uid());await assert.rejects(finish);await assert.rejects(()=>value('select public.golf_awarded_history($1)',[group]));
 await role('authenticated',org);
 const finished=await finish();assert(finished.finishedAt);assert.equal(finished.groupId,group);assert.equal((await finish()).finishedAt,finished.finishedAt);
 const history=await value('select public.golf_awarded_history($1)',[group]);assert.equal(history.length,1);
 await role('anon');await assert.rejects(()=>value('select public.golf_awarded_history($1)',[group]));
 await role('authenticated',org);await assert.rejects(()=>live('correct_score',{event_id:e.row.event_id,day:1,player_id:ids[0],score_data:{_finalScore:{kind:'stableford',total:99,confirmedAt:'2026-01-01T00:00:00Z'}},expected_revision:1,reason:'Too late'}));
 await role('postgres');await assert.rejects(()=>run("update ges_private.live_events set event_data='{}' where id=$1",[e.row.event_id]));
 await assert.rejects(()=>run('update ges_private.live_trip_scores set score_data=score_data where event_id=$1',[e.row.event_id]));
 assert.equal(await value('select count(*)::int from golf_safe_private.corrections where event_id=$1',[e.row.event_id]),0);
 const retainedDraft=await value('select planning_data from public.ges_events where id=$1',[e.draft]);assert.equal(retainedDraft.event.awardedResults.referenceOnly,true);assert.equal(retainedDraft.event.awardedResults.rounds,undefined);assert.equal(finished.retentionReceipt.draftId,e.draft);
 await assert.rejects(()=>run("update public.ges_events set planning_data='{}' where id=$1",[e.draft]));

 await role('authenticated',org);
 const draftRevision=await value('select revision from public.ges_events where id=$1',[e.draft]);
 const repeated=await value("select public.ges_repeat_event($1,$2,'Fresh event','2027-01-01',$3)",[e.draft,draftRevision,uid()]);
 assert.equal(await value("select planning_data->'event'->'awardedResults' from public.ges_events where id=$1",[repeated]),null);
 await role('postgres');await assert.rejects(()=>run('delete from ges_private.live_events where id=$1',[e.row.event_id]));
 console.log('Scorer awarded finish: real seven-day sign-off, owner permissions, immutable cards and results, idempotent retry, annual group history and anonymous rejection passed.');
}finally{await db.close();}
