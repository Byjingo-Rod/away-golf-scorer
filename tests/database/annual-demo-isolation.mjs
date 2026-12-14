import {PGlite} from '@electric-sql/pglite';import fs from 'node:fs';import assert from 'node:assert/strict';
const db=new PGlite(),group='00000000-0000-4000-8000-000000000001',owner='00000000-0000-4000-8000-000000000002',event='00000000-0000-4000-8000-000000000003';
try{
 await db.exec(`create role anon;create role authenticated;create schema auth;create schema ges_private;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table public.ges_groups(id uuid primary key,enabled boolean default true,archived_at timestamptz,setup_status text default 'active',owner_id uuid,is_test_customer boolean default false);
 create table public.ges_players(id uuid,group_id uuid,name text);create table ges_private.live_events(id uuid primary key,group_id uuid,name text,event_data jsonb);
 create function public.ges_can_access(gid uuid) returns boolean language sql stable as $$select owner_id=auth.uid() from public.ges_groups where id=gid$$;`);
 await db.exec(fs.readFileSync(new URL('../../database/annual-seasons.sql',import.meta.url),'utf8'));
 const file=fs.readdirSync(new URL('../../supabase/migrations/',import.meta.url)).find(f=>f.endsWith('_demo_data_isolation.sql')),sql=fs.readFileSync(new URL('../../supabase/migrations/'+file,import.meta.url),'utf8');
 await db.exec(sql.slice(sql.indexOf('create or replace function ges_private.is_demonstration_event'),sql.indexOf('create or replace function public.golf_finish_awarded_event')));
 await db.exec(sql.slice(sql.indexOf('create or replace function public.golf_annual_season')));
 await db.query('insert into public.ges_groups(id,owner_id)values($1,$2)',[group,owner]);await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
 const snapshot={version:2,finishedAt:'receipt',test:false,rounds:[{day:1,date:'2026-01-01',eligible:true,players:[]}]};
 await db.query('insert into ges_private.live_events values($1,$2,$3,$4)',[event,group,'DEMO club round',JSON.stringify({event:{awardedResults:snapshot}})]);
 const save=()=>db.query("select public.golf_annual_season($1,2026,'save',0,$2)",[group,JSON.stringify({drop:1,startMonth:"01",months:12,eventIds:[event]})]);
 await assert.rejects(save,/no verified finished/,'Legacy DEMO snapshot claiming test=false must be rejected');
 for(const flag of [{demonstration:true},{demoBatch:'batch'},{testMode:true}]){
  await db.query("update ges_private.live_events set name='Renamed round',event_data=$1",[JSON.stringify({event:{...flag,awardedResults:snapshot}})]);await assert.rejects(save,/no verified finished/);
 }
 await db.query("update ges_private.live_events set event_data=$1",[JSON.stringify({event:{awardedResults:snapshot}})]);await db.query('update public.ges_groups set is_test_customer=true');await assert.rejects(save,/no verified finished/);
 await db.query('update public.ges_groups set is_test_customer=false');await save();
 console.log('Annual server selection rejects legacy DEMO names, renamed explicit flags and test customers even with test=false snapshots; genuine finished rounds remain selectable.');
}finally{await db.close();}
