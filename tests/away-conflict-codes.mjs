import {PGlite} from './database/node_modules/@electric-sql/pglite/dist/index.js';
import assert from 'node:assert/strict';
import fs from 'node:fs';
const rows=JSON.parse(fs.readFileSync('database/conflict-repair/away-before.json','utf8'));
const db=new PGlite();
try{
 await db.exec(`create role anon;create role authenticated;create schema away_course_private;
 create table public.away_events(id uuid primary key,organiser_id uuid,name text,event_data jsonb,revision bigint,status text,updated_at timestamptz);
 create table public.away_round_scores(event_id uuid,day integer,scorer_player_id text,score_data jsonb,revision bigint,updated_at timestamptz);
 create table public.away_master_courses(id text primary key,data jsonb,revision bigint,updated_by uuid,updated_at timestamptz);
 create table away_course_private.administrators(user_id uuid);`);
 await db.exec(fs.readFileSync('database/safe-saves/common.sql','utf8'));
 for(const row of rows)await db.exec(row.definition);
 const query=`select p.oid,pg_get_functiondef(p.oid) as definition,p.proowner,p.prosecdef,p.proconfig,p.proacl::text as acl from pg_proc p join pg_namespace n on n.oid=p.pronamespace where p.prokind='f' and n.nspname in ('public','away_course_private','golf_safe_private')`;
 const before=(await db.query(query)).rows;
 await db.exec(fs.readFileSync('supabase/migrations/20261117021628_application_conflict_http409.sql','utf8'));
 const after=(await db.query(query)).rows;
 for(const original of before){const actual=after.find(f=>f.oid===original.oid);assert.equal(actual.definition,original.definition.replace(/(errcode\s*=\s*)'40001'/gi,"$1'PT409'"));for(const field of ['proowner','prosecdef','proconfig','acl'])assert.deepEqual(actual[field],original[field]);}
 await db.exec(`insert into away_course_private.administrators values('00000000-0000-0000-0000-000000000001');insert into public.away_master_courses(id,data,revision)values('course','{"name":"Accepted"}',4);`);
 await assert.rejects(db.query(`select away_course_private.write_master_course('course','{"name":"Incoming"}',3,'test',true,'test')`),e=>e.code==='PT409');
 assert.equal((await db.query("select data->>'name' as name from public.away_master_courses where id='course'")).rows[0].name,'Accepted');
 console.log('Away: all six real function definitions preserve guards and privileges; stale master-course edits return PT409 and preserve accepted data.');
}finally{await db.close();}
