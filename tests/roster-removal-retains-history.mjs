import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openTestDatabase} from './database/harness.mjs';

const {db}=await openTestDatabase(true);
const query=(sql,args=[])=>db.query(sql,args);
const first=async(sql,args=[])=>Object.values((await query(sql,args)).rows[0])[0];
const group=randomUUID(), otherGroup=randomUUID();
const organiser=randomUUID(), outsider=randomUUID();
const active=randomUUID(), inactive=randomUUID(), otherPlayer=randomUUID();
const event=randomUUID(), publication=randomUUID();
const selection=ids=>JSON.stringify(ids.map(id=>({id,revision:1})));
const remove=(ids)=>first('select public.ges_remove_roster_players($1,$2)',[group,selection(ids)]);
async function signIn(user){
 await db.exec('reset role;set role authenticated');
 await query("select set_config('request.jwt.claim.sub',$1,false)",[user]);
}

try{
 await query("insert into auth.users(id,email,email_confirmed_at) values ($1,'organiser@example.invalid',now()),($2,'outsider@example.invalid',now())",[organiser,outsider]);
 await query("insert into public.ges_groups(id,name,setup_status,golfer_count,organiser_name) values ($1,'Customer','active',10,'Customer contact'),($2,'Other customer','active',10,'Other contact')",[group,otherGroup]);
 await query('insert into public.ges_organisers(group_id,user_id,approved_by) values($1,$2,$2),($3,$4,$4)',[group,organiser,otherGroup,outsider]);
 await query("insert into public.ges_players(id,group_id,name,active) values ($1,$4,'Active golfer',true),($2,$4,'Inactive golfer',false),($3,$5,'Other golfer',true)",[active,inactive,otherPlayer,group,otherGroup]);
 const history={event:{confirmed:[active,inactive],awardedResults:{finishedAt:'2026-12-12T00:00:00Z'}},players:[{id:active,name:'Active golfer'},{id:inactive,name:'Inactive golfer'}]};
 const results={points:{[active]:34,[inactive]:32}};
 await query("insert into public.ges_events(id,group_id,name,event_date,field_size,status,planning_data,results_data) values ($1,$2,'Customer day','2026-12-12',4,'draft',$3,$4)",[event,group,{players:history.players},results]);
 await signIn(outsider);
 await assert.rejects(remove([active]),{code:'42501'});
 await signIn(organiser);
 await assert.rejects(remove([active,otherPlayer]),{code:'PT409'});
 await assert.rejects(remove([active,active]),{code:'PT409'});
 await assert.rejects(remove([active,inactive]),/open event/);
 await db.exec('reset role');
 await query("update public.ges_events set status='archived' where id=$1",[event]);
 await query("insert into ges_private.live_events(id,draft_id,group_id,name,status,event_data) values($1,$2,$3,'Customer day','archived',$4)",[publication,event,group,history]);
 await query("insert into ges_private.live_players(event_id,player_id,display_name) values($1,$2,'Active golfer')",[publication,active]);
 await signIn(organiser);
 assert.equal(await remove([active,inactive]),2);
 await db.exec('reset role');
 assert.equal(await first('select count(*)::int from public.ges_players where group_id=$1',[group]),0);
 assert.equal(await first('select count(*)::int from public.ges_players where id=$1',[otherPlayer]),1);
 assert.equal(await first('select organiser_name from public.ges_groups where id=$1',[group]),'Customer contact');
 assert.equal(await first('select count(*)::int from public.ges_organisers where group_id=$1',[group]),1);
 assert.deepEqual(await first('select results_data from public.ges_events where id=$1',[event]),results);
 assert.deepEqual(await first('select event_data from ges_private.live_events where id=$1',[publication]),history);
 assert.equal(await first('select display_name from ges_private.live_players where event_id=$1',[publication]),'Active golfer');
 console.log('Roster removal keeps customer records, archived players and historical results. Open-event and cross-group selections are rejected.');
}finally{
 await db.close();
}
