import {PGlite} from '@electric-sql/pglite';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {randomUUID as uid} from 'node:crypto';
const db=new PGlite();
try{
 await db.exec(`create role anon;create role authenticated;create schema auth;create schema ges_private;
 create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
 create table public.ges_groups(id uuid primary key,enabled boolean default true,archived_at timestamptz,setup_status text default 'active',owner_id uuid);
 create table public.ges_players(id uuid primary key,group_id uuid,name text,active boolean default true);
 create table ges_private.live_events(id uuid primary key,group_id uuid,name text,event_data jsonb);
 create function public.ges_can_access(gid uuid) returns boolean language sql stable as $$select owner_id=auth.uid() from public.ges_groups where id=gid$$;`);
 await db.exec(fs.readFileSync(new URL('../../database/annual-seasons.sql',import.meta.url),'utf8'));
 const group=uid(),owner=uid(),outsider=uid(),ann=uid(),ben=uid(),casey=uid(),dana=uid();
 await db.query('insert into public.ges_groups(id,owner_id)values($1,$2)',[group,owner]);
 for(const [id,name] of [[ann,'Ann Example'],[ben,'Ben Example'],[casey,'Casey Example'],[dana,'Dana Example']])await db.query('insert into public.ges_players(id,group_id,name)values($1,$2,$3)',[id,group,name]);
 const ids=[];
 for(let i=0;i<8;i++){
  const id=uid();ids.push(id);const snapshot={version:2,eventId:id,finishedAt:'2026-02-28T00:00:00Z',rounds:[{day:1,date:'2026-02-0'+(i+1),eligible:true,players:[{id:ann,name:'Ann Example',points:30+i},...(i===0?[{id:ben,name:'Ben Example',points:40},{id:dana,name:'Dana Example',points:40}]:[])]}]};
  await db.query('insert into ges_private.live_events values($1,$2,$3,$4)',[id,group,'Synthetic event '+i,JSON.stringify({event:{awardedResults:snapshot}})]);
 }
 const call=async(action='load',rev=0,settings={})=>(await db.query('select public.golf_annual_season($1,2026,$2,$3,$4) v',[group,action,rev,JSON.stringify(settings)])).rows[0].v;
 await assert.rejects(()=>call());await db.query("select set_config('request.jwt.claim.sub',$1,false)",[outsider]);await assert.rejects(()=>call());
 await db.query("select set_config('request.jwt.claim.sub',$1,false)",[owner]);assert.equal((await call()).revision,0);assert.equal((await db.query('select count(*)::int n from ges_private.annual_seasons')).rows[0].n,0,'Loading creates no season data');
 const settings={drop:5,eventIds:ids};await assert.rejects(()=>call('save',0,{drop:6,eventIds:ids}));await assert.rejects(()=>call('save',0,{drop:5,eventIds:[ids[0],ids[0]]}));await assert.rejects(()=>call('save',0,{drop:5,eventIds:[uid()]}));
 const saved=await call('save',0,settings);assert.equal(saved.revision,1);assert.deepEqual((await call()).settings,settings);await assert.rejects(()=>call('save',0,settings));
 const finished=await call('award',1,settings);assert(finished.award.awardedAt);assert.equal(finished.award.count,3);assert.equal(finished.award.rounds.length,8);
 const rows=finished.award.rows;assert.equal(rows.find(p=>p.id===ann).total,108);assert.equal(rows.find(p=>p.id===ben).total,40);assert.equal(rows.find(p=>p.id===ben).scores.filter(s=>s.missed&&s.counted).length,2,'Absences beyond the five drops remain counted zeros');assert.equal(rows.find(p=>p.id===ben).rank,rows.find(p=>p.id===dana).rank);assert.equal(rows.find(p=>p.id===casey).total,0);
 assert.deepEqual((await call('award',1,settings)).award,finished.award,'A lost award reply can be retried safely');await assert.rejects(()=>call('save',finished.revision,{drop:1,eventIds:ids}));
 await db.query("update public.ges_players set name='Renamed later',active=false where id=$1",[ann]);assert.deepEqual((await call()).award,finished.award,'Later membership edits cannot change the awarded table');
 await assert.rejects(()=>db.query('delete from ges_private.annual_seasons'));await assert.rejects(()=>db.query("update ges_private.annual_seasons set award='{}'"));
 await db.exec('set role anon');await assert.rejects(()=>call());
 console.log('Annual settings persist; group/anonymous isolation, CAS, server-derived best y−5, excess-absence zeros, shared ties, immutable award and lost-reply retry passed.');
}finally{await db.close();}
