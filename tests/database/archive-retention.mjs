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
 const confirm=async(e,stamp='2026-11-02T00:00:00Z',opts={})=>{const {b,revisions}=await snapshot(e);return live('confirm',{event_id:e.row.event_id,payload:{event:{finalResults:{confirmedAt:stamp,outcomes:{}}}},expected_revision:b.event.revision,score_revisions:revisions,...opts});};

 const cleanup=(action,args={})=>value('select public.ges_retention_control($1,$2)',[action,JSON.stringify(args)]);
 const manage=(kind,id,action,name=null)=>value('select public.ges_manage_record($1,$2,$3,null,$4)',[kind,id,action,name]);
 const unstarted=await create('holeByHole',{manualScorecards:{day1:{status:'draft',groups:{0:{status:'draft',players:{},playerIds:ids}}}}});await save(unstarted,1,0,{});await role('authenticated',org);await live('archive',{event_id:unstarted.row.event_id});checks++;
 const seed=await create('finalStableford');await save(seed,7,0,{_finalScore:{kind:'stableford',total:0,confirmedAt:'2026-01-01'}});
 await role('authenticated',org);
 for(const fn of [()=>live('archive',{event_id:seed.row.event_id}),()=>manage('event',seed.draft,'archive')]){await assert.rejects(fn,/Confirm the accepted final results/);checks++;}
 await role('authenticated',owner);await assert.rejects(()=>manage('group',group,'archive'),/Confirm the accepted final results/);checks++;await role('authenticated',org);
 await assert.rejects(()=>cleanup('preview'),x=>x.code==='42501');checks++;
 await role('anon');await assert.rejects(()=>cleanup('preview'),x=>x.code==='42501');checks++;
 // Prepare one fully accepted seven-day event; archive via API and management stay consistent.
 const e=await create('finalStableford');for(let d=1;d<=7;d++)for(let i=0;i<4;i++)await save(e,d,i,{_finalScore:{kind:'stableford',total:36,confirmedAt:'2026-01-01'}});await confirm(e);
 await role('authenticated',org);await live('archive',{event_id:e.row.event_id});assert.equal(await value('select status from public.ges_events where id=$1',[e.draft]),'archived');checks++;
 // A phone's late copy is retained after archive and invalidates the final seal.
 await role('anon');const current=(await live('load',{event_id:e.row.event_id,token:e.tokens[0]})).scores.find(s=>s.day===7&&s.scorer_player_id===ids[0]);const incoming=structuredClone(current.score_data);incoming._finalScore.total=37;
 const review=await live('safe_retain',{event_id:e.row.event_id,token:e.tokens[0],kind:'score',day:7,player_id:ids[0],base:current.score_data,local:incoming,remote:current.score_data,revision:current.revision});checks++;
 await role('authenticated',org);assert.equal((await snapshot(e)).b.event.event_data.event.finalResults,undefined);checks++;
 for(const fn of [()=>live('archive',{event_id:e.row.event_id}),()=>manage('event',e.draft,'delete','Acceptance'),()=>live('release',{event_id:e.row.event_id,player_id:ids[0]})]){await assert.rejects(fn,/[Rr]eview|[Rr]esolve/);checks++;}
 const reviews=await live('safe_list',{event_id:e.row.event_id});assert.equal(reviews.length,1);const result=await live('safe_resolve',{id:review.id,choices:[]});assert.equal(result.data._finalScore.total,37);checks++;
 await confirm(e,'2026-11-02T01:00:00Z');assert.equal((await snapshot(e)).b.event.status,'archived');checks++;
 // Server cleanup preview has no writes and never offers final results or audit rows.
 await role('postgres');await run("update golf_safe_private.conflicts set resolved_at=now()-interval '200 days' where id=$1",[review.id]);
 const pendingReview=uid();await run("insert into golf_safe_private.conflicts(id,event_id,kind,day,player_id,local_data,remote_data)values($1,$2,'score',1,$3,'{}','{}')",[pendingReview,seed.row.event_id,ids[0]]);
 const job=uid();await run("insert into ges_private.push_jobs(id,group_id,revision,payload,finished_at)values($1,$2,900,'{\"keep\":true}',now()-interval '200 days')",[job,group]);await run("insert into ges_private.push_deliveries(job_id,endpoint)values($1,'synthetic-endpoint')",[job]);
 const activeJob=uid();await run("insert into ges_private.push_jobs(id,group_id,revision,payload)values($1,$2,901,'{}')",[activeJob,group]);
 const before={reviews:await value('select jsonb_agg(to_jsonb(c) order by id) from golf_safe_private.conflicts c'),jobs:await value('select jsonb_agg(to_jsonb(c) order by id) from ges_private.push_jobs c'),scores:await value('select jsonb_agg(to_jsonb(c) order by event_id,day,scorer_player_id) from ges_private.live_trip_scores c'),audit:await value('select jsonb_agg(to_jsonb(c) order by id) from golf_safe_private.corrections c')};
 await role('authenticated',owner);const preview=await cleanup('preview',{ageDays:180});assert.deepEqual(preview.eligible,{notification:1,review:1});assert(preview.protected.unresolvedReviews>=1);assert.equal(preview.maxRows,25);checks++;
 await assert.rejects(()=>cleanup('execute',{ageDays:180,fingerprint:'stale',confirmation:'CLEAN TEMPORARY DATA'}),x=>x.code==='PT409');checks++;
 await assert.rejects(()=>cleanup('execute',{ageDays:180,fingerprint:preview.fingerprint,confirmation:'wrong'}),x=>x.code==='PT409');checks++;
 const cleaned=await cleanup('execute',{ageDays:180,fingerprint:preview.fingerprint,confirmation:'CLEAN TEMPORARY DATA'});assert.equal(cleaned.changed,2);checks++;
 const backup=await cleanup('backup',{batchId:cleaned.batchId});assert.equal(backup.backup.length,2);checks++;
 await role('postgres');assert.deepEqual(await value('select jsonb_agg(to_jsonb(c) order by event_id,day,scorer_player_id) from ges_private.live_trip_scores c'),before.scores);assert.deepEqual(await value('select jsonb_agg(to_jsonb(c) order by id) from golf_safe_private.corrections c'),before.audit);assert(await value('select exists(select 1 from ges_private.push_jobs where id=$1)',[activeJob]));assert.equal(await value('select count(*)::int from ges_private.push_deliveries where job_id=$1',[job]),0);checks++;
 await role('authenticated',owner);const restored=await cleanup('restore',{batchId:cleaned.batchId});assert.equal(restored.restored,2);assert.equal((await cleanup('restore',{batchId:cleaned.batchId})).alreadyRestored,true);checks++;
 await role('postgres');assert.deepEqual(await value('select jsonb_agg(to_jsonb(c) order by id) from golf_safe_private.conflicts c'),before.reviews);assert.deepEqual(await value('select jsonb_agg(to_jsonb(c) order by id) from ges_private.push_jobs c'),before.jobs);assert.equal(await value('select count(*)::int from ges_private.push_deliveries where job_id=$1',[job]),1);checks++;
 // Bounded batches and expiry require another explicit preview; no scheduled purge exists.
 await role('authenticated',owner);const again=await cleanup('preview',{ageDays:180});const next=await cleanup('execute',{ageDays:180,fingerprint:again.fingerprint,confirmation:'CLEAN TEMPORARY DATA'});
 await role('postgres');await run("update ges_private.cleanup_batches set undo_until=now()-interval '1 day' where id=$1",[next.batchId]);
 await role('authenticated',owner);await assert.rejects(()=>cleanup('restore',{batchId:next.batchId}),/expired/);checks++;
 const expiry=await cleanup('preview',{ageDays:180});assert(expiry.eligible.expiredBackup>=1);checks++;
 // Explicit deletion requires archive first and cleans linked recovery/audit children without touching other events.
 await role('authenticated',org);await manage('event',e.draft,'delete','Acceptance');
 await role('postgres');assert.equal(await value('select count(*)::int from golf_safe_private.conflicts where event_id=$1',[e.row.event_id]),0);assert.equal(await value('select count(*)::int from golf_safe_private.corrections where event_id=$1',[e.row.event_id]),0);assert.equal(await value('select count(*)::int from ges_private.event_signoffs where event_id=$1',[e.row.event_id]),0);assert(await value('select exists(select 1 from ges_private.live_events where id=$1)',[seed.row.event_id]));checks++;

 assert.equal(await value("select count(*)::int from ges_private.cleanup_batches b cross join lateral jsonb_array_elements(b.backup)x where x->'row'->>'event_id'=$1",[e.row.event_id]),0);checks++;
 // The candidate limit is enforced by the server, even with a larger backlog.
 await role('postgres');for(let i=0;i<40;i++)await run("insert into ges_private.push_jobs(group_id,revision,payload,finished_at)values($1,$2,'{}',now()-interval '200 days')",[group,1000+i]);
 await role('authenticated',owner);const bounded=await cleanup('preview',{ageDays:180});assert.equal(bounded.rows.length,25);assert(bounded.rows.reduce((n,r)=>n+r.bytes,0)<=10000000);checks++;
 const boundedRun=await cleanup('execute',{ageDays:180,fingerprint:bounded.fingerprint,confirmation:'CLEAN TEMPORARY DATA'});assert.equal(boundedRun.changed,25);assert((await cleanup('preview',{ageDays:180})).rows.length>0);checks++;
 // Another organiser cannot fetch an owner's undo backup.
 await role('authenticated',org);await assert.rejects(()=>cleanup('backup',{batchId:boundedRun.batchId}),x=>x.code==='42501');checks++;
 console.log('Stage 4 archive/recovery/retention matrix passed:',checks,'assertions: all archive routes, late phone copies, re-signing, owner-only bounded cleanup, exact backup restore and explicit-delete ownership.');
}catch(e){console.error('Stage 4 failed:',e.message,e.code||'',e.where||'');process.exitCode=1;}finally{await db.close();}
