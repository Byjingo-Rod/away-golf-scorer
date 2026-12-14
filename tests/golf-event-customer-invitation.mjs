import assert from 'node:assert/strict';
import {invitationBody,invitationHtml,copyFormattedInvitation,emailDraft,customerLabel} from '../products/golf-event-scorer-assets/customer-invitation.mjs';
const group={name:'Carey & Friends',customer_no:'001-2026'};
const link='https://example.supabase.co/auth/v1/verify?token=private&type=magiclink';
const body=invitationBody({group,link});
const draft=emailDraft('customer@example.com','Golf Event Scorer — invitation',body);
const params=new URL(draft).searchParams;
assert.equal(params.get('body'),body);assert.equal(params.get('subject'),'Golf Event Scorer — invitation');
assert(body.includes('Submit for final access approval'));assert(body.includes(link));assert(body.includes('Available Courses List'));assert(body.includes('Customer No: 001-2026'));
assert.equal(customerLabel({name:'Test - Oatlands',customer_no:null}),'Test - Oatlands');
assert.equal(customerLabel({name:'Testers Golf',customer_no:null}),'TEST — no number · Testers Golf');
assert.equal(customerLabel({name:'Test Group',customer_no:'003-2026'}),'003-2026 · Test Group');
assert(!invitationBody({group:{name:'TEST customer',customer_no:null},link}).includes('Customer No:'));
assert.throws(()=>emailDraft('customer@example.com\r\nBCC:other@example.com','hello',body));
console.log('Passed: addressed draft roundtrip, secure link, instructions, customer number, TEST exclusion and header-injection rejection');

const html=invitationHtml({group:{name:'<b>Carey & Friends</b>',customer_no:'001"'},link});
assert(html.includes('href="https://example.supabase.co/auth/v1/verify?token=private&amp;type=magiclink"'));
assert(html.includes('&lt;b&gt;Carey &amp; Friends&lt;/b&gt;'));
assert(html.includes('Open Golf Event Scorer'));
assert.throws(()=>invitationHtml({group,link:'javascript:alert(1)'}));
let written;
Object.defineProperty(globalThis,'navigator',{value:{clipboard:{write:async items=>{written=items[0];}}},configurable:true});
globalThis.ClipboardItem=class{constructor(data){this.data=data;}};
await copyFormattedInvitation(html,body);
assert.equal(await written.data['text/html'].text(),html);
assert.equal(await written.data['text/plain'].text(),body);
let listener,removed=false,formats={};
navigator.clipboard.write=async()=>{throw Error('denied');};
globalThis.document={addEventListener:(type,fn)=>{listener=fn;},removeEventListener:()=>{removed=true;},execCommand:()=>{listener({clipboardData:{setData:(type,data)=>{formats[type]=data;}},preventDefault(){}});}};
await copyFormattedInvitation(html,body);assert.equal(formats['text/html'],html);assert.equal(formats['text/plain'],body);assert(removed);
document.execCommand=()=>false;await assert.rejects(copyFormattedInvitation(html,body),/Formatted copying is unavailable/);
console.log('Passed: secure clickable link, escaped customer text, HTML and plain-text clipboard formats, denied-permission fallback and truthful copy failure.');

// Optional roster wording must survive both invitation formats.
for(const message of [invitationBody({group,link}),invitationHtml({group,link})]) {
 assert(message.includes('Player names are optional at this stage.'));
 assert(message.includes('You do not need to supply names for the full number of golfers requested.'));
 assert(message.includes('You can add the remaining players later as they join your group.'));
}
const {validatePlayers}=await import('../products/golf-event-scorer-assets/player-list.mjs');
assert.deepEqual(validatePlayers([],16),[]);
assert.equal(validatePlayers([{firstName:'John',lastName:'Carey',registration:'1234567'}],16).length,1);
assert.throws(()=>validatePlayers([{firstName:'John',lastName:'Carey',registration:''}],16),/Golf ID/);
console.log('Passed: optional names in both email formats, empty and partial rosters accepted with supplied-player validation retained.');
const pending={name:'Organiser: John Carey',organiser_name:'John Carey',customer_no:'002-2026',group_name_pending:true};
assert.equal(customerLabel(pending),'002-2026 · Organiser John Carey — Group Name pending');
assert(invitationBody({group:pending,link}).includes('Organiser: John Carey'));
assert(!invitationBody({group:pending,link}).includes('Organiser: Organiser:'));
assert.match(invitationHtml({group:pending,link}),/<ol\b/);
const {createGroupApi}=await import('../products/golf-event-scorer-assets/group-api.mjs');
let called;
const api=createGroupApi({rpc:async(name,args)=>{called={name,args};return {data:null,error:null};}});
await api.submitSetup('group-id',1,16,[],'Requested course',[],'The Wonder Golfers');
assert.equal(called.name,'ges_submit_named_setup');assert.equal(called.args.p_group_name,'The Wonder Golfers');assert.deepEqual(called.args.p_players,[]);

