import fs from 'node:fs';
import assert from 'node:assert/strict';
import {randomUUID as uid} from 'node:crypto';
import {openTestDatabase} from './harness.mjs';
const {db}=await openTestDatabase(true,null,'20261102080738_ges_archive_recovery_and_bounded_retention.sql');let checks=0;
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

 const e=await create('finalStableford');for(let d=1;d<=7;d++)for(let i=0;i<4;i++)await save(e,d,i,{_finalScore:{kind:'stableford',total:36,confirmedAt:'2026-01-01'}});await confirm(e);
 await live('correct_score',{event_id:e.row.event_id,day:7,player_id:ids[0],score_data:{_finalScore:{kind:'stableford',total:37,confirmedAt:'2026-01-01'}},expected_revision:1,reason:'Existing corrected result'});
 await role('postgres');await run("update public.ges_groups set organiser_name='Existing contact' where id=$1",[group]);
 const before=await value('select jsonb_agg(to_jsonb(s) order by event_id,day,scorer_player_id) from ges_private.live_trip_scores s');
 const migrationNames=fs.readdirSync(new URL('../../supabase/migrations/',import.meta.url)).filter(n=>n.endsWith('_ges_customer_lifecycle_and_course_readiness.sql'));assert.equal(migrationNames.length,1);await db.exec(fs.readFileSync(new URL('../../supabase/migrations/'+migrationNames[0],import.meta.url),'utf8'));
 const contact=(await run('select * from ges_private.customer_records where group_id=$1',[group])).rows[0],use=(await run('select * from ges_private.customer_event_use where event_id=$1',[e.draft])).rows[0];
 assert.equal(contact.organiser_name,'Existing contact');assert.equal(contact.contact_email,'organiser@example.invalid');assert.equal(contact.invitation_sent_at,null);assert(use.completed_at);assert.equal(use.requires_reconfirmation,true);assert(use.historical_dates_estimated);assert.equal(use.course_names[0],'Acceptance course');assert(use.scoring_started_at);assert.deepEqual(await value('select jsonb_agg(to_jsonb(s) order by event_id,day,scorer_player_id) from ges_private.live_trip_scores s'),before);
 console.log('Existing-customer migration passed: contacts, corrected sign-off history, course names and timestamps backfilled without changing saved scores or fabricating invitation delivery.');
}catch(e){console.error('Customer backfill failed:',e.message,e.code||'');process.exitCode=1;}finally{await db.close();}
