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
  await role('authenticated',org);const draft=await value("select public.ges_create_event($1,'Acceptance','2020-01-01',4)",[group]),plan={...base(),scoringMethods:Object.fromEntries(Array.from({length:7},(_,i)=>['day'+(i+1),method])),...extra};for(let d=1;d<=7;d++)plan['course'+d]='away-acceptance';
  const payload={event:plan,players:ids.map(id=>({id,name:'Synthetic player'}))},row=await live('create',{draft_id:draft,payload,player_rows:payload.players});await role('anon');const tokens=[];for(const id of ids)tokens.push((await live('join',{code:row.join_code,player_id:id})).token);return {draft,plan,payload,row,tokens};
 };
 const save=(e,d,i,data,expected=null)=>live('save_score',{event_id:e.row.event_id,token:e.tokens[i],player_id:ids[i],day:d,score_data:data,expected_revision:expected});
 const holes=(i,full=false)=>Object.fromEntries(Array.from({length:18},(_,h)=>[h+1,{self:{playerId:ids[i],gross:6,putts:2},official:{playerId:full?ids[i]:ids[(i+1)%4],gross:full?6:'P',putts:2}}]));

 const adminValue=async(s,p)=>{await role('postgres');const v=await value(s,p);await role('authenticated',org);return v;};
 const snapshot=async e=>{await role('authenticated',org);const b=await live('load',{event_id:e.row.event_id});return {b,revisions:Object.fromEntries(b.scores.map(s=>[s.day+':'+s.scorer_player_id,s.revision]))};};
 const confirm=async(e,stamp='2026-11-02T00:00:00Z',opts={})=>{const {b,revisions}=await snapshot(e);return live('confirm',{event_id:e.row.event_id,payload:{event:{finalResults:{confirmedAt:stamp,outcomes:{}}}},expected_revision:b.event.revision,score_revisions:revisions,...opts});};
 // The repeat RPC removes temporary layouts from the new event without
 // changing the historical source plan or its official card snapshots.
 await role('authenticated',org);
 const repeatSource=await value("select public.ges_create_event($1,'Layout repeat source','2020-01-01',4)",[group]);
 const sourceLayoutPlan={name:'Layout repeat source',date:'2020-01-01',days:1,course1:'away-acceptance',courseLayouts:{day1:{courseId:'away-acceptance',revision:'historical-layout',changes:[{out:4,replacement:19,placement:'keep',indexMode:'inherit',ratingMode:'retain',details:{'men:middle':{par:4,length:''}}}]}},layoutHistory:{day1:[{at:'historical-entry'}]},playerLayoutAck:{day1:{player:'ack'}}};
 const officialSnapshots=[{officialCardId:'official-master-card',par:Array(18).fill(4)}];
 await role('postgres');await run('update public.ges_events set planning_data=$1::jsonb where id=$2',[JSON.stringify({event:sourceLayoutPlan,courseSnapshots:officialSnapshots}),repeatSource]);await role('authenticated',org);
 const repeatRevision=await value('select revision from public.ges_events where id=$1',[repeatSource]),repeatId=uid();
 const repeated=await value("select public.ges_repeat_event($1,$2,'Layout repeat','2026-12-01',$3)",[repeatSource,repeatRevision,repeatId]);
 const repeatRows=(await run('select planning_data,results_data from public.ges_events where id=$1',[repeated])).rows[0],repeatPlan=repeatRows.planning_data.event;
 for(const key of ['courseLayouts','layoutHistory','playerLayoutAck'])assert.equal(repeatPlan[key],undefined);
 assert.deepEqual(repeatRows.planning_data.courseSnapshots,[{officialCardId:'official-master-card',par:Array(18).fill(4)}]);
 const repeatSourceRow=(await run('select planning_data from public.ges_events where id=$1',[repeatSource])).rows[0];
 assert.equal(repeatSourceRow.planning_data.event.courseLayouts.day1.revision,'historical-layout');
 assert.equal(repeatSourceRow.planning_data.event.layoutHistory.day1[0].at,'historical-entry');
 assert.deepEqual(repeatSourceRow.planning_data.courseSnapshots,[{officialCardId:'official-master-card',par:Array(18).fill(4)}]);
 assert.deepEqual(repeatRows.results_data,{});checks++;
 const pending=await create('finalStableford');await role('authenticated',org);
 await role('authenticated',uid());await denied('confirm',{event_id:pending.row.event_id,payload:{event:{finalResults:{confirmedAt:'2026-11-02',outcomes:{}}}},expected_revision:1,score_revisions:{}});
 await assert.rejects(()=>value("select public.ges_repeat_event($1,1,'Unapproved event','2026-12-01',$2)",[pending.draft,uid()]),x=>x.code==='42501');checks++;
 await role('anon');await assert.rejects(()=>value("select public.ges_repeat_event($1,1,'Anonymous event','2026-12-01',$2)",[pending.draft,uid()]),x=>x.code==='42501');checks++;
 await role('authenticated',org);

 await assert.rejects(()=>confirm(pending),/required card/);checks++;
 for(const action of ['create','update']){const doc=structuredClone(pending.payload);doc.event.status='complete';doc.event.finalResults={confirmedAt:'2026-11-02',cloudAcceptedAt:'forged'};await denied(action,{draft_id:pending.draft,event_id:pending.row.event_id,payload:doc,expected_revision:1});}
 for(const method of ['holeByHole','fullCardPlayer','finalGross','finalStableford']){
  const e=await create(method);
  for(let d=1;d<=7;d++){
   if(method==='holeByHole'){for(let i=0;i<4;i++)await save(e,d,i,holes(i));for(let i=0;i<4;i++)await save(e,d,i,{...holes(i),_meta:{finalisedAt:'2026-01-01'}},1);}
   else for(let i=0;i<4;i++){const data=method==='fullCardPlayer'?{...holes(i,true),_meta:{finalisedAt:'2026-01-01'}}:{_finalScore:{kind:method==='finalGross'?'gross':'stableford',total:method==='finalGross'?82:0,confirmedAt:'2026-01-01'}};await save(e,d,i,data);}
  }
  if(method==='finalStableford'){
   await role('postgres');await run("update ges_private.live_events set event_data=jsonb_set(event_data,'{event,finalResults}','{\"confirmedAt\":\"2026-10-01\",\"outcomes\":{}}') where id=$1",[e.row.event_id]);
  }
  const before=await snapshot(e);await assert.rejects(()=>confirm(e,'2026-11-02',{score_revisions:{}}),x=>x.code==='PT409');checks++;
  await role('anon');await denied('confirm',{event_id:e.row.event_id,token:e.tokens[0],payload:{event:{finalResults:{confirmedAt:'2026-11-02',outcomes:{}}}},score_revisions:before.revisions,expected_revision:before.b.event.revision});
  const result=await confirm(e);assert.equal(result.saved_data.event.status,'complete');if(method==='finalStableford'){assert.equal(result.saved_data.event.lastFinalResults.confirmedAt,'2026-10-01');checks++;}assert.equal(result.saved_data.event.finalResults.confirmedBy,org);assert.deepEqual(result.saved_data.event.finalResults.acceptedScoreRevisions,before.revisions);checks++;
  const retry=await live('confirm',{event_id:e.row.event_id,payload:{event:{finalResults:{confirmedAt:'2026-11-02T00:00:00Z',outcomes:{}}}},expected_revision:1,score_revisions:{}});assert.deepEqual(retry,result);checks++;
  assert.deepEqual(await confirm(e,'2026-11-02T00:00:00.500Z'),result);checks++;
  assert.equal(await adminValue('select count(*)::int from ges_private.event_signoffs where event_id=$1',[e.row.event_id]),1);assert.equal(await value('select status from public.ges_events where id=$1',[e.draft]),'complete');checks++;
  // A correction uses the audited path and invalidates that exact sign-off.
  const score=before.b.scores.find(s=>s.day===7&&s.scorer_player_id===ids[0]);let corrected=structuredClone(score.score_data);
  if(method.startsWith('final'))corrected._finalScore.total++;else {corrected[1].self.gross=7;if(method==='fullCardPlayer')corrected[1].official.gross=7;}
  await live('correct_score',{event_id:e.row.event_id,day:7,player_id:ids[0],score_data:corrected,expected_revision:score.revision,reason:'Reviewed signed card'});
  const changed=await snapshot(e);assert.equal(changed.b.event.event_data.event.finalResults,undefined);assert(changed.b.event.event_data.event.lastFinalResults.receiptId);assert.equal(await value('select status from public.ges_events where id=$1',[e.draft]),'draft');checks++;
  await assert.rejects(()=>confirm(e),/new sign-off/);checks++;
  if(method==='holeByHole'){
   // Correct the partner's official card to match before reconfirmation.
   const partner=changed.b.scores.find(s=>s.day===7&&s.scorer_player_id===ids[3]);const c=structuredClone(partner.score_data);c[1].official.gross=7;await live('correct_score',{event_id:e.row.event_id,day:7,player_id:ids[3],score_data:c,expected_revision:partner.revision,reason:'Correct matching marker record'});
  }
  await confirm(e,'2026-11-02T00:00:01Z');assert.equal(await adminValue('select count(*)::int from ges_private.event_signoffs where event_id=$1 and invalidated_at is null',[e.row.event_id]),1);checks++;
  const prior=await snapshot(e);const payload=structuredClone(prior.b.event.event_data);payload.event.prizesAwarded={single:true};await live('update',{event_id:e.row.event_id,payload,expected_revision:prior.b.event.revision});assert.equal((await snapshot(e)).b.event.event_data.event.finalResults,undefined);checks++;
  await confirm(e,'2026-11-02T00:00:02Z');
  // Archived publication cannot be restored/reused; the next event gets a new draft and code.
  await value("select public.ges_manage_record('event',$1,'archive',null,null)",[e.draft]);await assert.rejects(()=>value("select public.ges_manage_record('event',$1,'restore',null,null)",[e.draft]),/Create next event/);checks++;
  const currentRevision=await value('select revision from public.ges_events where id=$1',[e.draft]),request=uid();const next=await value("select public.ges_repeat_event($1,$2,'Next monthly event','2026-12-01',$3)",[e.draft,currentRevision,request]);assert.equal(await value("select public.ges_repeat_event($1,$2,'Next monthly event','2026-12-01',$3)",[e.draft,currentRevision,request]),next);checks++;
  const draft=(await run('select * from public.ges_events where id=$1',[next])).rows[0];for(const key of ['finalResults','lastFinalResults','scoring','manualScorecards','joinCode','publicationId','historyRecordedAt'])assert.equal(draft.planning_data.event[key],undefined);assert.deepEqual(draft.results_data,{});checks++;
  const pp={event:{...draft.planning_data.event,locked:true,status:'locked'},players:e.payload.players};const published=await live('create',{draft_id:next,payload:pp,player_rows:pp.players});assert.notEqual(published.event_id,e.row.event_id);assert.notEqual(published.join_code,e.row.join_code);checks++;
  await role('anon');await denied('load',{event_id:published.event_id,token:e.tokens[0]});const joined=await live('join',{code:published.join_code,player_id:ids[0]});assert.notEqual(joined.token,e.tokens[0]);assert.equal((await live('load',{event_id:published.event_id,token:joined.token})).scores.length,0);checks++;
 }

 // Ambrose requires only the assigned scorer and marker, across both storage paths.
 const assignments=Object.fromEntries(Array.from({length:7},(_,i)=>['day'+(i+1),{0:{scorerId:ids[0],markerId:ids[1]}}]));
 const ambrose=await create('holeByHole',{competitions:['ambrose'],ambroseScoringMode:'scorerMarker',ambroseRoleAssignments:assignments,ambroseMinimumDrives:2});
 for(let d=1;d<=7;d++){
  const card=i=>Object.fromEntries(Array.from({length:18},(_,h)=>[h+1,{self:{playerId:ids[i],gross:4},ambrose:{drivePlayerId:ids[h%4]}}]));
  await save(ambrose,d,0,card(0));await save(ambrose,d,1,card(1));await save(ambrose,d,0,{...card(0),_meta:{finalisedAt:'2026-01-01',ambroseDriveCompliant:true}},1);
  if(d===7){await assert.rejects(()=>confirm(ambrose),/required card/);checks++;await role('anon');}
  await save(ambrose,d,1,{...card(1),_meta:{finalisedAt:'2026-01-01',ambroseDriveCompliant:true}},1);
 }
 await confirm(ambrose);checks++;
 // Paper status alone cannot stand in for complete official totals/countbacks.
 const summary={total:'36',back9:'18',last6:'12',last3:'6'},paper=Object.fromEntries(Array.from({length:7},(_,i)=>['day'+(i+1),{status:'submitted',completedAt:'2026-01-01',groups:{0:{source:'paper-team-card',status:'submitted',submittedAt:'2026-01-01',playerIds:ids,players:Object.fromEntries(ids.map(id=>[id,{single:summary}]))}}}]));
 const manual=await create('holeByHole',{manualScorecards:paper});await confirm(manual);checks++;
 const corrupt=structuredClone(paper);delete corrupt.day7.groups[0].players[ids[0]].single;
 const badPaper=await create('holeByHole',{manualScorecards:corrupt});await assert.rejects(()=>confirm(badPaper),/countback required/);checks++;
 // Archived corrections can be re-signed without activating the old code.
 await role('authenticated',org);await value("select public.ges_manage_record('event',$1,'archive',null,null)",[manual.draft]);
 const archiveBefore=await snapshot(manual);const changed=structuredClone(archiveBefore.b.event.event_data);changed.event.manualScorecards.day7.groups[0].players[ids[0]].single={total:'37',back9:'19',last6:'12',last3:'6'};
 // An audited correction invalidates an archived accepted event, preserving archival state.
 await live('correct_score',{event_id:manual.row.event_id,day:7,player_id:ids[0],score_data:{1:{self:{playerId:ids[0],gross:4}}},expected_revision:null,reason:'Retained paper audit correction'});
 const archivedReceipt=await confirm(manual,'2026-11-02T01:00:00Z');assert(archivedReceipt.saved_data.event.finalResults.cloudAcceptedAt);assert.equal((await snapshot(manual)).b.event.status,'archived');assert.equal(await value('select status from public.ges_events where id=$1',[manual.draft]),'archived');checks++;
 await role('anon');assert.deepEqual(await live('invitation',{code:manual.row.join_code}),[]);checks++;
 // Cancel before play on Day 2 and after a published score on Day 3.
 const weather = await create('finalGross',{days:5,competitions:['stroke'],scoringMethods:{day1:'finalGross',day2:'finalGross',day3:'holeByHole',day4:'finalGross',day5:'finalGross'}});
 const gross = { _finalScore:{kind:'gross',total:80,confirmedAt:'2026-01-01'} };
 const partial = Object.fromEntries(Object.entries(holes(0)).slice(0,5));
 await save(weather,3,0,partial);
 const weatherBefore=(await snapshot(weather)).b;
 const weatherPlan=structuredClone(weatherBefore.event.event_data);
 weatherPlan.event.cancelledRounds={day2:true,day3:true};
 await live('update',{event_id:weather.row.event_id,payload:weatherPlan,expected_revision:weatherBefore.event.revision});
 await role('anon');
 for (const day of [2,3]) {
   await assert.rejects(()=>save(weather,day,0,day===3?{...partial,6:holes(0)[6]}:gross,day===3?1:null),/GOLF_ROUND_CANCELLED/);
 }
 for (const day of [1,4,5]) for (const index of ids.keys()) await save(weather,day,index,gross);
 const weatherReceipt=await confirm(weather);
 const weatherHistory=await value('select public.golf_finish_awarded_event($1,$2,$3)',[
   weather.row.event_id,JSON.stringify({version:2,eventId:weather.row.event_id,signoff:weatherReceipt.saved_data.event.finalResults.confirmedAt,
     rounds:Array.from({length:5},(_,i)=>({day:i+1,date:`2020-01-0${i+1}`,eligible:false,players:[]})),
     competitions:[1,4,5].map(day=>({id:'stroke-net-d'+day,label:'Stroke Net — Day '+day,type:'strokeNet',definition:{id:'stroke-net-d'+day,day,type:'strokeNet'},result:{complete:true},rows:[],winnerIds:[]}))}),weatherReceipt.revision,
 ]);
 assert.equal(weatherHistory.rounds[1].cancelled,true);
 assert.deepEqual(weatherHistory.rounds[1].scorecards,{});
 assert.equal(Object.keys(weatherHistory.rounds[2].scorecards[ids[0]]).length,5);
 assert.equal(weatherHistory.rounds[3].cancelled,undefined);
 checks++;
 // A larger field has the same rules and never inherits Away's 16-player limit.
 await role('postgres');await run('update public.ges_groups set golfer_count=20 where id=$1',[group]);
 for(let i=0;i<16;i++){const id=uid();ids.push(id);await run("insert into public.ges_players(id,group_id,name,ga)values($1,$2,'Additional player',0)",[id,group]);}
 const largeGroups=Array.from({length:5},(_,i)=>ids.slice(i*4,i*4+4));const large=await create('finalStableford',{fieldSize:20,groupSetup:Object.fromEntries(Array.from({length:7},(_,i)=>['day'+(i+1),{groups:largeGroups}]))});for(let d=1;d<=7;d++)for(let i=0;i<ids.length;i++)await save(large,d,i,{_finalScore:{kind:'stableford',total:0,confirmedAt:'2026-01-01'}});await confirm(large);checks++;
 // Unresolved reviews block sign-off even when the record exists.
 await role('postgres');await run("insert into golf_safe_private.conflicts(event_id,kind,day,player_id,local_data,remote_data) values($1,'score',1,$2,'{}','{}')",[pending.row.event_id,ids[0]]);await assert.rejects(()=>confirm(pending),/Review saved copies/);checks++;
 console.log('Stage 3 sign-off and repeat-event database matrix passed:',checks,'assertions across four methods, all seven days, receipts, corrections, history, archived identity and fresh access.');
}catch(e){console.error('Stage 3 lifecycle failed:',e.message,e.code||'',e.where||'');process.exitCode=1;}finally{await db.close();}
