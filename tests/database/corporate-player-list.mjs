import assert from 'node:assert/strict';
import {randomUUID as uid} from 'node:crypto';
import {openTestDatabase} from './harness.mjs';
const {db}=await openTestDatabase(true);
const q=(s,p=[])=>db.query(s,p),value=async(s,p=[])=>Object.values((await q(s,p)).rows[0])[0];
const snapshot=async group=>(await q('select id,revision,active from public.ges_players where group_id=$1 order by id',[group])).rows;
try{
 const group=uid(),user=uid(),other=uid();await q("insert into auth.users(id,email,email_confirmed_at) values($1,'corporate@example.invalid',now()),($2,'other@example.invalid',now())",[user,other]);await q("insert into public.ges_groups(id,name,setup_status,golfer_count) values($1,'Corporate synthetic','active',50)",[group]);await q('insert into public.ges_organisers(group_id,user_id,approved_by) values($1,$2,$2)',[group,user]);
 const old=Array.from({length:50},(_,i)=>({firstName:'Earlier',lastName:'Player '+i,registration:String(100+i),noOfficialHandicap:false,gaCategory:'men'}));
 const ids=[];for(const row of old)ids.push(await value('insert into public.ges_players(group_id,name,ga,details) values($1,$2,12.3,$3::jsonb) returning id',[group,row.firstName+' '+row.lastName,JSON.stringify({...row,email:'retained@example.invalid'})]));
 // Install an already-existing event fixture without invoking unrelated course-approval triggers.
 await db.exec('alter table public.ges_events disable trigger user');
 const event=uid(),plan={event:{confirmed:ids,name:'Earlier event'},accepted:{retained:true}};await q("insert into public.ges_events(id,group_id,name,event_date,field_size,planning_data) values($1,$2,'Earlier event','2026-01-01',50,$3::jsonb)",[event,group,JSON.stringify(plan)]);
 await db.exec('alter table public.ges_events enable trigger user');
 const baseline=await snapshot(group),next=Array.from({length:50},(_,i)=>i<5?{...old[i],gaCategory:'women'}:{firstName:'New',lastName:'Player '+i,registration:String(500+i),noOfficialHandicap:false,gaCategory:'women'});
 await q("select set_config('request.jwt.claim.sub',$1,false)",[other]);await db.exec('set role authenticated');await assert.rejects(()=>value('select public.ges_replace_player_list($1,$2,$3)',[group,JSON.stringify(next),JSON.stringify(baseline)]),/access denied/i);
 await db.exec('reset role');await q("select set_config('request.jwt.claim.sub',$1,false)",[user]);await db.exec('set role authenticated');
 const replace=(rows,base)=>value('select public.ges_replace_player_list($1,$2::jsonb,$3::jsonb)',[group,JSON.stringify(rows),JSON.stringify(base)]);
 await assert.rejects(()=>replace([],baseline),/Enter the new player list/);await assert.rejects(()=>replace([...next,{...next[49],registration:'999',lastName:'Extra'}],baseline),/allowance/);
 const result=await replace(next,baseline);assert.equal(result.active,50);assert.equal(result.added,45);assert.equal(result.existing,5);assert.equal(result.previousActive,50);
 const saved=(await q('select * from public.ges_players where group_id=$1',[group])).rows;assert.equal(saved.length,95);assert.equal(saved.filter(p=>p.active).length,50);assert.equal(saved.filter(p=>!p.active).length,45);
 for(const id of ids){const row=saved.find(p=>p.id===id);assert.equal(Number(row.ga),12.3);assert.equal(row.details.email,'retained@example.invalid');}
 assert.deepEqual(await value('select planning_data from public.ges_events where id=$1',[event]),plan);
 await assert.rejects(()=>replace(next,baseline),/changed on another device/);assert.equal((await snapshot(group)).filter(p=>p.active).length,50);
 // A late identity error after deactivation rolls back the entire replacement.
 const invalid=[{firstName:'Earlier',lastName:'Player 0',registration:'',noOfficialHandicap:true,gaCategory:'women'}];const before=await snapshot(group);await assert.rejects(()=>replace(invalid,before),/already has a saved Golf ID/);assert.deepEqual(await snapshot(group),before);
 assert.equal(await value("select has_function_privilege('anon','public.ges_replace_player_list(uuid,jsonb,jsonb)','execute')"),false);
 console.log('Corporate roster: 50-to-50 rotation, five retained identities, protected contacts/GAs/events, active limit, stale/unauthorised rejection and complete rollback passed.');
}finally{await db.close();}
