import assert from 'node:assert/strict';
import fs from 'node:fs';
import {openTestDatabase} from './database/harness.mjs';
const migration=fs.readFileSync('supabase/migrations/20261117021628_application_conflict_http409.sql','utf8');
const {db}=await openTestDatabase(true,null,'20261116035414_owner_ready_invitation.sql');
const catalog=`select p.oid,n.nspname,p.proname,pg_get_functiondef(p.oid) as definition,p.proowner,p.prosecdef,p.proconfig,p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.prokind='f' and n.nspname in ('public','ges_private','golf_safe_private','golf_master_private','away_course_private','golf_catalogue_private')`;
try{
 const before=(await db.query(catalog)).rows,guards=before.filter(f=>/errcode\s*=\s*'40001'/i.test(f.definition));
 assert(guards.length>=20,'exercise the full application function catalog');
 await db.exec(migration);
 const after=(await db.query(catalog)).rows;
 for(const original of before){
  const actual=after.find(f=>f.oid===original.oid);assert(actual,original.proname);
  const expected=original.definition.replace(/(errcode\s*=\s*)'40001'/gi,"$1'PT409'");
  assert.equal(actual.definition,expected,original.nspname+'.'+original.proname+' changes only the error code');
  for(const field of ['proowner','prosecdef','proconfig','acl'])assert.deepEqual(actual[field],original[field],original.proname+' preserves '+field);
 }
 await db.exec(migration);assert.deepEqual((await db.query(catalog)).rows,after,'repeat application is harmless');
 console.log(`Application conflicts: ${guards.length} handlers corrected; every guard body, owner, privilege and search_path preserved; migration is idempotent.`);
}finally{await db.close();}
