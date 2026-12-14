import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import {readBoundedText} from '../_shared/bounded-body.ts';
const origins=new Set(['https://app.golfeventscorer.com','https://golf-event-scorer-development.byjingo.chatgpt.site']);
Deno.serve(async(req:Request)=>{
 const origin=req.headers.get('origin')||'';
 const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin','Access-Control-Allow-Origin':origins.has(origin)?origin:'https://app.golfeventscorer.com','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Access-Control-Allow-Methods':'POST,OPTIONS'};
 const response=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers});
 if(origin&&!origins.has(origin))return response({error:'Unapproved origin'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return response({error:'Use POST'},405);
 const authorization=req.headers.get('authorization')||'';
 if(!/^Bearer\s+\S+$/.test(authorization))return response({error:'Owner sign-in required'},401);
 const url=Deno.env.get('SUPABASE_URL')!;
 const caller=createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:identity,error:authError}=await caller.auth.getUser(authorization.slice(7));
 if(authError||!identity.user||identity.user.is_anonymous)return response({error:'Owner sign-in required'},401);
 const {data:owner,error:ownerError}=await caller.rpc('ges_is_owner');
 if(ownerError||owner!==true)return response({error:'Owner access required'},403);
 try{
  const input=await readBoundedText(req,12000);if(input.tooLarge)return response({error:'Invitation request is too large'},413);
  let body;try{body=JSON.parse(input.text);}catch{return response({error:'Invalid JSON request'},400);}
  const email=String(body.email||'').trim().toLowerCase();
  if(email.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))return response({error:'Enter a valid customer email address'},400);
  const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
  if(!uuid.test(body.requestId||'')||(body.groupId&&!uuid.test(body.groupId)))return response({error:'Invalid invitation request'},400);
  if(body.isTest!==undefined&&typeof body.isTest!=='boolean')return response({error:'Invalid test invitation choice'},400);
  const organiserName=String(body.organiserName||'').trim();
  if(organiserName.length>100)return response({error:'Enter the Customer Organiser’s Name (up to 100 characters)'},400);
  const name=String(body.name||'').trim();
  if(!organiserName&&!body.groupId&&(!name||name.length>120))return response({error:'Enter the customer Group Name'},400);
  if(body.isTest===true&&!organiserName)return response({error:'Enter the Customer Organiser’s Name for a test invitation'},400);
  const ready=body.readySetup;
  if(ready!==undefined&&(!ready||typeof ready!=='object'||Array.isArray(ready)||!organiserName||typeof ready.groupName!=='string'||!ready.groupName.trim()||ready.groupName.length>120||!Number.isInteger(ready.golferCount)||ready.golferCount<1||ready.golferCount>10000||!Array.isArray(ready.courses)||ready.courses.length<1||ready.courses.length>200||ready.courses.some(c=>!c||typeof c.id!=='string'||!c.id||c.id.length>200||!Number.isSafeInteger(c.revision)||c.revision<1)))return response({error:'Enter a Group Name, golfer allowance and confirmed courses for ready-to-plan access'},400);
  // Privileged credentials remain server-side. Fresh identity and owner checks above are mandatory.
  const admin=createClient(url,Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data:link,error:linkError}=await admin.auth.admin.generateLink({type:'magiclink',email,options:{redirectTo:'https://app.golfeventscorer.com/groups.html'}});
  if(linkError||!link?.user?.id||!link.properties?.action_link)return response({error:'Unable to prepare the sign-in link. Please try again.'},400);
  const {data:group,error:groupError}=ready ? await caller.rpc('ges_prepare_ready_invitation',{p_request_id:body.requestId,p_user_id:link.user.id,p_email:email,p_organiser_name:organiserName,p_is_test:body.isTest===true,p_group_name:ready.groupName.trim(),p_golfer_count:ready.golferCount,p_courses:ready.courses}) : organiserName ? await caller.rpc('ges_prepare_testable_organiser_invitation',{p_request_id:body.requestId,p_user_id:link.user.id,p_email:email,p_organiser_name:organiserName,p_is_test:body.isTest===true}) : await caller.rpc('ges_prepare_customer_invitation',{p_request_id:body.requestId,p_user_id:link.user.id,p_email:email,p_group_id:body.groupId||null,p_name:name});
  if(groupError)return response({error:groupError.message},400);
  if(!group?.id||!uuid.test(group.id))return response({error:'Unable to identify the customer setup. Please retry this invitation.'},400);
  const setupUrl='https://app.golfeventscorer.com/groups.html?group='+encodeURIComponent(group.id);
  // Generate the delivered link only after the idempotent customer setup exists.
  const {data:targetLink,error:targetError}=await admin.auth.admin.generateLink({type:'magiclink',email,options:{redirectTo:setupUrl}});
  if(targetError||targetLink?.user?.id!==link.user.id||!targetLink?.properties?.action_link)return response({error:'Unable to prepare the customer-specific sign-in link. Retry this invitation.'},400);
  const destination=new URL(targetLink.properties.action_link).searchParams.get('redirect_to');
  if(destination!==setupUrl)return response({error:'Customer-specific sign-in redirects are not configured. Contact the owner; no invitation link was prepared.'},400);
  return response({email,link:targetLink.properties.action_link,setupUrl,group,...(ready?{ready:true,courses:group.courses||[]}: {})});
 }catch{return response({error:'Unable to prepare the invitation. Please refresh and try again.'},400);}
});
