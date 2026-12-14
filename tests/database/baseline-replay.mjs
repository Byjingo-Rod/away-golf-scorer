// Frozen Stage 0 schema replay remains independent of later migrations.
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {openTestDatabase} from './harness.mjs';
const {db,catalog}=await openTestDatabase();
try{
 const result=await db.query(`select count(*)::int as n from pg_constraint where contype <> 'n' and connamespace in(select oid from pg_namespace where nspname=any($1))`,[catalog.schemas.map(s=>s.name)]);
 assert.equal(result.rows[0].n,catalog.constraints.length,'all constraints replayed');
 const triggers=await db.query(`select count(*)::int n from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where not t.tgisinternal and n.nspname=any($1)`,[catalog.schemas.map(s=>s.name)]);
 assert.equal(triggers.rows[0].n,catalog.triggers.length);
 const policies=await db.query(`select count(*)::int n from pg_policies where schemaname=any($1)`,[catalog.schemas.map(s=>s.name)]);
 assert.equal(policies.rows[0].n,catalog.policies.length);
 // A direct private-table request remains denied even with the API role.
 for(const role of ['anon','authenticated']){
  await db.exec('set role '+role);
  await assert.rejects(db.query('select * from ges_private.live_events'),/permission denied/);
  await db.exec('reset role');
 }
 const sql=fs.readFileSync(new URL('baseline-smoke.sql',import.meta.url),'utf8');
 await db.exec(sql);
 console.log(`Baseline replay passed: ${catalog.tables.length} tables, ${catalog.functions.length} functions, ${catalog.constraints.length} constraints, ${catalog.triggers.length} triggers and ${catalog.policies.length} policies; actual-role private denial, cross-group isolation and idempotent publication.`);
}finally{await db.close();}
