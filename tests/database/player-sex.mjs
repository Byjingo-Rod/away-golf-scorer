import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {openTestDatabase} from './harness.mjs';
const {db}=await openTestDatabase(true);
try{
 const id=randomUUID();await db.query("insert into public.ges_groups(id,name,setup_status,golfer_count) values($1,'Sex import test','active',50)",[id]);
 const row={firstName:'Test',lastName:'Golfer',registration:'0001234',gaCategory:'women',noOfficialHandicap:false};
 const clean=async r=>(await db.query('select ges_private.validate_player_list($1::jsonb,50) x',[JSON.stringify(r)])).rows[0].x;
 assert.equal((await clean([row]))[0].gaCategory,'women');
 await assert.rejects(()=>clean([{...row,gaCategory:'invalid'}]),/Sex must/);
 await db.query('select ges_private.apply_player_list($1,$2::jsonb)',[id,JSON.stringify(await clean([row]))]);
 await db.query("update public.ges_players set ga=12.3,details=details||'{\"email\":\"private@example.invalid\"}' where group_id=$1",[id]);
 const get=async()=>(await db.query('select * from public.ges_players where group_id=$1',[id])).rows[0];
 const before=await get();assert.equal(before.details.gaCategory,'women');
 await db.query('select ges_private.apply_player_list($1,$2::jsonb)',[id,JSON.stringify(await clean([{...row,gaCategory:'men'}]))]);
 const after=await get();assert.equal(after.id,before.id);assert.equal(after.details.gaCategory,'men');assert.equal(after.details.email,'private@example.invalid');assert.equal(Number(after.ga),12.3);
 const {gaCategory,...old}=row;await db.query('select ges_private.apply_player_list($1,$2::jsonb)',[id,JSON.stringify(await clean([old]))]);assert.equal((await get()).details.gaCategory,'men');
 assert.equal((await db.query("select has_function_privilege('anon','ges_private.apply_player_list(uuid,jsonb)','execute') allowed")).rows[0].allowed,false);
 const withOptional=await clean([{...old,ga:-2.5,email:'updated@example.invalid'},
   {firstName:'No',lastName:'Handicap Entered'}]);
 await db.query('select ges_private.apply_player_list($1,$2::jsonb)',[id,JSON.stringify(withOptional)]);
 const both=(await db.query('select name,ga,details from public.ges_players where group_id=$1 order by name',[id])).rows;
 assert.equal(both[0].ga,null);
 assert.equal(both[0].details.registration,'');
 assert.equal(both[0].details.noOfficialHandicap,false);
 assert.equal(Number(both[1].ga),-2.5);
 assert.equal(both[1].details.email,'updated@example.invalid');
 console.log('Player sex survives validation, insert and update; old imports preserve sex, GA and contacts; private helper remains inaccessible.');
}finally{await db.close();}
