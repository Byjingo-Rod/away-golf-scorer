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

 const customer=(action,args={})=>value('select public.ges_customer_control($1,$2)',[action,JSON.stringify(args)]);
 const cleanup=(action,args={})=>value('select public.ges_retention_control($1,$2)',[action,JSON.stringify(args)]);
 await assert.rejects(()=>create('holeByHole',{teeSelection:{day1:'front'}}),/selected men front tee/);checks++;
 await assert.rejects(()=>create('holeByHole',{courseCategoryVersion:1,gaCategories:Object.fromEntries(ids.map(id=>[id,'women']))}),/selected women middle tee/);checks++;
 // A bad accepted-master refresh withdraws readiness; repairing it requires owner confirmation again.
 await role('service_role');const bad=structuredClone(doc);bad.teeScorecards.middle.par[0]='';await value('select public.ges_project_master_courses($1)',[JSON.stringify([{id:'acceptance',data:bad,revision:2}])]);
 await role('authenticated',org);let requests=await value('select public.ges_course_requests($1)',[group]);assert.equal(requests.find(r=>r.course_id==='away-acceptance').confirmed,false);checks++;
 await assert.rejects(()=>create('holeByHole'),/approved courses/);checks++;
 await role('service_role');await value('select public.ges_project_master_courses($1)',[JSON.stringify([{id:'acceptance',data:doc,revision:3},{id:'extra',data:{...doc,name:'Extra course'},revision:1}])]);
 await role('authenticated',owner);await value("select public.ges_set_master_course_confirmation('away-acceptance',3,true)");
 const e=await create('holeByHole');await save(e,1,0,{});await role('authenticated',org);assert.equal((await customer('usage',{groupId:group})).find(u=>u.event_id===e.draft).scoring_started_at,null);checks++;await role('anon');await save(e,1,0,{1:holes(0)[1]},1);
 const finished=await create('finalStableford');for(let d=1;d<=7;d++)for(let i=0;i<4;i++)await save(finished,d,i,{_finalScore:{kind:'stableford',total:36,confirmedAt:'2026-01-01'}});await confirm(finished);
 const archived=await create('holeByHole');await role('authenticated',org);await live('archive',{event_id:archived.row.event_id});
 // Customer contact is scoped, editable without changing sign-in, and private notes stay owner-only.
 let rows=await customer('get',{groupId:group});assert.equal(rows[0].events_completed,1);checks++;
 await assert.rejects(()=>customer('save',{groupId:group,expectedRevision:rows[0].revision,contact:{owner_notes:'forged'}}),x=>x.code==='42501');checks++;
 await role('authenticated',owner);rows=await customer('get',{groupId:group});await customer('save',{groupId:group,expectedRevision:rows[0].revision,contact:{organiser_name:'Primary contact',contact_email:'contact@example.invalid',contact_phone:'0400000000',alternate_name:'Other contact',alternate_email:'other@example.invalid',owner_notes:'Private owner note'}});
 await role('authenticated',org);await assert.rejects(()=>customer('mark_invitation_sent',{groupId:group}),x=>x.code==='42501');checks++;rows=await customer('get',{groupId:group});assert.equal(rows[0].contact_phone,'0400000000');assert.equal(rows[0].owner_notes,undefined);assert.equal(rows[0].organiser_name,'Primary contact');checks++;
 await role('authenticated',uid());await assert.rejects(()=>customer('get',{groupId:group}),x=>x.code==='42501');checks++;
 // Resubmission does not suspend an active group, increase its allowance, or unlock a newly requested course.
 await role('authenticated',org);let rev=await value('select setup_revision from public.ges_groups where id=$1',[group]);await value("select public.ges_submit_setup($1,$2,8,array['away-extra'],'')",[group,rev]);
 assert(await adminValue('select count(*)::int from ges_private.push_jobs where group_id=$1 and finished_at is null',[group])>=1);checks++;
 const g=(await run('select * from public.ges_groups where id=$1',[group])).rows[0];assert.equal(g.setup_status,'active');assert.equal(g.change_request_pending,true);assert.equal(g.golfer_count,4);assert.equal(g.requested_golfer_count,8);assert(await value('select public.ges_can_access($1)',[group]));checks++;
 await role('anon');await live('load',{event_id:e.row.event_id,token:e.tokens[0]});await save(e,2,0,{1:holes(0)[1]});checks++;
 await role('authenticated',owner);await value("select public.ges_set_master_course_confirmation('away-extra',1,true)");
 await role('authenticated',org);requests=await value('select public.ges_course_requests($1)',[group]);const extra=requests.find(r=>r.course_id==='away-extra');assert.equal(extra.confirmed,true);assert.equal(extra.approved,false);assert(requests.some(r=>r.course_id==='away-acceptance'&&r.approved));assert.equal(await adminValue("select 'away-extra'=any(ges_private.ready_course_ids($1))",[group]),false);checks++;
 await assert.rejects(()=>value("select public.ges_create_event($1,'Too large','2027-01-01',5)",[group]),/limit|approved|golfers/i);checks++;
 await role('authenticated',owner);await value('select public.ges_activate_group($1,$2,$3,false)',[group,g.setup_revision,requests.filter(r=>r.confirmed).map(r=>r.course_id)]);
 await role('authenticated',org);const accepted=(await run('select * from public.ges_groups where id=$1',[group])).rows[0];assert.equal(accepted.golfer_count,8);assert.equal(accepted.change_request_pending,false);assert.equal((await customer('get',{groupId:group}))[0].organiser_name,'Primary contact');checks++;
 // Identical publication updates do not grow the audit log or change the revision.
 const b=await live('load',{event_id:e.row.event_id});const beforeAudit=await adminValue('select count(*)::int from golf_safe_private.corrections where event_id=$1',[e.row.event_id]);const same=await live('update',{event_id:e.row.event_id,payload:b.event.event_data,expected_revision:b.event.revision});assert.equal(same.revision,b.event.revision);assert.equal(await adminValue('select count(*)::int from golf_safe_private.corrections where event_id=$1',[e.row.event_id]),beforeAudit);checks++;
 // Business usage survives explicit event deletion; a corrected event is visibly awaiting reconfirmation.
 await live('archive',{event_id:finished.row.event_id});await value("select public.ges_manage_record('event',$1,'delete',null,'Acceptance')",[finished.draft]);const use=await customer('usage',{groupId:group});assert(use.find(u=>u.event_id===finished.draft&&u.completed_at&&u.operational_deleted_at));assert.equal((await customer('get',{groupId:group}))[0].contact_email,'contact@example.invalid');checks++;
 // Resolved support snapshots and old spectator sessions are bounded, backed up and exactly restorable.
 await role('anon');const spectator=await live('spectate',{code:archived.row.join_code}).catch(()=>null);assert.equal(spectator,null);checks++;
 await role('postgres');const token=uid(),help=uid();await run("insert into ges_private.live_spectators(event_id,token,created_at,last_seen_at)values($1,$2,now()-interval '200 days',now()-interval '200 days')",[archived.row.event_id,token]);await run("insert into public.ges_help_requests(id,group_id,event_id,requested_by,description,status,planning_snapshot,device_snapshot,event_revision,updated_at)values($1,$2,$3,$4,'Resolved example','resolved','{\"old\":true}','{\"device\":true}',1,now()-interval '200 days')",[help,group,archived.draft,org]);
 await role('authenticated',owner);const preview=await cleanup('preview',{ageDays:180});assert.equal(preview.eligible.support,1);assert.equal(preview.eligible.spectator,1);checks++;
 const cleaned=await cleanup('execute',{ageDays:180,fingerprint:preview.fingerprint,confirmation:'CLEAN TEMPORARY DATA'});assert.equal(cleaned.changed,2);await cleanup('restore',{batchId:cleaned.batchId});checks++;
 await role('postgres');assert.deepEqual(await value('select planning_snapshot from public.ges_help_requests where id=$1',[help]),{old:true});assert(await value('select exists(select 1 from ges_private.live_spectators where token=$1)',[token]));checks++;
 // Removing operational group data preserves a contact record rather than an orphaned sign-in address.
 await role('authenticated',owner);const empty=await value("select public.ges_create_group('Retained business contact')");let cr=(await customer('get',{groupId:empty}))[0];await customer('save',{groupId:empty,expectedRevision:cr.revision,contact:{organiser_name:'Retained name',contact_email:'retained@example.invalid'}});await value("select public.ges_manage_record('group',$1,'delete',null,'Retained business contact')",[empty]);cr=(await customer('get',{groupId:empty}))[0];assert.equal(cr.contact_email,'retained@example.invalid');assert(cr.operational_deleted_at);checks++;

 await customer('mark_invitation_sent',{groupId:empty});assert((await customer('get',{groupId:empty}))[0].invitation_sent_at);checks++;
 await assert.rejects(()=>customer('save',{groupId:empty,expectedRevision:1,contact:{contact_email:'stale@example.invalid'}}),x=>x.code==='PT409');checks++;
 await role('authenticated',uid());await assert.rejects(()=>customer('get',{groupId:empty}),x=>x.code==='42501');checks++;
 console.log('Customer enhancements passed:',checks,'assertions: selected tees/categories, master refresh, live access during proposals, scoped contacts, durable usage, no-op audit and reversible support/session cleanup.');
}catch(e){console.error('Enhancement matrix failed:',e.message,e.code||'',e.where||'');process.exitCode=1;}finally{await db.close();}
