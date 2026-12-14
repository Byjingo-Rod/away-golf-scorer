import assert from 'node:assert/strict';
import {randomUUID as uid} from 'node:crypto';
import {openTestDatabase} from './harness.mjs';
const {db}=await openTestDatabase(true),q=(s,p=[])=>db.query(s,p),value=async(s,p=[])=>Object.values((await q(s,p)).rows[0])[0];
try{
 const owner=uid(),customer=uid(),other=uid(),request=uid();
 for(const [id,email] of [[owner,'owner@example.invalid'],[customer,'ready@example.invalid'],[other,'other@example.invalid']])await q('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())',[id,email]);
 await q('insert into public.ges_owners(user_id) values($1)',[owner]);
 const card={par:Array(18).fill(4),index:Array.from({length:18},(_,i)=>(i+1)+'/'+(i+19)),metres:Array(18).fill(350)},doc={name:'Ready course',country:'Australia',available:true,teeDetails:{middle:{colour:'White',slope:113,scratch:72,par:72}},teeScorecards:{middle:card}};
 await db.exec('set role service_role');await value('select public.ges_project_master_courses($1)',[JSON.stringify([{id:'ready',data:doc,revision:1},{id:'pending',data:{name:'Incomplete'},revision:1}])]);await db.exec('reset role');
 await q("insert into ges_private.course_confirmations(course_id,revision,confirmed_by,confirmed_at) select id,revision,$1,now() from public.ges_courses where id='away-ready'",[owner]);
 const course=(await q("select id,revision from public.ges_courses where id='away-ready'")).rows[0];course.revision=Number(course.revision);
 await q("select set_config('request.jwt.claim.sub',$1,false)",[other]);await db.exec('set role authenticated');
 const prepare=(req=request,cs=[course],count=50,name='Oatlands demo')=>value('select public.ges_prepare_ready_invitation($1,$2,$3,$4,true,$5,$6,$7::jsonb)',[req,customer,'ready@example.invalid','Synthetic Organiser',name,count,JSON.stringify(cs)]);
 await assert.rejects(()=>prepare(),/Owner access/);await assert.rejects(()=>value('select public.ges_ready_invitation_courses()'),/Owner access/);
 await q("select set_config('request.jwt.claim.sub',$1,false)",[owner]);
 assert.equal((await value('select public.ges_ready_invitation_courses()')).length,1);
 await assert.rejects(()=>prepare(request,[{id:'away-pending',revision:1}]),/confirmed|changed/i);assert.equal(Number(await value('select count(*) from public.ges_groups')),0,'failed readiness leaves no group or membership');
 await assert.rejects(()=>prepare(request,[{...course,revision:999}]),/Course changed/);
 const result=await prepare();assert.equal(result.setup_status,'active');assert.equal(result.golfer_count,50);assert.equal(result.customer_no,null);assert.equal(result.is_test_customer,true);assert.equal(result.name,'TEST - Oatlands demo');
 assert.equal((await prepare()).id,result.id,'same request is idempotent');
 await assert.rejects(()=>prepare(request,[course],30),/different requirements/);await assert.rejects(()=>prepare(uid(),[course],50,'Different group'),/customer group/);
 assert.equal(Number(await value('select count(*) from public.ges_groups')),1);assert.equal(Number(await value('select count(*) from public.ges_organisers')),1);
 await q("select set_config('request.jwt.claim.sub',$1,false)",[customer]);
 const event=await value("select public.ges_create_event($1,'Immediate planning','2026-12-01',50)",[result.id]);assert(event,'customer can create event without setup submission');
 assert.equal((await value('select public.ges_course_requests($1)',[result.id]))[0].confirmed,true);
 await assert.rejects(()=>prepare(),/Owner access/);
 console.log('Ready invitation database: owner-only creation, 50-player immediate planning, confirmed courses, TEST numbering, idempotency, stale/incomplete rollback and existing-customer protection passed.');
}finally{await db.close();}
