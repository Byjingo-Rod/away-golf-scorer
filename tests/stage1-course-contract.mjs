import assert from 'node:assert/strict';
import {createGroupApi} from '../products/golf-event-scorer-assets/group-api.mjs';
let master=new Map([['c',{id:'c',data:{name:'Course',country:'Australia'},revision:8,reference_revision:3}]]),requests=[],rpcCalls=[],failLink=false,confirmation,creationRace=false;
globalThis.fetch=async(url,options)=>{
 assert.equal(url,'https://rlkyibpyezzoadowcdre.supabase.co/functions/v1/master-courses');
 const req=JSON.parse(options.body);requests.push(req);let data;
 if(req.action==='load')data={courses:[...master.values()]};
 else if(req.action==='get')data=master.get(req.args.id)||null;
 else if(req.action==='save'){
  const old=master.get(req.args.id);assert.equal(req.args.revision,old?.revision??null);
  data={id:req.args.id,data:req.args.data,revision:old?old.revision+1:1,reference_revision:old?old.reference_revision+1:1};master.set(data.id,data);
  if(creationRace){creationRace=false;return Response.json({error:'Another device created this course',code:'PT409'},{status:409});}
 }else throw Error('Unexpected master action');
 return Response.json({data});
};
const api=createGroupApi({auth:{getSession:async()=>({data:{session:{access_token:'session'}}})},rpc:async(name,args)=>{
 rpcCalls.push({name,args});if(name==='ges_master_course_confirmations')return {data:[]};
 if(name==='ges_refresh_away_course_reference')return {data:master.get(args.p_course_id.startsWith('away-')?args.p_course_id.slice(5):'ges-'+args.p_course_id).reference_revision};
 if(name==='ges_set_master_course_confirmation'){confirmation=args;return {data:null};}
 if(name==='ges_review_requested_course'){if(failLink){failLink=false;return {error:Object.assign(Error('Setup changed'),{code:'40001'})};}return {data:null};}
 throw Error('Unexpected RPC '+name);
}},'https://rlkyibpyezzoadowcdre.supabase.co');
const [course]=await api.courses();assert.equal(course.revision,3);assert.equal(course.masterRevision,8);
const saved=await api.saveConfirmedCourse(course,'Course',{country:'Australia'},true);assert.equal(requests.at(-1).args.revision,8);assert.equal(confirmation.p_revision,9);assert.equal(saved.revision,4);assert.equal(saved.masterRevision,9);
// A lost link response must never create a duplicate accepted course.
const group={id:'g',setup_revision:1},request={key:'name:new',name:'New Course'};
failLink=true;await assert.rejects(()=>api.createRequestedCourse(group,request),/Setup changed/);
const created=[...master.keys()].find(k=>k.startsWith('ges-request-'));assert(created);
const id=await api.createRequestedCourse(group,request);assert.equal(id,created.slice(4));assert.equal(requests.filter(r=>r.action==='save'&&r.args.id===created).length,1);
assert.equal(rpcCalls.filter(r=>r.name==='ges_create_requested_course').length,0,'retired writer must never be used');
assert.equal(await api.createRequestedCourse(group,{course_id:'already-linked'}),'already-linked');
creationRace=true;const raced=await api.createRequestedCourse(group,{key:'name:race',name:'Concurrent Course'});
assert(master.has('ges-'+raced),'a concurrent creation is reused after PT409');
assert.equal(requests.filter(r=>r.action==='save'&&r.args.id==='ges-'+raced).length,1);
console.log('Course client contract: independent master/snapshot revisions, single-master creation, deterministic retry and existing-course reuse passed.');

master.set('oatlands',{id:'oatlands',data:{name:'Oatlands GC'},revision:1,reference_revision:1});
const saves=requests.filter(r=>r.action==='save').length;
assert.equal(await api.createRequestedCourse(group,{key:'name:oatlands',name:'Oatlands'}),'away-oatlands');
assert.equal(requests.filter(r=>r.action==='save').length,saves,'short club names reuse the existing master');
master.set('other-oatlands',{id:'other-oatlands',data:{name:'Oatlands Golf Club'},revision:1,reference_revision:1});
await assert.rejects(()=>api.createRequestedCourse(group,{key:'name:oatlands',name:'Oatlands'}),/More than one/);
