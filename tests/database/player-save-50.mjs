import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openTestDatabase} from './harness.mjs';
const {db}=await openTestDatabase(true);
try{
 const group=randomUUID(),user=randomUUID();await db.query("insert into auth.users(id,email,email_confirmed_at) values($1,'roster@example.invalid',now())",[user]);await db.query("insert into public.ges_groups(id,name,setup_status,golfer_count) values($1,'Synthetic roster save','active',50)",[group]);await db.query('insert into public.ges_organisers(group_id,user_id,approved_by) values($1,$2,$2)',[group,user]);
 const incoming=Array.from({length:50},(_,i)=>({firstName:'Player',lastName:String(i+1),registration:String(100+i),gaCategory:i%2?'women':'men',noOfficialHandicap:false}));
 for(const p of incoming.slice(0,26))await db.query('insert into public.ges_players(group_id,name,ga,details) values($1,$2,12.3,$3::jsonb)',[group,p.firstName+' '+p.lastName,JSON.stringify({...p,email:'retained@example.invalid'})]);
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[user]);await db.exec('set role authenticated');
 const result=(await db.query('select public.ges_import_player_list($1,$2::jsonb) saved',[group,JSON.stringify(incoming)])).rows[0].saved;assert.equal(result.added,24);assert.equal(result.existing,26);
 const rows=(await db.query('select * from public.ges_players where group_id=$1',[group])).rows;assert.equal(rows.length,50);assert.equal(rows.filter(p=>p.details.email==='retained@example.invalid'&&Number(p.ga)===12.3).length,26);
 const changed=incoming.map(p=>({...p}));changed[0].registration='999';await assert.rejects(()=>db.query('select public.ges_import_player_list($1,$2::jsonb)',[group,JSON.stringify(changed)]),/active-player limit/);
 assert.equal((await db.query('select count(*)::int count from public.ges_players where group_id=$1',[group])).rows[0].count,50);
 assert.equal((await db.query("select count(*)::int count from public.ges_players where group_id=$1 and details->>'registration'='999'",[group])).rows[0].count,0);
 console.log('Actual database import: 26 saved + 24 additions = 50; changed-ID overflow rolls back completely, preserving GA/contact records.');
}finally{await db.close();}
