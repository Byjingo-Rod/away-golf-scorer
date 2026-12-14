import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { openTestDatabase } from './harness.mjs';

const { db } = await openTestDatabase(true);
const value = async (sql, args = []) => Object.values((await db.query(sql, args)).rows[0])[0];
const live = (action, payload) => value('select public.ges_live($1,$2)', [action, JSON.stringify(payload)]);
try {
 const organiser = randomUUID();
 const group = randomUUID();
 const ids = Array.from({length:144},randomUUID);
 await db.query("insert into auth.users (id,email,email_confirmed_at) values ($1,'organiser@example.invalid',now())", [organiser]);
 await db.exec('set role service_role');
 const card={par:Array(18).fill(4),index:Array.from({length:18},(_,i)=>(i+1)+'/'+(i+19)),metres:Array(18).fill(350)};
 const course={name:'Synthetic course',country:'Australia',available:true,teeDetails:{middle:{colour:'White',slope:113,scratch:72,par:72}},teeScorecards:{middle:card}};
 await value('select public.ges_project_master_courses($1)', [JSON.stringify([{id:'synthetic',data:course,revision:1}])]);
 await db.exec('reset role');
 await db.query("insert into public.ges_groups (id,name,setup_status,golfer_count,requested_course_ids) values ($1,'Synthetic group','active',144,array['away-synthetic'])", [group]);
 await db.query('insert into public.ges_organisers (group_id,user_id,approved_by) values ($1,$2,$2)', [group,organiser]);
 await db.exec('update ges_private.course_requests set legacy_revision=1');
 await db.query("insert into public.ges_players (id,group_id,name,ga) select id,$2,'Synthetic player',0 from unnest($1::uuid[]) id", [ids,group]);
 const players=ids.map(id=>({id,name:'Synthetic player'}));
 const starts=Array.from({length:36},(_,i)=>Math.floor(i/2)+1);
 const groups=starts.map((_,i)=>ids.slice(i*4,i*4+4));
 const providedSlots=starts.map((n,i)=>n+(i%2?'B':'A'));
 const event={name:'Shotgun capacity',date:'2026-12-10',eventType:'stroke',days:1,fieldSize:144,course1:'away-synthetic',confirmed:ids,startMethod:'shotgun',groupSetup:{day1:{groups,starts,providedSlots,saved:true}}};
 await db.exec('set role authenticated');
 await db.query("select set_config('request.jwt.claim.sub',$1,false)", [organiser]);
 const draftId=await value("select public.ges_create_event($1,'Shotgun capacity','2026-12-10',144)",[group]);
 const row=await live('create',{draft_id:draftId,payload:{event,players},player_rows:players});
 assert.ok(row.event_id);
 await assert.rejects(()=>value("select public.ges_create_event($1,'Oversize','2026-12-10',145)",[group]));
 await db.exec('reset role');
 const day=await value("select event_data#>'{event,groupSetup,day1}' from ges_private.live_events where id=$1",[row.event_id]);
 assert.equal(day.providedSlots.at(-1),'18B');
 assert.deepEqual(day.starts,starts);
 assert.deepEqual(day.groups,groups);
 console.log('Scorer publication accepts 144 players and retains all 36 supplied shotgun starts.');
} catch(error) {
 console.error(error.message);
 process.exitCode=1;
} finally {
 await db.close();
}
