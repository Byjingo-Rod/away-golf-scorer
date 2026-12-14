import {readBoundedText} from '../_shared/bounded-body.ts';
// GES verifies its customer, then delegates accepted edits to Away's master.
const AWAY_MASTER='https://qlxcpsbyfhgatujrqxkd.supabase.co/functions/v1/course-master';
const origins=new Set(['https://app.golfeventscorer.com','https://golf-event-scorer-development.byjingo.chatgpt.site']);
export async function handle(req:Request,env=(name:string)=>Deno.env.get(name),send:typeof fetch=fetch){
 const origin=req.headers.get('origin')||'';
 const cors={'Access-Control-Allow-Origin':origins.has(origin)?origin:'https://app.golfeventscorer.com','Access-Control-Allow-Headers':'authorization,apikey,content-type,x-client-info','Access-Control-Allow-Methods':'POST,OPTIONS','Vary':'Origin'};
 const reply=(body:unknown,status=200)=>new Response(JSON.stringify(body),{status,headers:{...cors,'Content-Type':'application/json','Cache-Control':'no-store'}});
 if(origin&&!origins.has(origin))return reply({error:'Unapproved origin'},403);
 if(req.method==='OPTIONS')return new Response(null,{status:204,headers:cors});
 if(req.method!=='POST')return reply({error:'POST required'},405);
 const authorization=req.headers.get('authorization')||'';
 if(!/^Bearer [A-Za-z0-9._-]+$/.test(authorization))return reply({error:'Sign in to Golf Event Scorer first',code:'42501'},401);
 try{
  const input=await readBoundedText(req,300000);if(input.tooLarge)return reply({error:'Course request is too large'},413);
  let body;try{body=JSON.parse(input.text);}catch{return reply({error:'Invalid JSON request'},400);}
  if(!body||typeof body!=='object'||!['load','get','save','history','reviews','resolve','location'].includes(body.action)||body.args!==undefined&&(!body.args||Array.isArray(body.args)||typeof body.args!=='object'))return reply({error:'Invalid course action'},400);
  const url=env('SUPABASE_URL'),publicKey=env('SUPABASE_ANON_KEY');if(!url||!publicKey)return reply({error:'Course service is not configured'},503);
  const headers={apikey:publicKey,Authorization:authorization,'Content-Type':'application/json'};
  const identity=await send(url+'/auth/v1/user',{headers,signal:AbortSignal.timeout(10000)});
  if(!identity.ok)return reply({error:'Your organiser sign-in has expired',code:'42501'},401);
  const user=await identity.json();if(!user.id||!user.email_confirmed_at||user.is_anonymous)return reply({error:'Verified organiser account required',code:'42501'},403);
  const rpc=async(name:string,args:unknown,key=publicKey,auth=authorization)=>{
   const r=await send(url+'/rest/v1/rpc/'+name,{method:'POST',headers:{apikey:key!,Authorization:auth,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(15000)});
   const data=await r.json();if(!r.ok)throw Object.assign(new Error(data.message||'Course request did not complete'),{code:data.code,status:r.status});return data;
  };
  const permission=await rpc('ges_course_master_identity',{});
  if(permission.discovery!==true)return reply({error:'Approved organiser access required',code:'42501'},403);
  if(permission.editor!==true){
   if(body.action!=='load')return reply({error:'Course editing is not yet approved',code:'42501'},403);
   const references=await rpc('golf_master_catalogue',{});
   return reply({data:{authority:'away-master-references',metadataOnly:true,courses:references.map((c:any)=>({id:c.id.startsWith('away-')?c.id.slice(5):'ges-'+c.id,data:{...c.details,name:c.name},revision:c.master_revision||1,reference_revision:c.revision})),locations:[],proposals:[]}});
  }
  if(!permission.owner&&!['load','get','save'].includes(body.action))return reply({error:'Owner course access required',code:'42501'},403);
  const args=body.args||{},localId=(id:string)=>id.startsWith('ges-')?id.slice(4):'away-'+id;
  if(['get','save','history'].includes(body.action)&&(!args.id||typeof args.id!=='string'||args.id.length>120))return reply({error:'Invalid course identity'},400);
  if(!permission.owner&&['get','save'].includes(body.action)&&!(permission.courseIds||[]).includes(localId(args.id)))return reply({error:'This course is outside your approved list',code:'42501'},403);
  const upstream=await send(AWAY_MASTER,{method:'POST',headers:{Authorization:authorization,'Content-Type':'application/json'},body:JSON.stringify({action:body.action,args}),signal:AbortSignal.timeout(30000)});
  const result=await upstream.json();if(!upstream.ok||result.error)return reply({error:result.error||'The Away master did not accept the request',code:result.code},upstream.status);
  const project=async(rows:any[])=>{
   if(!rows.length)return rows;
   const key=env('SUPABASE_SERVICE_ROLE_KEY');if(!key)throw Error('Course reference service is not configured');
   const accepted=new Map();
   for(let i=0;i<rows.length;i+=25){const revisions=await rpc('ges_project_master_courses',{p_rows:rows.slice(i,i+25)},key,'Bearer '+key);for(const r of revisions)accepted.set(r.id,r.reference_revision);}
   return rows.map(row=>({...row,reference_revision:accepted.get(row.id)}));
  };
  let data=result.data;
  if(body.action==='load')data={...data,courses:await project(data.courses||[])};
  if(['get','save'].includes(body.action)&&data?.id&&data?.data)data=(await project([data]))[0];
  return reply({data,source:'away',owner:permission.owner===true});
 }catch(error){const e=error as {message?:string;code?:string;status?:number};return reply({error:e.message||'Course service unavailable',code:e.code},e.status||503);}
}
