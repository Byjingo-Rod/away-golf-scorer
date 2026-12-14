import assert from 'node:assert/strict';
import {randomUUID as uid} from 'node:crypto';
import {openTestDatabase} from './database/harness.mjs';
const {db}=await openTestDatabase(true);
const run=(sql,args=[])=>db.query(sql,args),value=async(sql,args=[])=>Object.values((await run(sql,args)).rows[0])[0];
async function role(name,user=''){await db.exec('reset role;set role '+name);await run("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[user,name]);}
const live=(action,args)=>value('select public.ges_live($1,$2)',[action,JSON.stringify(args)]);
const owner=uid(),organiser=uid(),outsider=uid();
const manage=(event,action,confirmation=event.name,revision=null,kind='event')=>value('select public.ges_manage_record($1,$2,$3,$4,$5)',[kind,kind==='live_event'?event.liveId:event.id,action,revision,confirmation]);
async function setupGroup(test){
 await role('postgres');const group=uid(),players=Array.from({length:4},uid);
 await run("insert into public.ges_groups(id,name,setup_status,golfer_count,requested_course_ids,is_test_customer) values($1,$2,'active',4,array['away-delete-course'],$3)",[group,test?'TEST group':'Genuine group',test]);
 await run('insert into public.ges_organisers(group_id,user_id,approved_by) values($1,$2,$3)',[group,organiser,owner]);
 await run('update ges_private.course_requests set legacy_revision=1 where group_id=$1',[group]);
 for(const id of players)await run("insert into public.ges_players(id,group_id,name,ga)values($1,$2,'Synthetic golfer',0)",[id,group]);
 return {group,players};
}
async function event(g,name){
 await role('authenticated',organiser);
 const id=await value('select public.ges_create_event($1,$2,$3,4)',[g.group,name,'2020-01-01']);
 const plan={name,date:'2020-01-01',timeZone:'Australia/Sydney',days:1,course1:'away-delete-course',fieldSize:4,locked:true,status:'locked',confirmed:g.players,competitions:['single'],groupSetup:{day1:{groups:[g.players]}},dailyHandicaps:{day1:Object.fromEntries(g.players.map(id=>[id,0]))}};
 const payload={event:plan,players:g.players.map(id=>({id,name:'Synthetic golfer'}))};
 const published=await live('create',{draft_id:id,payload,player_rows:payload.players});
 await live('correct_score',{event_id:published.event_id,day:1,player_id:g.players[0],score_data:{1:{self:{playerId:g.players[0],gross:5},official:{playerId:g.players[1],gross:5}}},expected_revision:null,reason:'Synthetic partial score for deletion regression'});
 await live('safe_retain',{event_id:published.event_id,kind:'event',base:payload,local:{...payload,event:{...plan,notes:'Competing draft'}},remote:payload,revision:published.revision});
 await role('postgres');await run("insert into golf_safe_private.conflicts(event_id,kind,local_data,remote_data,actor)values($1,'draft','{}','{}',$2)",[id,organiser]);
 await role('authenticated',organiser);return {id,name,liveId:published.event_id,group:g.group};
}
async function exists(e){await role('postgres');return value('select exists(select 1 from public.ges_events where id=$1) and exists(select 1 from ges_private.live_events where id=$2)',[e.id,e.liveId]);}
try{
 for(const [id,name] of [[owner,'owner'],[organiser,'organiser'],[outsider,'outsider']])await run('insert into auth.users(id,email,email_confirmed_at)values($1,$2,now())',[id,name+'@example.invalid']);
 await run('insert into public.ges_owners(user_id)values($1)',[owner]);
 const card={par:Array(18).fill(4),index:Array.from({length:18},(_,i)=>`${i+1}/${i+19}`),metres:Array(18).fill(350)},data={name:'Deletion course',country:'Australia',available:true,teeDetails:{middle:{colour:'White',slope:113,scratch:72,par:72}},teeScorecards:{middle:card}};
 await role('service_role');await value('select public.ges_project_master_courses($1)',[JSON.stringify([{id:'delete-course',data,revision:1}])]);
 const testGroup=await setupGroup(true),realGroup=await setupGroup(false);
 const e=await event(testGroup,'TEST – Connection Check');
 await assert.rejects(manage(e,'archive'),/review|resolve/i);
 await assert.rejects(manage(e,'delete','Wrong name'),/exact name/);
 const revision=await value('select revision from public.ges_events where id=$1',[e.id]);
 await assert.rejects(manage(e,'delete',e.name,revision-1),x=>x.code==='PT409');
 await role('anon');await assert.rejects(manage(e,'delete'),x=>x.code==='42501');
 await role('authenticated',outsider);await assert.rejects(manage(e,'delete'),x=>x.code==='42501');assert(await exists(e));
 await role('authenticated',organiser);await manage(e,'delete',e.name,revision);assert.equal(await exists(e),false);
 for(const table of ['ges_private.live_scores','golf_safe_private.conflicts','golf_safe_private.corrections'])assert.equal(await value(`select count(*)::int from ${table} where event_id in($1,$2)`,[e.id,e.liveId]),0);
 assert.equal(await value('select count(*)::int from public.ges_players where group_id=$1',[e.group]),4);
 assert.equal(await value('select count(*)::int from ges_private.customer_event_use where event_id=$1',[e.id]),0);
 await assert.rejects(live('load',{event_id:e.liveId}),x=>x.code==='PT410');
 // The explicit TEST rule applies in any group.
 const genuine=await event(realGroup,'TEST – Real customer retained event');await manage(genuine,'delete');assert.equal(await exists(genuine),false);
 // A test group alone cannot discard an ordinary retained event.
 const ordinary=await event(testGroup,'Club championship');await assert.rejects(manage(ordinary,'delete'),/review|resolve/i);assert(await exists(ordinary));
 for(const name of ['TESTING championship','Club TEST','DEMO championship']){const other=await event(testGroup,name);await assert.rejects(manage(other,'delete'),/review|resolve/i);assert(await exists(other));}
 // Published-event entry point obeys the same exact-name rules.
 const direct=await event(testGroup,'TEST – Direct live delete');await manage(direct,'delete',direct.name,null,'live_event');assert.equal(await exists(direct),false);
 // Explicit TEST deletion also removes finished results.
 const awarded=await event(testGroup,'TEST – Awarded results');await role('postgres');await run("update ges_private.live_events set event_data=jsonb_set(event_data,'{event,awardedResults}','{\"finishedAt\":\"2026-11-17T00:00:00Z\"}') where id=$1",[awarded.liveId]);
 await role('authenticated',organiser);await manage(awarded,'delete');assert.equal(await exists(awarded),false);
 const finished=await event(testGroup,'Club awarded championship');await role('postgres');await run("update ges_private.live_events set event_data=jsonb_set(event_data,'{event,awardedResults}','{\"finishedAt\":\"2026-11-17T00:00:00Z\"}') where id=$1",[finished.liveId]);
 await role('authenticated',organiser);await assert.rejects(manage(finished,'delete'),/review|resolve|GOLF_FINISHED/i);assert(await exists(finished));
 console.log('TEST purge passed: drafts, publications, scores, reviews and use history removed; awarded TEST results removable; shared players, genuine events, exact names, revisions and access protected.');
}catch(error){console.error('TEST deletion regression:',error.message,error.code||'',error.where||'');process.exitCode=1;}finally{await db.close();}
