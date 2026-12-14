import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openTestDatabase } from './harness.mjs';

const { db } = await openTestDatabase(true);
const value = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
const live = (action, payload) => value('select public.ges_live($1,$2)', [action, JSON.stringify(payload)]);
try {
 const organiser = randomUUID();
 const group = randomUUID();
 const ids = Array.from({length:200},randomUUID);
 await db.query("insert into auth.users (id,email,email_confirmed_at) values ($1,'organiser@example.invalid',now())", [organiser]);
 await db.exec('set role service_role');
 const card={par:Array(18).fill(4),index:Array.from({length:18},(_,i)=>(i+1)+'/'+(i+19)),metres:Array(18).fill(350)};
 const course={name:'Synthetic course',country:'Australia',available:true,teeDetails:{middle:{colour:'White',slope:113,scratch:72,par:72}},teeScorecards:{middle:card}};
 await value('select public.ges_project_master_courses($1)', [JSON.stringify([{id:'synthetic',data:course,revision:1}])]);
 await db.exec('reset role');
 await db.query("insert into public.ges_groups (id,name,setup_status,golfer_count,requested_course_ids) values ($1,'Synthetic group','active',200,array['away-synthetic'])", [group]);
 await db.query('insert into public.ges_organisers (group_id,user_id,approved_by) values ($1,$2,$2)', [group,organiser]);
 await db.exec('update ges_private.course_requests set legacy_revision=1');
 await db.query("insert into public.ges_players (id,group_id,name,ga) select id,$2,'Synthetic player',0 from unnest($1::uuid[]) id", [ids,group]);
 const players=ids.map(id=>({id,name:'Synthetic player'}));
 const starts=Array.from({length:50},(_,i)=>i%18+1);
 const groups=starts.map((_,i)=>ids.slice(i*4,i*4+4));
 const providedSlots=starts.map((n,i)=>n+['A','B','C'][Math.floor(i/18)]);
 const event={name:'Shotgun capacity',date:'2020-12-10',locked:true,status:'locked',competitions:['single'],eventType:'stroke',days:1,fieldSize:200,course1:'away-synthetic',confirmed:ids,startMethod:'shotgun',groupSetup:{day1:{groups,starts,providedSlots,saved:true}}};
 await db.exec('set role authenticated');
 await db.query("select set_config('request.jwt.claim.sub',$1,false)", [organiser]);
 const draftId=await value("select public.ges_create_event($1,'Shotgun capacity','2026-12-10',200)",[group]);
 const row=await live('create',{draft_id:draftId,payload:{event,players},player_rows:players});
 assert.ok(row.event_id);
 await assert.rejects(()=>value("select public.ges_create_event($1,'Oversize','2026-12-10',201)",[group]));
 await db.exec('reset role');
 const day=await value("select event_data#>'{event,groupSetup,day1}' from ges_private.live_events where id=$1",[row.event_id]);
 assert.equal(day.providedSlots.at(-1),'14C');
 assert.deepEqual(day.starts,starts);
 assert.deepEqual(day.groups,groups);
 await db.exec('set role authenticated');
 const absent=ids[0],present=ids[1],revised=structuredClone(event);
 revised.dayFields={day1:ids.slice(1)};
 revised.starterDraw={day1:{teams:[{seats:groups[0]}]}};
 revised.groupSetup.day1.groups[0]=['system-no-partner',...groups[0].slice(1)];
 const updated=await live('update',{event_id:row.event_id,payload:{event:revised,players},expected_revision:row.revision});
 assert.ok(updated.revision>row.revision);
 await db.exec("reset role; set role anon");
 await db.query("select set_config('request.jwt.claim.sub','',false)");
 const absentToken=(await live('join',{code:row.join_code,player_id:absent})).token;
 const presentToken=(await live('join',{code:row.join_code,player_id:present})).token;
 const score=(id,token)=>live('save_score',{event_id:row.event_id,token,player_id:id,day:1,score_data:{1:{self:{playerId:id,gross:4}}}});
 await assert.rejects(()=>score(absent,absentToken),/not in the checked-in draw/);
 await score(present,presentToken);
 console.log('Scorer publication accepts 200 players and persists 50 starts. After regrouping the server rejects scores from a no-show and accepts a checked-in player’s score.');
} catch(error) {
 console.error(error.message);
 process.exitCode=1;
} finally {
 await db.close();
}
