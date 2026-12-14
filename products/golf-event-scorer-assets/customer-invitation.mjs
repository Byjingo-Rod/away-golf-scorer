export const invitationSteps=[
 'Enter the Name by which you want Golf Event Scorer to refer to your Golf Group (eg The Wonder Golfers).',
 'Select which golf courses you want to play by ticking the appropriate boxes in the Available Courses List.',
 'Indicate how many golfers you want to have in your group. This is the number you will draw from, not the number who will play in any given event.',
 'Player names are optional at this stage. Providing the names you already have will make setting up your events easier because those players will be added to your Player List on approval. You do not need to supply names for the full number of golfers requested. You can add the remaining players later as they join your group. For each player you include, provide their name and Golf ID / GolfLink Number or choose No Official Handicap. Note you can copy a 2 column list Name and GolfLink number from an excel spreadsheet into the App.'
];
const approvalText='Once you have responded to these questions, click Submit for final access approval.\n\nYou will receive final approval as soon as the App data has been checked to be up to date to service your request and you can immediately commence designing your next event.\n\nOn approval your courses and any players you have supplied will be available in your organiser account. Player Contact Details are available for your records and can be filled in later if useful.';
const invitationIntro=[
 'Open this email on the tablet or PC you are going to use to plan your Events. I suggest a tablet (iPad or Samsung Android) rather than your phone. You want to keep your phone for scoring while having your tablet for use as a control station.',
 'The sign-in link may open Golf Event Scorer in your browser even if the App is already on your Home Screen. Complete the invitation and sign-in in the browser, then use the Golf Event Scorer Home Screen icon for planning.',
 'Open the link in Chrome on Android or Safari on iPhone or iPad. To save the app to your Home Screen, open Chrome’s menu and choose Install. On iPhone or iPad, open Safari’s Share menu and choose Add to Home Screen.',
 'On the page that opens, you will need to:'
];
export const invitationInstructions=invitationIntro.join('\n\n')+'\n\n'+invitationSteps.map((step,index)=>`${index+1}. ${step}`).join('\n\n')+'\n\n'+approvalText;
export function customerLabel(g){
 const name=g.group_name_pending?'Organiser '+g.organiser_name+' — Group Name pending':g.name;
 if(!g.customer_no&&!g.group_name_pending&&/^\s*test\b/i.test(name))return name;
 return `${g.customer_no||'TEST — no number'} · ${name}`;
}
const setupAddress=group=>'https://app.golfeventscorer.com/groups.html'+(group.id?'?group='+encodeURIComponent(group.id):'');
const organiser=invitation=>invitation.group.organiser_name||invitation.organiserName||invitation.group.name;
function setupInvitationBody(invitation){const {group,link}=invitation;return `GOLF EVENT SCORER\n${group.customer_no?'Customer No: '+group.customer_no+'\n':''}Organiser: ${organiser(invitation)}\n\n${group.customer_no?'YOUR CUSTOMER No: '+group.customer_no+' will be applied to the Group Name you nominate.\n\n':''}${invitationInstructions}\n\nYour personal sign-in link:\n${link}\n\nThis link is for your email account only. Open it promptly; it expires for your security. If it expires, request a fresh sign-in link at ${setupAddress(group)}.\n\nRod Ruston\nGolf Event Scorer`;}
export function emailDraft(email,subject,body){if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw new Error('Enter a valid email address.');return `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;}

const escapeHtml=value=>String(value??'').replace(/[&<>"']/g,char=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
export async function copyFormattedInvitation(html,text){
 if(globalThis.ClipboardItem && navigator.clipboard?.write){
  try {await navigator.clipboard.write([new ClipboardItem({'text/html':new Blob([html],{type:'text/html'}),'text/plain':new Blob([text],{type:'text/plain'})})]);return;}catch{/* Try the browser's copy event below. */}
 }
 let copied=false;
 const onCopy=event=>{if(!event.clipboardData)return;event.clipboardData.setData('text/html',html);event.clipboardData.setData('text/plain',text);event.preventDefault();copied=true;};
 document.addEventListener('copy',onCopy);
 try{document.execCommand('copy');}finally{document.removeEventListener('copy',onCopy);}
 if(!copied)throw new Error('Formatted copying is unavailable. Use Download formatted email draft to keep the design and clickable links.');
}

const appAddress='https://app.golfeventscorer.com/';
export const approvalSubject='Golf Event Scorer — access approved';
const approvalOpening='Open your group on the computer you will use to organise your events';
const approvalSignIn='If asked to sign in, enter the email address that received this approval and select Request a sign-in link. Open the new email on the same device, then continue to Event Planning.';
const desktopHeading='Add Golf Event Scorer to your computer’s Home Screen';
const desktopInstructions=[
 ['Chrome', 'Open Golf Event Scorer in Chrome. Click the install icon at the right of the address bar, or open the three-dot menu and choose Cast, save and share → Install page as app. For a desktop icon, open chrome://apps, right-click Golf Event Scorer, choose Create shortcut and select Desktop.'],
 ['Microsoft Edge', 'Open Golf Event Scorer in Edge. In the three-dot menu, choose More tools → Apps → Install this site as an app. For a desktop icon, open edge://apps, select Details for Golf Event Scorer and choose Create Desktop shortcut.'],
 ['Safari on Mac', 'Open Golf Event Scorer in Safari, click Share, choose Add to Dock and click Add.']
];
const signature='Rod Ruston\nGolf Event Scorer';
const paragraph=text=>`<p style="margin:0 0 14px">${escapeHtml(text)}</p>`;
const signatureHtml='<p style="margin:0"><strong>Rod Ruston</strong><br>Golf Event Scorer</p>';

function approvalDetails(group,organiserName){
 const firstName=String(organiserName??'').trim().split(/\s+/)[0];
 const confirmed=(group.courseRequests||[]).filter(course=>course.confirmed===true&&course.approved!==false);
 const courseNames=confirmed.map(course=>course.name).filter(Boolean);
 const courses=new Intl.ListFormat('en-AU').format(courseNames);
 const allowance=Number(group.golfer_count)>0?` with up to ${group.golfer_count} players`:'';
 const access=`Your organiser access has been prepared for designing golf events${allowance}${courses?' at '+courses:''}.`;
 const readiness=courseNames.length===1?`The ${courses} score card has been checked and is ready for your planning.`:
  courseNames.length>1?`The score cards for ${courses} have been checked and are ready for your planning.`:'';
 const waiting=(group.courseRequests||[]).length>confirmed.length?'Any remaining requested courses will be available after their score cards are checked and access is confirmed.':'';
 return {greeting:firstName?firstName+',':'Hello,',summary:[access,readiness,waiting].filter(Boolean).join(' ')};
}
export function finalApprovalBody(group,organiserName=group.organiser_name){
 const {greeting,summary}=approvalDetails(group,organiserName);
 return ['GOLF EVENT SCORER — ACCESS APPROVAL\n'+group.name,greeting,summary,`${approvalOpening}:\n${setupAddress(group)}\n${approvalSignIn}`,
  [desktopHeading+':',...desktopInstructions.map(([browser,instructions])=>browser+': '+instructions)].join('\n'),signature].join('\n\n');
}
export function finalApprovalHtml(group,organiserName=group.organiser_name){
 const {greeting,summary}=approvalDetails(group,organiserName);
 return brandedEmail('Access approval',`
  <p style="margin:0 0 18px;font-size:18px"><strong>${escapeHtml(group.name)}</strong></p>
  ${paragraph(greeting)}
  ${paragraph(summary)}
  ${paragraph(approvalOpening+'.')}
  ${openScorerButton(setupAddress(group),'Open your group')}
  ${paragraph(approvalSignIn)}
  <h2 style="margin:18px 0 8px;font-size:18px">${desktopHeading}</h2>
  ${desktopInstructions.map(([browser,instructions])=>`<p style="margin:0 0 12px"><strong>${browser}</strong><br>${escapeHtml(instructions)}</p>`).join('')}
  ${signatureHtml}`);
}

const readyInvitation=invitation=>invitation.group.setup_status==='active'&&invitation.ready===true;
const readyInstructions='Your group setup is complete. You do not need to submit a setup request or wait for another approval. Open your personal sign-in link, then select Create a new event plan under Event Planning. Add your player list before choosing the event players.';
const approvedCourses=invitation=>(invitation.courses||[]).map(course=>course.name).join(', ');
export function invitationSubject(invitation){
 return readyInvitation(invitation)?'Golf Event Scorer — ready to plan':'Golf Event Scorer — invitation and group setup';
}
function readyText(invitation){const g=invitation.group;return `GOLF EVENT SCORER — READY TO PLAN
Organiser: ${organiser(invitation)}
Group: ${g.name}
${g.customer_no?'Customer No: '+g.customer_no+'\n':''}
Your group is approved for up to ${g.golfer_count} golfers.
Courses: ${approvedCourses(invitation)}

${readyInstructions}

${invitationIntro.slice(0,-1).join('\n\n')}

Your personal sign-in link:
${invitation.link}

If the link opens in Chrome, finish signing in there, then use the app’s Home Screen icon for planning. This link is for your email account only. Open it promptly. If it expires, request a fresh sign-in link at ${setupAddress(g)}.

Rod Ruston
Golf Event Scorer`;}
export function invitationBody(invitation){return readyInvitation(invitation)?readyText(invitation):setupInvitationBody(invitation);}
function openScorerButton(link,label='Open Golf Event Scorer'){
 return `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 18px"><tr><td bgcolor="#164c83" style="padding:11px 16px;border-radius:6px"><a href="${escapeHtml(link)}" style="color:#ffffff;text-decoration:underline;font-weight:bold">${escapeHtml(label)}</a></td></tr></table>`;
}
function brandedEmail(title,body){
 const mascot=new URL('away-golf-mascot-mini.png',appAddress).href;
 return `<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:600px;background:#ffffff;color:#172e48;border:1px solid #cfddeb;font:16px/1.5 Arial,Helvetica,sans-serif">
  <tr><td bgcolor="#164c83" style="padding:16px 22px;color:#ffffff">
   <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
    <td valign="middle" style="color:#ffffff"><p style="margin:0 0 4px;font-size:14px">Golf Event Scorer</p><h1 style="margin:0;color:#ffffff;font-size:24px;line-height:1.2">${title}</h1></td>
    <td width="56" align="right" valign="top"><img src="${mascot}" width="48" height="72" alt="" style="display:block;border:0"></td>
   </tr></table>
  </td></tr>
  <tr><td style="padding:22px">${body}</td></tr>
 </table>`;
}
export function invitationHtml(invitation){
 const {group,link}=invitation;
 if(new URL(link).protocol!=='https:')throw Error('The invitation needs a secure sign-in link.');
 const ready=readyInvitation(invitation);
 const title=ready?'Ready to plan your golf events':'Your organiser invitation';
 const groupDetails=ready?`<strong>${escapeHtml(group.name)}</strong><br>Your group is approved for up to ${escapeHtml(group.golfer_count)} golfers.<br>Courses: ${escapeHtml(approvedCourses(invitation))}<br>`:'';
 const nextSteps=ready?paragraph(readyInstructions):`
  ${paragraph(invitationIntro.at(-1))}
  <ol style="margin:0 0 16px;padding-left:24px">${invitationSteps.map(step=>`<li style="margin-bottom:10px">${escapeHtml(step)}</li>`).join('')}</ol>
  ${approvalText.split('\n\n').map(paragraph).join('')}`;
 return brandedEmail(title,`
   ${paragraph('Hi '+organiser(invitation)+',')}
   ${paragraph(ready?'Your organiser access is ready.':'You’re invited to set up your golf group in Golf Event Scorer.')}
   ${ready||group.customer_no?`<p style="margin:0 0 16px;padding:12px;background:#e7f1fc">${groupDetails}${group.customer_no?'Customer No: '+escapeHtml(group.customer_no):''}</p>`:''}
   ${paragraph(invitationIntro[0])}
   ${openScorerButton(link)}
   ${!ready&&group.customer_no?paragraph('Your customer number will be applied to the group name you choose.'):''}
   ${nextSteps}
   <h2 style="margin:18px 0 8px;font-size:18px">Using Golf Event Scorer on your device</h2>
   ${invitationIntro.slice(1,-1).map(paragraph).join('')}
   <p style="margin:0 0 16px">This personal link is for your email account only. Open it promptly. If it expires, <a href="${escapeHtml(setupAddress(group))}" style="color:#165d9c;text-decoration:underline">request a fresh sign-in link</a>.</p>
   ${signatureHtml}`);
}
export function invitationDraftFile(invitation){
 return formattedDraftFile(invitation.email,invitationSubject(invitation),invitationBody(invitation),invitationHtml(invitation));
}
export function formattedDraftFile(email,subject,text,html){
 emailDraft(email,subject,'');
 const encode=value=>{const bytes=new TextEncoder().encode(value);let raw='';for(const byte of bytes)raw+=String.fromCharCode(byte);return btoa(raw);};
 const part=(type,body)=>'Content-Type: '+type+'; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n'+encode(body).match(/.{1,76}/g).join('\r\n');
 const boundary='ges-invitation-alternative';
 return 'X-Unsent: 1\r\nTo: '+email+'\r\nSubject: =?UTF-8?B?'+encode(subject)+'?=\r\nMIME-Version: 1.0\r\nContent-Type: multipart/alternative; boundary="'+boundary+'"\r\n\r\n--'+boundary+'\r\n'+part('text/plain',text)+'\r\n--'+boundary+'\r\n'+part('text/html',html)+'\r\n--'+boundary+'--\r\n';
}
