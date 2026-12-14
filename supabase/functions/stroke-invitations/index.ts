import {createStrokeInvitationHandler} from '../../../matchplay/server/scorer-stroke-invitations.mjs';
import {createStrokeInvitationSender} from '../../../matchplay/server/stroke-invitation-email.mjs';

const env=(key:string)=>Deno.env.get(key);
const projectUrl=env('SUPABASE_URL');
const publishableKey=env('SUPABASE_PUBLISHABLE_KEY')||env('SUPABASE_ANON_KEY');
const serviceKey=env('SUPABASE_SERVICE_ROLE_KEY');
const allowedOrigin=env('GES_STROKE_ORIGIN')||'https://app.golfeventscorer.com';
const emailFrom=env('GES_STROKE_EMAIL_FROM');
const key=env('GES_STROKE_RESEND_KEY');
const simulatedInvitations=projectUrl!=='https://rlkyibpyezzoadowcdre.supabase.co';
const invitationSender=!simulatedInvitations&&key&&emailFrom?createStrokeInvitationSender({key,from:emailFrom}):undefined;

Deno.serve(projectUrl&&publishableKey&&serviceKey
  ? createStrokeInvitationHandler({projectUrl,publishableKey,serviceKey,allowedOrigin,emailFrom,invitationSender,
      invitationEntryUrl:new URL('/player.html',allowedOrigin).href,simulatedInvitations,
      verifiedFromDomains:env('GES_STROKE_VERIFIED_FROM_DOMAINS')})
  : ()=>Response.json({error:'Stroke Play invitations are unavailable.'},{status:503}));
