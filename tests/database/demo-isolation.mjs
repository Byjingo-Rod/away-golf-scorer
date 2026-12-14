import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';import assert from 'node:assert/strict';
const db=new PGlite();
try{
 await db.exec("create role anon;create role authenticated;create schema ges_private;create table public.ges_groups(id uuid primary key,is_test_customer boolean default false);insert into public.ges_groups values('00000000-0000-4000-8000-000000000001',false),('00000000-0000-4000-8000-000000000002',true);");
 const sql=fs.readFileSync(new URL('../../supabase/migrations/20261113045837_demo_data_isolation.sql',import.meta.url),'utf8');
 await db.exec(sql.slice(sql.indexOf('create or replace function ges_private.is_demonstration_event'),sql.indexOf('create or replace function public.golf_finish_awarded_event')));
 const check=async(name,data={})=>(await db.query("select ges_private.is_demonstration_event('00000000-0000-4000-8000-000000000001',$1,$2) v",[name,JSON.stringify(data)])).rows[0].v;
 assert.equal(await check('Club round'),false);assert.equal(await check('Latest tournament'),false);
 for(const name of ['DEMO club round','Club TEST round','Demonstration'])assert.equal(await check(name),true);
 for(const event of [{testMode:true},{ridgeTestMode:true},{demonstration:true},{demoBatch:'batch'},{awardedResults:{test:true}}])assert.equal(await check('Renamed',{event}),true);
 assert.equal(await check('Renamed',{players:[{id:'synthetic',demoBatch:'batch'}]}),true);
 assert.equal(await check('Club round',{event:{testMode:false,demonstration:false}}),false);
 assert.equal((await db.query("select ges_private.is_demonstration_event('00000000-0000-4000-8000-000000000002','Club round','{}') v")).rows[0].v,true);
 assert(sql.includes('not ges_private.is_demonstration_event(group_id,name,event_data)'),'Annual validation must recheck legacy event classification');
 await db.exec('set role anon');await assert.rejects(()=>check('DEMO'));
 console.log('Database DEMO classification: names, flags, tagged payloads, retained test flag, real-event negatives and private-function access passed.');
}finally{await db.close();}
