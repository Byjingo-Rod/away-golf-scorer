import {createClient} from 'npm:@supabase/supabase-js@2.57.4';
import webpush from 'npm:web-push@3.6.7';
const allowed=new Set(['https://app.golfeventscorer.com','https://golf-event-scorer-development.byjingo.chatgpt.site']);
export function validSubscription(s:any){
 try {const u=new URL(s.endpoint);const h=u.hostname;return u.protocol==='https:'&&!u.username&&!u.password&&!u.port&&s.endpoint.length<=4096&&(h==='fcm.googleapis.com'||h==='updates.push.services.mozilla.com'||h.endsWith('.notify.windows.com')||h.endsWith('.wns.windows.com')||h==='web.push.apple.com')&&/^[A-Za-z0-9_-]{87}$/.test(s.keys?.p256dh||'')&&/^[A-Za-z0-9_-]{22}$/.test(s.keys?.auth||'');}catch{return false;}
}
export async function handle(req:Request){
 const origin=req.headers.get('origin')||'';
 const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin','Access-Control-Allow-Origin':allowed.has(origin)?origin:'https://app.golfeventscorer.com','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Access-Control-Allow-Methods':'POST,OPTIONS'};
 const reply=(v:unknown,status=200)=>new Response(JSON.stringify(v),{status,headers});
 if(origin&&!allowed.has(origin))return reply({error:'Unapproved origin'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
 if(req.method!=='POST')return reply({error:'Use POST'},405);
 try{
 const raw=await req.text();if(raw.length>12000)return reply({error:'Request too large'},413);const body=JSON.parse(raw);
 const url=Deno.env.get('SUPABASE_URL')!,service=Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
 const admin=createClient(url,service,{auth:{persistSession:false,autoRefreshToken:false}});
 const call=async(action:string,args:any={})=>{const {data,error}=await admin.rpc('ges_push_service',{p_action:action,p_args:args});if(error)throw Error('Notification service unavailable');return data;};
 const config=await call('config');if(!config?.public_key)return reply({error:'Notifications are not configured'},503);
 if(body.action==='deliver'){
  const given=req.headers.get('x-notification-secret')||'';if(given.length!==config.webhook_secret.length||given!==config.webhook_secret)return reply({error:'Service access required'},403);
  webpush.setVapidDetails('mailto:rodneyruston@gmail.com',config.public_key,config.private_key);
  let count=0;
  for(let i=0;i<10;i++){
   const job=await call('claim');if(!job)break;let retry=false;
   for(const subscription of job.subscriptions){
    if(!validSubscription(subscription)){await call('expired',{endpoint:subscription.endpoint});continue;}
    try{await webpush.sendNotification(subscription,JSON.stringify(job.payload),{TTL:86400,urgency:'normal',timeout:10000});await call('delivered',{job_id:job.id,endpoint:subscription.endpoint});count++;}
    catch(error){if([404,410].includes((error as any).statusCode))await call('expired',{endpoint:subscription.endpoint});else retry=true;}
   }
   await call('finish',{job_id:job.id,retry});
  }
  return reply({ok:true,delivered:count});
 }
 const authorization=req.headers.get('authorization')||'';if(!/^Bearer\s+\S+$/.test(authorization))return reply({error:'Owner sign-in required'},401);
 const caller=createClient(url,Deno.env.get('SUPABASE_ANON_KEY')!,{global:{headers:{Authorization:authorization}},auth:{persistSession:false,autoRefreshToken:false}});
 const {data:identity,error}=await caller.auth.getUser(authorization.slice(7));if(error||!identity.user||identity.user.is_anonymous)return reply({error:'Owner sign-in required'},401);
 const {data:owner,error:ownerError}=await caller.rpc('ges_is_owner');if(ownerError||owner!==true)return reply({error:'Owner access required'},403);
 if(body.action==='config')return reply({publicKey:config.public_key});
 if(!['subscribe','unsubscribe','test'].includes(body.action)||!validSubscription(body.subscription))return reply({error:'Invalid notification subscription'},400);
 const s=body.subscription;
 if(body.action==='test'){
  // Verify this browser endpoint belongs to this owner before sending any test.
  await call('subscribe',{owner_id:identity.user.id,endpoint:s.endpoint,subscription:s});
  webpush.setVapidDetails('mailto:rodneyruston@gmail.com',config.public_key,config.private_key);
  await webpush.sendNotification(s,JSON.stringify({title:'Golf Event Scorer notifications enabled',body:'This device is ready to receive new customer setup alerts.',tag:'setup-test'}),{TTL:60,timeout:10000});
 }else await call(body.action,{owner_id:identity.user.id,endpoint:s.endpoint,subscription:s});
 return reply({ok:true});
 }catch{return reply({error:'Notification action failed. Check your connection and try again.'},503);}
}
if(import.meta.main)Deno.serve(handle);
