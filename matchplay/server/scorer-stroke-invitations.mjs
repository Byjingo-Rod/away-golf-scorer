import {MatchplayError} from './matchplay-service.mjs';
import {invitationAddresses,invitationContactInput,invitationEnvelope,invitationSenderOverride,validInvitationAddress} from './stroke-invitation-email.mjs';
import {strokeInvitationPlan} from './stroke-invitations.mjs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

async function fingerprint(value) {
  const bytes=new TextEncoder().encode(JSON.stringify(value));
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}

function invitationFingerprint(messages) {
  return fingerprint(messages.map(({playerId,to,subject,text,from,replyTo,html})=>[playerId,to,subject,text,from,replyTo,...(html?[html]:[])])
    .sort(([a],[b])=>a.localeCompare(b)));
}

export function createStrokeInvitationHandler({projectUrl,publishableKey,serviceKey,allowedOrigin,invitationEntryUrl,
  send=fetch,invitationSender,simulatedInvitations=false,emailFrom='',verifiedFromDomains=''}) {
 const base=projectUrl.replace(/\/$/,'');
 const approvedDomains=new Set(verifiedFromDomains.toLowerCase().split(',').map(domain=>domain.trim()).filter(Boolean));
    async function authenticate(bearer) {
      if (!/^Bearer [A-Za-z0-9._-]+$/.test(bearer)) return null;
      const response = await send(base + '/auth/v1/user', {
        headers: {apikey: publishableKey, Authorization: bearer},
        signal: AbortSignal.timeout(10000)
      });
      if (response.status === 401 || response.status === 403) return null;
      if (!response.ok) throw Error('Scorer sign-in unavailable.');
      const user = await response.json();
      if (typeof user?.id !== 'string' || !uuid.test(user.id)) return null;
      return {userId:user.id};
    }

    async function rpc(name, args) {
      const response = await send(base + '/rest/v1/rpc/' + name, {
        method: 'POST',
        headers: {
          apikey: serviceKey,
          Authorization: 'Bearer ' + serviceKey,
          'Content-Type': 'application/json'
        },
        signal: AbortSignal.timeout(10000),
        body: JSON.stringify(args)
      });
      if (!response.ok) throw Error('Stroke Play invitations are unavailable.');
      return response.json();
    }
    const senderSettings=(eventId,actor,address=null)=>rpc('ges_stroke_invitation_sender',{
      p_event:eventId,p_actor:actor,p_address:address
    });
    async function saveInvitationContact(principal,eventId,data) {
      if (!uuid.test(eventId||'')) throw new MatchplayError('invalid_resource','Choose a published event.');
      const result=await rpc('ges_invitation_contact',{
        p_event:eventId,p_actor:principal.userId,p_data:invitationContactInput(data)
      });
      if (!result) throw new MatchplayError('forbidden','Only the event organiser manages invitations.',403);
      if (result.pending) throw new MatchplayError('invitation_pending','Check the outstanding send before changing the invitation contact.',409);
      return result;
    }
    async function invitationEvent(principal,eventId) {
      if (!uuid.test(eventId||'')) throw new MatchplayError('invalid_resource','Choose a published Stroke Play event.');
      const args = {p_event:eventId,p_actor:principal.userId};
      const admin = (action,data=null)=>rpc('ges_stroke_invitation_admin',{...args,p_action:action,p_data:data});
      const record = await admin('preview');
      if (!record) throw new MatchplayError('forbidden','The original organiser manages player invitations.',403);
      const stroke=await rpc('ges_stroke_invitation_event',args);
      if (!stroke) throw new MatchplayError('not_found','This published event is unavailable.',404);
      const delivery = simulatedInvitations?'simulated':invitationSender?'email':'unconfigured';
      const settings=await senderSettings(eventId,principal.userId);
      if (!settings) throw new MatchplayError('forbidden','The original organiser manages player invitations.',403);
      const contact=await rpc('ges_invitation_contact',{...args,p_data:null});
      if (!contact) throw new MatchplayError('forbidden','Only the event organiser manages invitations.',403);
      const organiser=contact.organiser && Object.keys(contact.organiser).length
        ? contact.organiser : stroke.organiserInformation||{email:settings.override||''};
      const {rows,host,multipleCourses}=strokeInvitationPlan(stroke,record.recipients,invitationEntryUrl,organiser);
      const emailCounts=new Map();
      for (const {email} of rows) {
        const key=email.toLowerCase();
        if (key) emailCounts.set(key,(emailCounts.get(key)||0)+1);
      }
      for (const row of rows) {
        if (!row.sent && (!validInvitationAddress(row.email)||emailCounts.get(row.email.toLowerCase())>1))
          row.email='';
      }
      const hostCourse=host.name;
      const hostContact={proEmail:host.proEmail,clubEmail:host.clubEmail||host.email};
      const senderRole=contact.sender||(multipleCourses||settings.override?'organiser':'club');
      const envelopeSettings={...settings,organiser,role:senderRole,clubName:hostCourse,explicit:!!contact.sender||multipleCourses};
      const automatic=invitationEnvelope(envelopeSettings,hostContact,emailFrom,approvedDomains);
      const pending=settings.pendingMessages?.[0];
      const sender=pending?{
        ...automatic,from:pending.from||emailFrom,replyTo:pending.replyTo||''
      }:automatic;
      const senderReady=!!pending||!!automatic.preferred;
      const messages=settings.pendingMessages||rows.filter(row=>row.email&&!row.sent).slice(0,100).map(({playerId,email,subject,text,html})=>({
        playerId,to:email,subject,text,html,from:sender.from,replyTo:sender.replyTo
      }));
      const reviewId=await invitationFingerprint(messages);
      return {admin,rows,delivery,hostCourse,pending:!!pending,organiser,senderRole,senderReady,sender,messages,reviewId};
    }

    const actions={
      invitation_contact:(principal,{eventId},data)=>saveInvitationContact(principal,eventId,data),
      async invitation_preview(principal,{eventId}) {
        const {admin,...preview}=await invitationEvent(principal,eventId);
        return preview;
      },
      async invitation_sender(principal,{eventId},address) {
        if (!uuid.test(eventId||'')) throw new MatchplayError('invalid_resource','Choose a published Stroke Play event.');
        const result=await senderSettings(eventId,principal.userId,invitationSenderOverride(address));
        if (!result) throw new MatchplayError('forbidden','The original organiser manages player invitations.',403);
        if (result.pending) throw new MatchplayError('invitation_pending','Check the outstanding send before changing the address.',409);
        return result;
      },
      async invitation_addresses(principal,{eventId},addresses) {
        const {admin,rows}=await invitationEvent(principal,eventId);
        const updates=invitationAddresses(addresses,new Set(rows.filter(row=>!row.sent).map(row=>row.playerId)));
        const result=await admin('addresses',updates);
        if (result?.duplicate) throw new MatchplayError('duplicate_email','Use a different email address for each player.');
        if (!result?.saved) throw new MatchplayError('invitation_pending','Check the outstanding send before editing email addresses.',409);
        return result;
      },
      async send_player_invitations(principal,{eventId},local) {
        const {admin,delivery,messages,reviewId,senderReady}=await invitationEvent(principal,eventId);
        if (delivery==='unconfigured')
          throw new MatchplayError('email_configuration','An approved invitation sender must be configured.',503);
        if (local?.reviewId!==reviewId)
          throw new MatchplayError('invitation_review_changed','The invitation details changed. Review the updated emails before sending.',409);
        if (!senderReady && messages.length)
          throw new MatchplayError('invalid_sender','Add an email address for the selected sender before sending.',400);
        const job=await admin('claim',messages);
        if (job?.expired) throw new MatchplayError('invitation_expired','An earlier send needs review. Check whether it was delivered before sending again.',409);
        if (!job?.batch) return {count:0,delivery};
        if (await invitationFingerprint(job.messages)!==reviewId)
          throw new MatchplayError('invitation_review_changed','The invitation details changed. Review the updated emails before sending.',409);
        if (delivery==='email') {
          try {
            const accepted=await invitationSender(job);
            if (!Array.isArray(accepted)||accepted.length!==job.messages.length||accepted.some(id=>!id)) throw Error('Confirmation incomplete');
          } catch(error) {
            if (error.rejected) await admin('rejected',job.batch);
            throw new MatchplayError('invitation_send',error.rejected?
              'The email provider rejected the batch. Check the sender and addresses.':
              'Delivery could not be confirmed. Retry to check the same batch.',503);
          }
        }
        await admin('sent',job.batch);
        return {count:job.messages.length,delivery};
      },
    };
 return async req=>{
  const origin=req.headers.get('Origin');
  const headers={'Content-Type':'application/json','Cache-Control':'no-store','Vary':'Origin'};
  const reply=(data,status=200)=>new Response(JSON.stringify(data),{status,headers});
  if(origin&&origin!==allowedOrigin)return reply({code:'origin_denied',error:'This origin is unavailable.'},403);
  if(origin){headers['Access-Control-Allow-Origin']=origin;headers['Access-Control-Allow-Headers']='authorization,apikey,content-type,x-client-info';headers['Access-Control-Allow-Methods']='POST,OPTIONS';}
  if(req.method==='OPTIONS')return new Response(null,{status:204,headers});
  if(req.method!=='POST')return reply({error:'POST required'},405);
  try{
   const principal=await authenticate(req.headers.get('Authorization')||'');
   if(!principal?.userId)throw new MatchplayError('unauthenticated','Sign in before joining the event.',401);
   const maxSize=32768;
   if(Number(req.headers.get('Content-Length'))>maxSize)throw new MatchplayError('too_large','Invitation request is too large.',413);
   const text=await req.text();if(text.length>maxSize)throw new MatchplayError('too_large','Invitation request is too large.',413);
   let body;try{body=JSON.parse(text);}catch{throw new MatchplayError('invalid_json','Invalid invitation request.');}
   if (!body||typeof body!=='object'||!Object.hasOwn(actions,body.action))
     throw new MatchplayError('invalid_action','Unsupported invitation request.');
   return reply(await actions[body.action](principal,{eventId:body.eventId},body.command));
  } catch(error) {
    return reply({code:error instanceof MatchplayError?error.code:'server_error',
      error:error instanceof MatchplayError?error.message:'Stroke Play invitations are unavailable. Try again.'},
      error instanceof MatchplayError?error.status:503);
  }
 };
}
