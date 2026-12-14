import {createInvitationSender} from '../../../matchplay/server/invitation-email.mjs';
import {createScorerMatchplayHandler} from '../../../matchplay/server/scorer-matchplay.mjs';

const projectUrl = Deno.env.get('SUPABASE_URL');
const publishableKey = Deno.env.get('SUPABASE_PUBLISHABLE_KEY') || Deno.env.get('SUPABASE_ANON_KEY');
const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
const allowedOrigin = Deno.env.get('GES_MATCHPLAY_ORIGIN') || 'https://app.golfeventscorer.com';

const emailKey = Deno.env.get('GES_MATCHPLAY_RESEND_KEY');
const emailFrom = Deno.env.get('GES_MATCHPLAY_EMAIL_FROM');
const sendEmailBatch = emailKey && emailFrom
  ? createInvitationSender({key:emailKey,from:emailFrom,entryUrl:new URL('/matchplay.html',allowedOrigin).href})
  : undefined;

Deno.serve(projectUrl && publishableKey && serviceKey
  ? createScorerMatchplayHandler({projectUrl,publishableKey,serviceKey,allowedOrigin,sendEmailBatch,emailFrom,verifiedFromDomains:Deno.env.get('GES_MATCHPLAY_VERIFIED_FROM_DOMAINS')})
  : () => Response.json({code:'matchplay_unavailable',error:'Match Play is unavailable.'},{status:503}));
