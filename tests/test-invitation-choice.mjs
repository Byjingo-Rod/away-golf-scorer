import {readBoundedText} from '../supabase/functions/_shared/bounded-body.ts';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
let handler,owner=true,called=[],generated=0;
const client={auth:{getUser:async()=>({data:{user:{id:'owner',is_anonymous:false}}}),admin:{generateLink:async args=>{generated++;return {data:{user:{id:'customer'},properties:{action_link:'https://example.test/verify?redirect_to='+encodeURIComponent(args.options.redirectTo)}}};}}},rpc:async(name,args)=>{if(name==='ges_is_owner')return {data:owner};called.push({name,args});return {data:{id:'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',customer_no:args.p_is_test?null:'006-2026',is_test_customer:args.p_is_test}};}};
const ctx={readBoundedText,TextEncoder,Request,Response,JSON,Set,String,RegExp,URL,encodeURIComponent,Deno:{env:{get:key=>'fixture-'+key},serve:fn=>handler=fn},createClient:()=>client};vm.createContext(ctx);
const source=fs.readFileSync('supabase/functions/customer-invitation/index.ts','utf8').replace(/^import .*;\n/gm,'').replace('(req:Request)','(req)').replace('(body:unknown,status=200)','(body,status=200)').replace(/Deno\.env\.get\(([^)]+)\)!/g,'Deno.env.get($1)');vm.runInContext(source,ctx);
const input={email:'organiser@example.test',organiserName:'A Normal Name',requestId:'12345678-1234-1234-1234-123456789abc'};
const request=body=>new Request('https://example.test/functions/customer-invitation',{method:'POST',headers:{authorization:'Bearer fixture',origin:'https://app.golfeventscorer.com','content-type':'application/json'},body:JSON.stringify(body)});
for(const choice of [true,false,undefined]){called=[];const body={...input,...(choice===undefined?{}:{isTest:choice})};const response=await handler(request(body));assert.equal(response.status,200);assert.equal(called[0].name,'ges_prepare_testable_organiser_invitation');assert.equal(called[0].args.p_is_test,choice===true);const result=await response.json();assert.equal(new URL(result.link).searchParams.get('redirect_to'),'https://app.golfeventscorer.com/groups.html?group=aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa');assert.equal(result.group.customer_no,choice===true?null:'006-2026');}
const before=generated;assert.equal((await handler(request({...input,isTest:'true'}))).status,400);assert.equal(generated,before);owner=false;assert.equal((await handler(request({...input,isTest:true}))).status,403);assert.equal(generated,before);
const html=fs.readFileSync('products/golf-event-scorer-assets/groups.html','utf8'),groups=fs.readFileSync('products/golf-event-scorer-assets/groups.mjs','utf8');assert(html.includes('id="inviteIsTest" type="checkbox"'));assert(html.includes('Test invitation — do not allocate a customer number'));assert(html.includes('<script src="course-categories.js"></script>'));assert(html.indexOf('course-categories.js')<html.indexOf('groups.mjs'));assert(groups.includes("isTest:$('inviteIsTest').checked"));assert(groups.includes("['inviteEmail','inviteOrganiserName','inviteIsTest']"));
console.log('Passed: explicit test checkbox, boolean transport, default normal invitations, invalid values, owner-only endpoint and fresh request when test choice changes.');

assert(html.includes('<h3>Prepare invitation email</h3>'));
assert(html.includes('id="createInvitationLink">Create secure invitation link</button>'));
assert(html.includes('<h3>Choose how to use the invitation email</h3>'));
assert(!html.includes('<button>Prepare invitation email</button>'));

owner=true;assert.equal((await handler(request({...input,padding:'x'.repeat(12001)}))).status,413);assert.equal(generated,before);
const readySetup={groupName:'Oatlands DEMO',golferCount:50,courses:[{id:'away-ready',revision:1}]};
called=[];const readyResponse=await handler(request({...input,isTest:true,readySetup}));assert.equal(readyResponse.status,200);assert.equal(called[0].name,'ges_prepare_ready_invitation');assert.equal(called[0].args.p_golfer_count,50);assert.equal(called[0].args.p_courses[0].id,'away-ready');assert.equal((await readyResponse.json()).ready,true);
for(const change of [{golferCount:0},{golferCount:50.5},{courses:[]},{groupName:''},{courses:[{id:'away-ready',revision:'1'}]}])assert.equal((await handler(request({...input,readySetup:{...readySetup,...change}}))).status,400);
owner=false;assert.equal((await handler(request({...input,readySetup}))).status,403);
console.log('Ready invitation endpoint: validated allowance/courses/name, owner-only atomic RPC transport and existing invitation path passed.');
