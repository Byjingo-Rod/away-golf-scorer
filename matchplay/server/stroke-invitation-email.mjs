import {MatchplayError} from './matchplay-service.mjs';

export function validInvitationAddress(value) {
  const email = typeof value==='string' ? value.trim() : '';
  return email.length<=254 && /^[^\s@,<>;]+@[^\s@,<>;]+\.[^\s@,<>;]+$/.test(email) ? email : '';
}

export function invitationSenderOverride(value) {
  if (value==='') return '';
  const email=validInvitationAddress(value);
  if (!email) throw new MatchplayError('invalid_sender','Enter a valid alternative email address.');
  return email;
}

export function invitationContactInput(value) {
  if (!value||typeof value!=='object'||Array.isArray(value))
    throw new MatchplayError('invalid_sender','Enter the organiser’s contact details.');
  const update={};
  if (value.sender!==undefined) {
    if (!['club','organiser'].includes(value.sender)) throw new MatchplayError('invalid_sender','Choose The Club or The Organiser.');
    update.sender=value.sender;
  }
  if (value.organiser!==undefined) {
    const organiser=value.organiser;
    if (!organiser||typeof organiser!=='object'||Array.isArray(organiser))
      throw new MatchplayError('invalid_sender','Enter the organiser’s contact details.');
    const name=String(organiser.name||'').trim().slice(0,100);
    const phone=String(organiser.phone||'').trim().slice(0,60);
    const email=String(organiser.email||'').trim();
    if (email&&!validInvitationAddress(email)) throw new MatchplayError('invalid_sender','Enter a valid organiser email address.');
    update.organiser={name,phone,email};
  }
  if (!Object.keys(update).length) throw new MatchplayError('invalid_sender','Choose an invitation sender or enter organiser details.');
  return update;
}

export function invitationEnvelope(settings,local,defaultFrom,verifiedDomains) {
  const proShop=validInvitationAddress(settings.proEmail)||validInvitationAddress(local?.proEmail);
  const club=validInvitationAddress(settings.clubEmail)||validInvitationAddress(local?.clubEmail);
  const role=settings.role;
  const legacy=settings.override&&!settings.explicit;
  const isOrganiser=role==='organiser';
  const preferred=isOrganiser?validInvitationAddress(settings.organiser?.email):legacy?settings.override:proShop||club;
  const source=isOrganiser?'The Organiser':legacy?'Alternative email':proShop?'Pro Shop email':club?'Club email':'';
  const mailbox=defaultFrom.match(/<([^<>]+)>$/)?.[1] || defaultFrom;
  const domain=preferred?.split('@').at(-1)?.toLowerCase();
  const approved=preferred && (preferred.toLowerCase()===mailbox.toLowerCase()||verifiedDomains.has(domain));
  const label=isOrganiser?settings.organiser?.name:settings.explicit?settings.clubName:'';
  const display=label?.replace(/[\x00-\x1f\x7f"<>\\]/g,' ').trim();
  const actual=approved?preferred:defaultFrom;
  return {preferred,source,from:actual&&display?display+' <'+(approved?preferred:mailbox)+'>':actual,replyTo:approved?'':preferred||''};
}

export function invitationAddresses(addresses, playerIds) {
  if (!addresses || Array.isArray(addresses) || typeof addresses !== 'object')
    throw new MatchplayError('invalid_invitations','Enter an email address for each player you want to invite.');
  const seen = new Set();
  return Object.fromEntries(Object.entries(addresses).map(([id,value]) => {
    if (!playerIds.has(id) || typeof value !== 'string')
      throw new MatchplayError('invalid_invitations','The invitation list contains a player outside this draw.');
    const email = value.trim();
    if (email && (email.length > 254 || !/^[^\s@,<>]+@[^\s@,<>]+\.[^\s@,<>]+$/.test(email)))
      throw new MatchplayError('invalid_invitations','Check the email addresses before saving invitations.');
    if (email && seen.has(email.toLowerCase()))
      throw new MatchplayError('duplicate_email','Use a different email address for each player.');
    if (email) seen.add(email.toLowerCase());
    return [id,email];
  }));
}

export function createStrokeInvitationSender({key,from,fetcher=fetch}) {
  return async ({batch,messages}) => {
    const response = await fetcher('https://api.resend.com/emails/batch',{
      method:'POST',
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':'ges-stroke/'+batch,
        'x-batch-validation':'strict'},
      body:JSON.stringify(messages.map(({to,subject,text,html,from:batchFrom,replyTo})=>({
        from:batchFrom||from,to:[to],subject,text,...(html?{html}:{}),...(replyTo?{reply_to:replyTo}:{})
      }))),
      signal:AbortSignal.timeout(12000)
    });
    if (!response.ok) throw Object.assign(Error('Invitation submission failed.'),{
      rejected:[400,401,403,422].includes(response.status)
    });
    return (await response.json()).data?.map(row=>row.id);
  };
}
