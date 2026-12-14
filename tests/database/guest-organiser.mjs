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

 const guest=(action,args)=>scalar('select public.ges_guest($1,$2)',[action,JSON.stringify(args)]);
 const denyGuest=(action,args)=>deny('select public.ges_guest($1,$2)',[action,JSON.stringify(args)]);
 await identity('authenticated',a);
 const code=await guest('create',{event_id:A.event.event_id});assert.match(code,/^[A-F0-9]{10}$/);
 await identity('authenticated',anonymous);
 await denyGuest('claim',{code:A.event.join_code,access:'0000000000'});
 assert.equal(await guest('claim',{code:A.event.join_code,access:code}),A.event.event_id);
 assert.equal(await guest('claim',{code:A.event.join_code,access:code}),A.event.event_id); // lost-response retry
 assert.equal(await guest('active',{event_id:A.event.event_id}),true);
 assert.equal((await live('load',{event_id:A.event.event_id})).event.id,A.event.event_id);
 await denyLive('load',{event_id:B.event.event_id});
 await denyGuest('create',{event_id:A.event.event_id});
 await denyGuest('revoke',{event_id:A.event.event_id});
 assert.equal((await live('list',{})).length,0);
 assert.equal((await run('select count(*)::int n from public.ges_players')).rows[0].n,0);
 await denyLive('archive',{event_id:A.event.event_id});
 const payload=structuredClone(A.payload);payload.event.name='Guest planned this event';
 const updated=await live('update',{event_id:A.event.event_id,payload,expected_revision:A.event.revision});
 assert.equal((await live('load',{event_id:A.event.event_id})).event.name,'Guest planned this event');
 await identity('authenticated',stranger);await denyGuest('claim',{code:A.event.join_code,access:code});
 await identity('authenticated',a);const replacement=await guest('create',{event_id:A.event.event_id});
 await identity('authenticated',anonymous);assert.equal(await guest('active',{event_id:A.event.event_id}),false);await denyLive('load',{event_id:A.event.event_id});
 await identity('authenticated',stranger);await guest('claim',{code:A.event.join_code,access:replacement});
 await identity('authenticated',a);await guest('revoke',{event_id:A.event.event_id});
 await identity('authenticated',stranger);await denyLive('load',{event_id:A.event.event_id});
 await identity('authenticated',a);const expiring=await guest('create',{event_id:A.event.event_id});
 await identity('postgres');await run("update ges_private.guest_access set expires_at=now()-interval '1 second' where event_id=$1",[A.event.event_id]);
 await identity('authenticated',stranger);await denyGuest('claim',{code:A.event.join_code,access:expiring});
 await identity('authenticated',a);const closing=await guest('create',{event_id:A.event.event_id});
 await identity('authenticated',stranger);await guest('claim',{code:A.event.join_code,access:closing});
 await identity('postgres');await run("update public.ges_groups set enabled=false where id=$1",[ga]);
 await identity('authenticated',stranger);assert.equal(await guest('active',{event_id:A.event.event_id}),false);await denyLive('load',{event_id:A.event.event_id});
 await identity('postgres');await run("update public.ges_groups set enabled=true where id=$1",[ga]);await run("update ges_private.live_events set status='complete' where id=$1",[A.event.event_id]);
 await identity('authenticated',stranger);assert.equal(await guest('active',{event_id:A.event.event_id}),false);await denyLive('load',{event_id:A.event.event_id});
 await identity('authenticated',a);await denyGuest('create',{event_id:A.event.event_id});
 console.log('Guest delegation database behaviour passed: claim, retry, replay denial, event isolation, group privacy, updates, replacement, revocation, expiry, suspension and close.');
}finally{await db.close();}