const {finalApprovalBody,finalApprovalHtml,formattedDraftFile,approvalSubject}=await import('../products/golf-event-scorer-assets/customer-invitation.mjs');
const approvalGroup={id:'approved-fixture',name:'Test - <b>Golf Group</b>',organiser_name:'Jamie Example',golfer_count:20,courseRequests:[{name:'Oatlands GC',confirmed:true,approved:true}]};
const approval=finalApprovalHtml(approvalGroup);
const approvalText=finalApprovalBody(approvalGroup);
assert(approval.includes('href="https://app.golfeventscorer.com/groups.html?group=approved-fixture"'));
assert(approvalText.includes('https://app.golfeventscorer.com/groups.html?group=approved-fixture'));
assert(approval.includes('&lt;b&gt;Golf Group&lt;/b&gt;'));
assert(!approval.includes('<b>Golf Group</b>'));
assert.match(approval,/align="right"[^>]*><img src="https:\/\/app\.golfeventscorer\.com\/away-golf-mascot-mini\.png"/);
for(const message of [approval,approvalText]){
 assert(message.includes('Jamie,'));
 assert(message.includes('up to 20 players at Oatlands GC.'));
 assert(message.includes('The Oatlands GC score card has been checked'));
 assert(message.includes('email address that received this approval'));
 assert(message.includes('Install page as app')&&message.includes('Create Desktop shortcut')&&message.includes('Add to Dock'));
 assert(!message.includes('TEST — no number'));
}
const pendingCourse={name:'Waiting GC',confirmed:true,approved:false};
const partial=finalApprovalBody({...approvalGroup,courseRequests:[...approvalGroup.courseRequests,pendingCourse]},'');
assert(partial.includes('Hello,')&&!partial.includes('Jamie')&&!partial.includes(pendingCourse.name));
assert(partial.includes('remaining requested courses'));
const approvalDraft=formattedDraftFile('organiser@example.invalid',approvalSubject,approvalText,approval);
assert(approvalDraft.startsWith('X-Unsent: 1\r\nTo: organiser@example.invalid'));
assert.equal(Buffer.from(approvalDraft.split('Content-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n')[1].split('\r\n--')[0],'base64').toString('utf8'),approval);

for(const message of [invitationBody({group,link}),invitationHtml({group,link})]){
 assert(message.includes('Open this email on the tablet or PC'));
 assert(message.includes('even if the App is already on your Home Screen'));
 assert(message.includes('then use the Golf Event Scorer Home Screen icon for planning'));
 assert(message.includes('copy a 2 column list'));
 assert(message.includes('immediately commence designing your next event'));
}
const {invitationDraftFile}=await import('../products/golf-event-scorer-assets/customer-invitation.mjs');
const ready={email:'demo@example.invalid',link,ready:true,group:{id:'fixture',name:'TEST <Oatlands>',organiser_name:'Grant fixture',setup_status:'active',golfer_count:50,is_test_customer:true},courses:[{name:'Oatlands GC'}]};
assert(invitationBody(ready).includes('approved for up to 50 golfers'));assert(invitationBody(ready).includes('Oatlands GC'));assert(!invitationBody(ready).includes('click Submit for final access approval'));assert(invitationHtml(ready).includes('&lt;Oatlands&gt;'));
for (const invitation of [{group,link},ready]) {
 const formatted=invitationHtml(invitation);
 assert.match(formatted,/align="right"[^>]*><img src="https:\/\/app\.golfeventscorer\.com\/away-golf-mascot-mini\.png"/);
 assert(formatted.includes('href="https://app.golfeventscorer.com/groups.html'+(invitation.group.id?'?group=fixture':'')+'"'));
 assert(formatted.includes('request a fresh sign-in link</a>'));
 for (const message of [invitationBody(invitation),invitationHtml(invitation)]) {
  assert(message.includes('Chrome on Android or Safari on iPhone or iPad'));
  assert(message.includes('Add to Home Screen'));
 }
}
const eml=invitationDraftFile(ready);assert(eml.startsWith('X-Unsent: 1\r\nTo: demo@example.invalid'));const part=eml.split('Content-Type: text/html; charset=UTF-8\r\nContent-Transfer-Encoding: base64\r\n\r\n')[1].split('\r\n--')[0];const decoded=Buffer.from(part,'base64').toString('utf8');assert.equal(decoded,invitationHtml(ready));assert(decoded.includes('href="https://example.supabase.co/auth/v1/verify?token=private&amp;type=magiclink"'));assert.throws(()=>invitationDraftFile({...ready,email:'x\r\nBcc:other@example.invalid'}));
console.log('Ready email: approved summary without setup request, escaped HTML, unsent MIME draft, clickable anchor roundtrip and recipient injection protection passed.');
