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
 for(const method of ['holeByHole','fullCardPlayer','finalGross','finalStableford']){
  const e=await create(method);
  for(let d=1;d<=7;d++){
   let data;
   if(method==='holeByHole'){for(let i=0;i<4;i++)await save(e,d,i,holes(i));data={...holes(0),_meta:{finalisedAt:'2026-01-01T00:00:00Z'}};await save(e,d,0,data,1);}
   else if(method==='fullCardPlayer'){data={...holes(0,true),_meta:{finalisedAt:'2026-01-01T00:00:00Z'}};await save(e,d,0,data);}
   else{data={_finalScore:{kind:method==='finalGross'?'gross':'stableford',total:method==='finalGross'?82:0,confirmedAt:'2026-01-01T00:00:00Z',putts:''}};await save(e,d,0,data);}
   const accepted=await live('load_round',{event_id:e.row.event_id,token:e.tokens[0],player_id:ids[0],day:d});assert.deepEqual(accepted.score_data,data);checks++;
   const response=await save(e,d,0,data,accepted.revision);assert.deepEqual(response.saved_data,data);checks++;
   await denied('save_score',{event_id:e.row.event_id,token:e.tokens[0],player_id:ids[0],day:d,score_data:method.startsWith('final')?{_finalScore:{...data._finalScore,total:9}}:{...data,1:{self:{playerId:ids[0],gross:7}}},expected_revision:accepted.revision});
  }
  await denied('load_round',{event_id:e.row.event_id,token:e.tokens[0],player_id:ids[1],day:7});
 }
 // Published method and final-score range checks use separate unaccepted rows.
 const final=await create('finalGross');for(const total of [0,-1,2.5,401])await denied('save_score',{event_id:final.row.event_id,token:final.tokens[0],player_id:ids[0],day:1,score_data:{_finalScore:{kind:'gross',total,confirmedAt:'2026-01-01'}}});
 await denied('save_score',{event_id:final.row.event_id,token:final.tokens[0],player_id:ids[0],day:1,score_data:holes(0)});
 // Opening, partial-day locks and an unstarted future day.
 const future=await create('holeByHole',{date:'2080-01-01'});await denied('save_score',{event_id:future.row.event_id,token:future.tokens[0],player_id:ids[0],day:1,score_data:{1:holes(0)[1]}});
 await role('authenticated',org);future.plan.scoringOpenedEarly={day1:true};let update=await live('update',{event_id:future.row.event_id,payload:future.payload,expected_revision:1});
 await role('anon');await save(future,1,0,{1:holes(0)[1]});checks++;
 await role('authenticated',org);
 for(const mutate of [p=>p.dailyHandicaps.day1[ids[0]]=5,p=>p.course1='away-future',p=>p.scoringMethods.day1='finalGross',p=>p.startTimes={day1:['12:00']},p=>p.sharedPositions={[ids[0]]:{day1:ids[1]}}]){const payload=structuredClone(future.payload);mutate(payload.event);await denied('update',{event_id:future.row.event_id,payload,expected_revision:update.revision});}
 const next=structuredClone(future.payload);next.event.dailyHandicaps.day2[ids[0]]=5;next.event.course2='away-future';update=await live('update',{event_id:future.row.event_id,payload:next,expected_revision:update.revision});assert(update.revision>1);checks++;
 // Ambrose scorer/marker authority, agreement, drive membership and compliance.
 for(const day of [1,2,3,4,5,6,7]){
  const assignments=Object.fromEntries(Array.from({length:7},(_,i)=>['day'+(i+1),{0:{scorerId:ids[0],markerId:ids[1]}}]));
  const e=await create('holeByHole',{competitions:['ambrose'],ambroseScoringMode:'scorerMarker',ambroseRoleAssignments:assignments,ambroseMinimumDrives:2});
  const teamCard=Object.fromEntries(Array.from({length:18},(_,i)=>[i+1,{self:{playerId:ids[0],gross:4},ambrose:{drivePlayerId:ids[i%4]}}]));
  await denied('save_score',{event_id:e.row.event_id,token:e.tokens[2],player_id:ids[2],day,score_data:{1:{self:{playerId:ids[2],gross:4},ambrose:{drivePlayerId:ids[0]}}}});
  await denied('save_score',{event_id:e.row.event_id,token:e.tokens[0],player_id:ids[0],day,score_data:{1:{self:{playerId:ids[0],gross:4},ambrose:{drivePlayerId:'outside-team'}}}});
  await save(e,day,0,teamCard);const marker=structuredClone(teamCard);for(const h of Object.values(marker))h.self.playerId=ids[1];await save(e,day,1,marker);
  const finished={...teamCard,_meta:{finalisedAt:'2026-01-01T00:00:00Z',ambroseDriveCompliant:true}};await save(e,day,0,finished,1);await save(e,day,1,{...marker,_meta:finished._meta},1);checks++;
 }
 // Valid non-compliance is recorded truthfully rather than fabricating eligibility.
 const e=await create('holeByHole',{competitions:['ambrose'],ambroseScoringMode:'scorerOnly',ambroseMinimumDrives:4});const noncompliant=Object.fromEntries(Array.from({length:18},(_,i)=>[i+1,{self:{playerId:ids[0],gross:4},ambrose:{drivePlayerId:ids[0]}}]));
 await denied('save_score',{event_id:e.row.event_id,token:e.tokens[0],player_id:ids[0],day:7,score_data:{...noncompliant,_meta:{finalisedAt:'2026-01-01',ambroseDriveCompliant:true}}});await save(e,7,0,{...noncompliant,_meta:{finalisedAt:'2026-01-01',ambroseDriveCompliant:false}});checks++;
 // Pure mathematics: plus handicaps, dual indexes and an independent Women's tee.
 await role('postgres');const p={...base(),course1:'away-acceptance',_scoreAcceptanceCourses:[{...doc,id:'away-acceptance'}]};
 async function agree(h,a,b){return value('select golf_safe_private.gross_agree($1,$2,1,$3,$4,$5)',[JSON.stringify(p),ids[0],h,a,b]);}
 assert(await agree(1,'P','6'));p.dailyHandicaps.day1[ids[0]]=-4;assert(await agree(18,'P','5'));p.dailyHandicaps.day1[ids[0]]=40;assert(await agree(1,'P','9'));assert.equal(await agree(1,'P','8'),false);checks+=4;
 p.courseCategoryVersion=1;p.gaCategories={[ids[0]]:'women'};p._scoreAcceptanceCourses[0].womenTeeData={teeScorecards:{front:{...card,par:Array(18).fill(3)}}};p.teeSelectionByCategory={day1:{women:'front'}};p.dailyHandicaps.day1[ids[0]]=0;assert(await agree(1,'P','5'));p.competitions=['stroke'];assert.equal(await agree(1,'P','5'),false);checks+=2;
 console.log('GES score acceptance passed:',checks,'assertions; all four methods and Ambrose on Days 1–7, targeted receipts, closed cards, math, opening gates and future-day locks.');
}catch(e){console.error('Score acceptance failed:',e.message,e.code||'');process.exitCode=1;}finally{await db.close();}
