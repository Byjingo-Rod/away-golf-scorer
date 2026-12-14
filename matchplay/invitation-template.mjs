import {playerLinkInstructions} from './invitation-phone.mjs';
import {scoringOpeningNotice} from './championship-setup.mjs';

function teeTimeLine(teeTime, second=false){
  const time=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(teeTime||'');
  if(!time)return [];
  const hour=Number(time[1]);
  return [`${second?'Your tee time for the second 18 is':'Your tee time is'} ${hour%12||12}:${time[2]} ${hour<12?'am':'pm'} off the first tee.`];
}

function invitationDetails({name,code,format,entryUrl,teeTime,secondTeeTime,course,firstDate,organiserName,organiserPhone}){
  const opening=scoringOpeningNotice(format==='scratch'?'division':'event');
  const playerLink=new URL(entryUrl);
  if(code)playerLink.searchParams.set('join',code);
  return {
    greeting:`Congratulations ${name}, you’ve qualified for the Match Play play-offs.`,
    schedule:[
      ...(course?[`Course: ${course}.`]:[]),
      ...(/^\d{4}-\d{2}-\d{2}$/.test(firstDate||'')?[`First round: ${new Intl.DateTimeFormat('en-AU',{dateStyle:'long',timeZone:'UTC'}).format(new Date(firstDate+'T00:00:00Z'))}.`]:[]),
      ...teeTimeLine(teeTime),
      ...teeTimeLine(secondTeeTime,true)
    ],
    playerLink:playerLink.href,
    codeLabel:code?.startsWith('M')?'Player code':'Personal code',
    code,
    confirmName:'Choose or confirm your name and tap Confirm and open my scorecard.',
    access:`You can join the event as soon as you receive this email. ${opening}`,
    privacy:'Keep your code private.',
    organiser:organiserPhone?`Organiser: ${organiserName?organiserName+' · ':''}${organiserPhone}`:''
  };
}

export function invitationText(invitation){
  const details=invitationDetails(invitation);
  return [
    ...(invitation.intro?[invitation.intro]:[]),
    details.greeting,
    ...details.schedule,
    ...playerLinkInstructions(details.playerLink),
    `Enter ${details.codeLabel==='Player code'?'the Player code':'your personal code'} ${details.code}. ${details.confirmName}`,
    details.access,
    details.privacy,
    ...(details.organiser?[details.organiser]:[])
  ].join('\n\n');
}

const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,char=>({
  '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
})[char]);

export function invitationHtml(invitation){
  const details=invitationDetails(invitation);
  return playerInvitationHtml({
    ...details, intro:invitation.intro, title:invitation.title, heading:'Match Play invitation', button:'Join Match Play',
    entryUrl:invitation.entryUrl, instructions:`Enter your code if prompted. ${details.confirmName}`,
    notes:[details.access,playerLinkInstructions(details.playerLink)[1],details.privacy,details.organiser].filter(Boolean),
  });
}

export function playerInvitationHtml(details){
  const link=escapeHtml(details.playerLink);
  const mascot=escapeHtml(new URL('away-golf-mascot-mini.png',details.entryUrl).href);
  const paragraph=(message,margin='0 0 16px')=>`<p style="margin:${margin};font-size:17px;line-height:1.55">${escapeHtml(message)}</p>`;
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${escapeHtml(details.heading)}</title></head>
<body style="margin:0;background:#edf4fc;color:#17334f;font-family:Arial,Helvetica,sans-serif">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#edf4fc"><tr><td align="center" style="padding:16px 8px">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#ffffff" style="max-width:600px;border:1px solid #cfdeed">
<tr><td bgcolor="#164c83" style="padding:16px 24px;color:#ffffff">
<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
<td valign="middle"><p style="margin:0 0 6px;font-size:15px;line-height:1.4">Golf Event Scorer</p><h1 style="margin:0;font-size:26px;line-height:1.2;color:#ffffff">${escapeHtml(details.heading)}</h1></td>
<td width="56" align="right" valign="top"><img src="${mascot}" width="48" height="72" alt="" style="display:block;border:0"></td>
</tr></table>
</td></tr>
<tr><td style="padding:24px">
${details.intro?paragraph(details.intro):''}
${details.title?`<h2 style="margin:0 0 12px;font-size:22px;line-height:1.3">${escapeHtml(details.title)}</h2>`:''}
${paragraph(details.greeting)}
${details.schedule.map(line=>paragraph(line,'0 0 5px')).join('')}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="#e7f1fc" style="margin:18px 0"><tr><td style="padding:14px 16px">
<span style="font-size:16px;line-height:1.5">${escapeHtml(details.codeLabel)}</span><br>
<strong style="font-size:32px;line-height:1.3;letter-spacing:1px;color:#113960">${escapeHtml(details.code)}</strong>
</td></tr></table>
<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 16px"><tr><td bgcolor="#164c83" style="padding:12px 18px;border-radius:6px">
<a href="${link}" target="_blank" rel="noopener noreferrer" style="color:#ffffff;text-decoration:none;font-size:17px;font-weight:bold;line-height:1.4">${escapeHtml(details.button)}</a>
</td></tr></table>
${paragraph(details.instructions)}
${details.notes.map((note,index)=>paragraph(note,index===details.notes.length-1?'0':'0 0 12px')).join('')}
</td></tr></table>
</td></tr></table>
</body></html>`;
}
