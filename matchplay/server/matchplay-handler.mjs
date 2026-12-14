import {MatchplayError} from './matchplay-service.mjs';
// authenticate must verify the bearer token with Away Auth. No identity comes from JSON.
export function createMatchplayHandler({service,authenticate,allowedOrigin,publicationFields,controlFields=[]}){
 return async req=>{
  const origin=req.headers.get('Origin');
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin'};
  const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});
  if(origin&&origin!==allowedOrigin)return reply({code:'origin_denied',error:'This origin is unavailable.'},403);
  if(origin){headers['Access-Control-Allow-Origin']=origin;headers['Access-Control-Allow-Headers']='authorization,apikey,content-type,x-client-info,x-matchplay-token';headers['Access-Control-Allow-Methods']='POST,OPTIONS';}
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return reply({error:'POST required'},405);
  try{
   const maxSize=32768;
   if(Number(req.headers.get('Content-Length'))>maxSize)throw new MatchplayError('too_large','Match Play request is too large.',413);
   const text=await req.text();if(text.length>maxSize)throw new MatchplayError('too_large','Match Play request is too large.',413);
   let body;try{body=JSON.parse(text);}catch{throw new MatchplayError('invalid_json','Invalid scoring request.');}
   if(['inspect_code','redeem'].includes(body?.action)&&service.entry){
    if(Object.keys(body).some(key=>!['action','code','playerId'].includes(key)))
     throw new MatchplayError('invalid_request','Unsupported entry request.');
    return reply(await service.entry(body,req.headers));
   }
   const principal=await authenticate(req.headers);
   if(!principal?.userId)throw new MatchplayError('unauthenticated','Join the event or sign in to continue.',401);
   if(['publish','publication'].includes(body?.action)&&service[body.action]){
    if(Object.keys(body).some(k=>!['action',...publicationFields].includes(k)))
     throw new MatchplayError('invalid_request','Unsupported publication request.');
    return reply(await service[body.action](principal,body));
   }
   if(!body||typeof body!=='object'||Object.keys(body).some(k=>!['action','eventId','gradeId','command',...controlFields].includes(k)))throw new MatchplayError('invalid_request','Unsupported request.');
   const resource={eventId:body.eventId,gradeId:body.gradeId,playerId:body.playerId};
   if(body.action==='read')return reply(await service.read(principal,resource));
   if(body.action==='board'&&service.board)return reply(await service.board(principal,resource));
   if(body.action==='open_scoring'&&service.openScoring)return reply(await service.openScoring(principal,resource));
   if(body.action==='reschedule_tees'&&service.rescheduleTees)
    return reply(await service.rescheduleTees(principal,resource,body.command));
   if(body.action==='close'&&service.close)return reply(await service.close(principal,resource));
   if(body.action==='player_email'&&service.player_email)return reply(await service.player_email(principal,resource,body.command));
   if(body.action==='replace_player'&&service.replace_player)return reply(await service.replace_player(principal,resource,body.command));
   if(['roster','release','send_invites','sender_contact'].includes(body.action))return reply(await service[body.action](principal,resource,body.command));
   if(body.action==='command')return reply(await service.command(principal,resource,body.command));
   throw new MatchplayError('invalid_action','Unsupported request.');
  }catch(error){return reply({code:error instanceof MatchplayError?error.code:'server_error',error:error instanceof MatchplayError?error.message:'The scoring service is unavailable. Try again.'},error instanceof MatchplayError?error.status:503);}
 };
}
