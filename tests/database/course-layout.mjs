import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';import {openTestDatabase} from './harness.mjs';
const {db}=await openTestDatabase(true);let checks=0;
const module=fs.readFileSync(new URL('../../course-layout.js',import.meta.url),'utf8'),ctx={window:{}};vm.createContext(ctx);vm.runInContext(module,ctx);const L=ctx.window.GolfCourseLayout;
const base={par:Array(18).fill(4),index:Array.from({length:18},(_,i)=>`${i+1}/${i+19}`),metres:Array(18).fill(350)};
const change={out:3,replacement:19,placement:'before',beside:11,indexMode:'inherit',ratingMode:'retain',details:{'men:middle':{par:3,length:''}}};
const layout={revision:'test-revision',courseId:'synthetic',changes:[change]};
async function value(sql,args=[]){return (await db.query(sql,args)).rows[0].v;}
async function reject(sql,args=[]){await assert.rejects(()=>db.query(sql,args));checks++;}
try{
 for(const c of [change,{...change,out:14,replacement:14,placement:'keep'},{...change,out:8,replacement:19,placement:'before',beside:1},{...change,placement:'after',beside:18}]){
  const l={...layout,changes:[c]},js=L.sequence(l),sql=await value('select golf_safe_private.layout_sequence($1) v',[JSON.stringify(l)]);
  assert.deepEqual(JSON.parse(JSON.stringify(js)),sql);const card=await value('select golf_safe_private.layout_card($1,$2,$3) v',[JSON.stringify(base),JSON.stringify(l),'men:middle']);assert.deepEqual(card,JSON.parse(JSON.stringify(L.card(base,l,'men:middle'))));checks+=2;
 }
 assert.equal(L.sequence(layout)[9].physical,19);assert.equal(L.sequence(layout)[9].eclectic,3);checks+=2;
 const modified=L.card(base,layout,'men:middle');assert.equal(modified.par[9],3);assert.equal(modified.index[9],'3/21');assert.equal(modified.metres[9],'');checks+=3;
 const points=Array(18).fill(1);points[9]=4;assert.equal(L.eclectic(points,layout)[2],4);assert.equal(L.playingHole(layout,3),10);checks+=2;
 for(const bad of [{...change,replacement:10},{...change,beside:3},{...change,details:{'men:middle':{par:'',length:''}}},{...change,details:{'men:middle':{par:3,length:-1}}},{...change,indexMode:'club',indexes:{'men:middle':Array(18).fill(1)}}]){
  assert.throws(()=>L.card(base,{...layout,changes:[bad]},'men:middle'));await reject('select golf_safe_private.layout_card($1,$2,$3) v',[JSON.stringify(base),JSON.stringify({...layout,changes:[bad]}),'men:middle']);
 }
 // Real live tables/trigger safeguards in an isolated database, never production.
 const eid='00000000-0000-4000-8000-000000000099';
 const doc={id:'synthetic',name:'Synthetic',teeScorecards:{middle:base},teeDetails:{middle:{slope:113,scratch:72,par:72}}};
 let plan={days:2,locked:true,course1:'synthetic',course2:'synthetic',competitions:['single'],confirmed:['a','b','c','d'],groupSetup:{day1:{groups:[['a','b','c','d']],starts:[1]},day2:{groups:[['a','b','c','d']],starts:[1]}},dailyHandicaps:{day1:{a:0,b:0,c:0,d:0},day2:{a:0,b:0,c:0,d:0}},startHoles:{day1:[1],day2:[1]},courseLayouts:{day2:layout}};
 await value('select golf_safe_private.layout_validate($1,$2) v',[JSON.stringify(plan),JSON.stringify([doc])]);checks++;
 // The trigger function itself is exercised on a disposable mirror of the live table;
 // it retains the actual production score lookup and row-lock path.
 await db.exec('create table ges_private.layout_test_events(id uuid,name text,status text,event_data jsonb,group_id uuid,join_code text);create trigger test_guard before insert or update of event_data on ges_private.layout_test_events for each row execute function golf_safe_private.protect_layout();');
 await db.query("insert into ges_private.layout_test_events(id,name,status,event_data,group_id,join_code) values($1,'Layout test','locked',$2,'00000000-0000-4000-8000-000000000002','LTEST')",[eid,JSON.stringify({event:plan,courses:[doc]})]);checks++;
 const before=JSON.stringify(plan.courseLayouts.day2);plan.courseLayouts.day2.changes[0].details['men:middle'].par=5;
 await reject('update ges_private.layout_test_events set event_data=$1 where id=$2',[JSON.stringify({event:plan,courses:[doc]}),eid]);
 plan.courseLayouts.day2=JSON.parse(before);delete plan.courseLayouts.day2;await reject('update ges_private.layout_test_events set event_data=$1 where id=$2',[JSON.stringify({event:plan,courses:[doc]}),eid]);
 console.log('Course layout checks passed:',checks);
}catch(e){console.error('Course layout:',e.message,e.code,e.where||'');process.exitCode=1;}finally{await db.close();}
