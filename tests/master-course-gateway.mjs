import assert from 'node:assert/strict';
import {handle} from '../supabase/functions/master-courses/gateway.ts';
const env=k=>({SUPABASE_URL:'https://ges.test',SUPABASE_ANON_KEY:'public-key',SUPABASE_SERVICE_ROLE_KEY:'server-only-secret'})[k];
let calls=[],user={id:'customer',email_confirmed_at:'now',is_anonymous:false},permission={discovery:true,editor:true,owner:false,courseIds:['away-a']},bodyReceived,projected=[];
const rows=[{id:'a',revision:8,data:{id:'a',name:'Course A',teeScorecards:{middle:{par:[4]}}}}];
const send=async(url,options)=>{
 calls.push(url);
 if(url.endsWith('/auth/v1/user'))return Response.json(user,{status:user.id?200:401});
 if(url.endsWith('/ges_course_master_identity'))return Response.json(permission);
 if(url.endsWith('/golf_master_catalogue'))return Response.json([{id:'away-a',name:'Course A',master_revision:8,revision:3,details:{country:'Australia'}}]);
 if(url.endsWith('/ges_project_master_courses')){assert.equal(options.headers.apikey,'server-only-secret');const r=JSON.parse(options.body).p_rows;projected.push(...r);return Response.json(r.map(c=>({id:c.id,reference_revision:3,master_revision:c.revision})));}
 assert.equal(url,'https://qlxcpsbyfhgatujrqxkd.supabase.co/functions/v1/course-master');
 assert.equal(options.headers.Authorization,'Bearer customer.jwt');assert(!JSON.stringify(options).includes('server-only-secret'));
 bodyReceived=JSON.parse(options.body);
 if(bodyReceived.action==='load')return Response.json({data:{authority:'away-master-v3-two-card-rotation',courses:rows,proposals:[]}});
 if(bodyReceived.action==='save')return Response.json({data:{...rows[0],pending_approval:!permission.owner}});
 return Response.json({data:rows[0]});
};
const req=(body,token='customer.jwt',origin)=>new Request('https://ges.test/functions/v1/master-courses',{method:'POST',headers:{...(token?{Authorization:'Bearer '+token}:{}),...(origin?{Origin:origin}:{})},body:JSON.stringify(body)});
assert.equal((await handle(req({action:'load'},''),env,send)).status,401);assert.equal(calls.length,0);
assert.equal((await handle(req({action:'load'},'customer.jwt','https://evil.test'),env,send)).status,403);
user={};assert.equal((await handle(req({action:'load'}),env,send)).status,401);
user={id:'customer',email_confirmed_at:'now',is_anonymous:true};assert.equal((await handle(req({action:'load'}),env,send)).status,403);
user={id:'customer',email_confirmed_at:'now',is_anonymous:false};
permission={discovery:false,editor:false};assert.equal((await handle(req({action:'load',p_owner:true}),env,send)).status,403);
permission={discovery:true,editor:false,owner:false};let response=await handle(req({action:'load'}),env,send),data=await response.json();assert.equal(response.status,200);assert(data.data.metadataOnly);assert(!JSON.stringify(data).includes('teeScorecards'));assert.equal(projected.length,0);
assert.equal((await handle(req({action:'save',args:{id:'a'}}),env,send)).status,403);
permission={discovery:true,editor:true,owner:false,courseIds:['away-a']};
response=await handle(req({action:'load'}),env,send);data=await response.json();assert.equal(data.data.courses[0].revision,8);assert.equal(data.data.courses[0].reference_revision,3);assert.deepEqual(projected,rows);
response=await handle(req({action:'save',args:{id:'a'},p_owner:true,p_actor:'forged',p_source:'away'}),env,send);assert.equal(response.status,200);assert.deepEqual(bodyReceived,{action:'save',args:{id:'a'}});assert.equal((await response.json()).data.pending_approval,true);
for(const action of ['reviews','resolve','location','history'])assert.equal((await handle(req({action,args:{id:'a'}}),env,send)).status,403);
assert.equal((await handle(req({action:'save',args:{id:'b'}}),env,send)).status,403);
permission={discovery:true,editor:true,owner:true,courseIds:[]};assert.equal((await handle(req({action:'save',args:{id:'new'}}),env,send)).status,200);
assert.equal((await handle(req({action:'arbitrary_rpc'}),env,send)).status,400);
assert.equal((await handle(req({action:'save',args:[]}),env,send)).status,400);
assert.equal((await handle(req({action:'load',padding:'x'.repeat(300001)}),env,send)).status,413);
assert.equal((await handle(req({action:'load'}),env,async()=>{throw Error('Offline');})).status,503);
const before=calls.length;response=await handle(new Request('https://ges.test',{method:'OPTIONS'}),env,send);assert.equal(response.status,204);assert.equal(calls.length,before);
assert.equal(response.headers.get('Vary'),'Origin');
console.log('Verified GES gateway: fresh identity, pending name-only discovery, approved scope, server-derived roles, single Away writer, trusted projections, bounded payloads and network failure.');

const {createGroupApi}=await import('../products/golf-event-scorer-assets/group-api.mjs');
let catalogueCalls=0;
const catalogueRows=Array.from({length:71},(_,index)=>({id:'away-course-'+index,name:'Course '+index,revision:3,master_revision:8,details:{country:'Australia',available:true}}));
const groupApi=createGroupApi({rpc:async name=>{
 if(name==='golf_master_catalogue'){
  catalogueCalls++;
  return {data:catalogueRows,error:null};
 }
 throw new Error('Unexpected RPC: '+name);
}});
const choices=await groupApi.courseOptions();
assert.equal(catalogueCalls,1);assert.equal(choices.length,71);assert.equal(choices[0].id,'away-course-0');assert.equal(choices[0].masterRevision,8);assert.equal(choices[0].details.name,'Course 0');assert.equal(choices[0].details.available,true);assert(!('teeScorecards' in choices[0].details));
console.log('Verified setup course options retain all 71 metadata-only catalogue entries, without fetching an organiser-scoped Away course list.');
