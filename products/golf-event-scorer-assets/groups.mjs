import {eventPlayerRows,mountEventPlayerList,strokeIntakeKey,strokeIntakeModes,allowsGenericHandicap} from './event-player-list.mjs';
import {playerSavePlan,verifyPlayerSave,saveNamedPlayerGroup} from './player-save.mjs';
import {australianDate,australianDateTime} from './date-format.mjs';
import {revealEventManagement,eventRetirementTarget} from './event-navigation.mjs';
import {startUpdateCheck} from './app-update.mjs';
startUpdateCheck();
import {maintainStorage,releaseVerifiedDrafts,retireLocalEvent,isPurgeTestName,purgeDeletedTestEvent} from './storage-maintenance.mjs';
maintainStorage();
import {prepareRepeatRequest} from './repeat-event.mjs';
import {approvalMessage,approvalProgress} from './course-approval.mjs';
import {chooseSetupGroup,setupGroupTarget,setupSignInUrl,signInReturnMessage} from './invitation-routing.mjs';
import {SetupDraftStore,importCourseList} from './setup-draft.mjs';
import {startOwnerNotifications} from './owner-notifications.mjs';
import {qualifierListKey} from './qualifier-import.mjs';
import {mountPlayerList,handicapLabel,groupPlayerForIntake} from './player-list.mjs';
import {courseSearchChoices,courseSearchMatches,alphabeticalCourses,courseIsAvailable} from './course-search.mjs';
import {customerLabel,finalApprovalBody,finalApprovalHtml,approvalSubject,formattedDraftFile,invitationBody,invitationHtml,invitationSubject,copyFormattedInvitation,emailDraft,invitationDraftFile} from './customer-invitation.mjs';
import {createGroupApi, validateAccountConfig} from './group-api.mjs';
const $=id=>document.getElementById(id);
const linkProblem=signInReturnMessage(location.href);
let ownerNotifications=null;
let invitationRequestId=crypto.randomUUID(),preparedInvitation=null,readyCourses=[];
let setupPlayers=null,setupScope=null,setupUserId='',setupDirty=false,setupReviewDirty=false,restoringSetup=false,courseRequests=[];const setupDrafts=new SetupDraftStore();
let eventPlayers=null,eventPlayerGroup=null,permanentPlayers=[],rosterSaveInProgress=false,signedInUser=null,draftListRequest=0;
let client,api,owner=false,groups=[],courses=[],selected='',editing=null,loadSerial=0,busy=false;
const privateSections=['helpInbox','owner','groups','approvals','setup','review','organiserHome','roster','events','eventEditor'];
function message(text,error=false){show('message',!!text);$('message').textContent=text;$('message').classList.toggle('error',error);}
function show(id,visible){$(id).hidden=!visible;}
function entry(text){const n=document.createElement('div');n.className='entry';n.textContent=text;return n;}
function button(parent,text,handler){const b=document.createElement('button');b.type='button';b.textContent=text;b.onclick=()=>action(handler);parent.append(b);}
function playerSaveStatus(text,error=false){const el=$('playerSaveStatus');if(!el)return;el.textContent=text;el.classList.toggle('error',error);el.setAttribute('role',error?'alert':'status');}
function plannerNavigationReady(){
 if(rosterSaveInProgress){playerSaveStatus('Please wait for the player save to finish.',true);return false;}
 return true;
}
function current(){const g=groups.find(g=>g.id===selected);if(!g)throw new Error('Choose a customer group.');return g;}
function status(g){return g.archived_at?'Archived':!g.enabled?'Suspended':({awaiting_setup:'Awaiting organiser setup',pending_review:'Awaiting owner approval',active:g.change_request_pending?'Active — changes awaiting approval':'Active'}[g.setup_status]||'Awaiting setup');}
function setupIntakeKey(groupId){return qualifierListKey(setupUserId,groupId);}
function setupIntake(groupId){
 try{return JSON.parse(localStorage.getItem(setupIntakeKey(groupId))||'{}');}
 catch{return {};}
}
function renderPlanningAccess(g){
 const active=g.enabled&&!g.archived_at&&g.setup_status==='active';
 show('planningLimits',active);
 if(!active)return;
 const {ready,total}=approvalProgress(courseRequests,courses);
 const courseLabel=ready===1?'Course':'Courses';
 $('planningPlayers').textContent=g.golfer_count+' Players';
 $('planningCourses').textContent=ready+' '+courseLabel;
 const metadata=signedInUser?.user_metadata;
 const accountName=metadata?.first_name||metadata?.given_name||metadata?.full_name||metadata?.name;
 const groupName=g.submitted_by===signedInUser?.id?g.organiser_name:'';
 const firstName=String(accountName||groupName||'').trim().split(/\s+/)[0];
 const greeting=firstName?firstName+', your':'Your';
 const courseMessage=ready===1?'1 course has been tested for data accuracy and included.':
   ready>1?ready+' courses have been tested for data accuracy and included.':
   'Courses will be available once their data has been checked and access confirmed.';
 const pending=g.change_request_pending?' Your requested changes are awaiting owner approval.':'';
 const remaining=ready>0&&ready<total?' The other requested courses are awaiting checks or approval.':'';
 const readyMessage=ready?' You are now ready to commence your planning.':'';
 $('activationMessage').textContent=greeting+' organiser access has been established to a maximum of '+g.golfer_count+
   ' players. '+courseMessage+remaining+' Player numbers and courses can be changed on request.'+readyMessage+pending;
}
function placePlayerEntry(approved){
 $('playerEntryMenu').open=false;
 $(approved?'approvedPlayerEntry':'publicPlayerEntry').append($('playerEntryMenu'));
 show('playerJoin',!approved&&!owner);
}
function showSavedPlayerEvents(){
 const links=$('savedPlayerEventLinks');
 links.replaceChildren();
 const add=(label,href)=>{
  const link=document.createElement('a');
  link.className='planning-button';
  link.textContent=label;
  link.href=href;
  links.append(link);
 };
 const stored=key=>{try{return JSON.parse(localStorage.getItem(key));}catch{return null;}};
 const stroke=stored('awayGolf13');
 if(stroke?.cloud?.eventId&&['player','spectator'].includes(stroke.cloud.role)&&!stroke.event?.awardedResults?.finishedAt){
  add(stroke.event?.name||'Re-join Stroke Play','player.html');
 }
 const match=stored('gesMatchplayLastView');
 const entries=[match,...Object.entries(stored('gesMatchplaySavedNames')||{}).map(([key,name])=>{
  const [eventId,role]=key.split(':');
  return {eventId,role,name};
 })];
 const seen=new Set();
 for(const view of entries){
  if(!/^[0-9a-f-]{36}$/i.test(view?.eventId||'')||!['player','spectator'].includes(view.role))continue;
  const key=view.eventId+':'+view.role;
  if(seen.has(key)||!(localStorage.getItem('gesMatchplay:'+key)||sessionStorage.getItem('gesMatchplay:'+key)))continue;
  seen.add(key);
  const roleLabel=view.role==='spectator'?' (spectator)':'';
  add((view.name||'Re-join Match Play')+roleLabel,'matchplay.html?'+new URLSearchParams({event:view.eventId,role:view.role}));
 }
 show('savedPlayerEvents',links.childElementCount>0);
}
function closeDraftList(){
 draftListRequest++;
 show('eventDrafts',false);
 $('openEventDrafts').setAttribute('aria-expanded','false');
 $('eventDraftList').replaceChildren();
}
async function openDraftList(){
 const g=current(), request=++draftListRequest, list=$('eventDraftList');
 const pressed=$('openEventDrafts');
 if(!$('eventDrafts').hidden){closeDraftList();return;}
 show('eventDrafts',true);
 pressed.setAttribute('aria-expanded','true');
 $('eventDraftsHeading').focus();
 list.textContent='Loading event plans…';
 try{
  const [events,liveEvents]=await Promise.all([api.events(g.id),api.publishedStrokeEvents(g.id)]);
  if(request!==draftListRequest)return;
  const published=new Set(liveEvents.map(event=>event.draft_id));
  const drafts=events.filter(event=>{
   const plan=event.planning_data?.event;
   return event.status==='draft'&&!published.has(event.id)&&
     !plan?.publishedAt&&!plan?.previewPublishedAt&&!plan?.publicationId&&!plan?.cloudEventId&&!plan?.joinCode;
  });
  list.replaceChildren();
  if(!drafts.length){list.textContent='There are no unpublished event plans.';return;}
  for(const event of drafts.reverse()){
   const match=event.planning_data?.event?.eventType==='matchplay';
   const row=entry('');
   const link=document.createElement('a');
   link.className='planning-button';
   link.textContent=event.name||'Untitled event';
   link.href=(match?'matchplay.html':'planner.html')+'?'+new URLSearchParams({group:g.id,event:event.id});
   link.onclick=()=>plannerNavigationReady();
   row.append(link,' · '+(match?'Match Play':'Stroke Play'));
   if(event.event_date)row.append(' · '+australianDate(event.event_date));
   list.append(row);
  }
 }catch{
  if(request===draftListRequest)list.textContent='Could not load the list. Close it and try again.';
 }
}
function clearEventIntake(){
 show('permanentPlayerListNameFields',false);
 $('permanentPlayerListName').value='';
 eventPlayers?.clear();
 $('strokeIntakeMode').value='';$('genericHandicap18').value='no';
 try{sessionStorage.removeItem(strokeIntakeKey(setupUserId,current().id));}catch{/* The on-screen list can still be cleared. */}
 playerSaveStatus('');
}
function openScoringFormat(){
 const heading=$('eventScoringFormatHeading');
 heading.focus({preventScroll:true});
 $('eventScoringFormat').scrollIntoView({block:'start'});
}
function renderSetupIntake(g){
 const type=$('setupEventType').value;
 const active=g.setup_status==='active';
 const stroke=$('chooseStrokePlay');
 const planningStroke=active&&type==='golf';
 const mode=$('strokeIntakeMode').value;
 show('strokeIntakeChoice',active);
 show('genericHandicapChoice',active&&allowsGenericHandicap(mode));
 show('chooseStrokePlay',!planningStroke);
 stroke.textContent=active?'Construct a Stroke Play Event':'Stroke Play';
 stroke.classList.toggle('planning-button',active);
 stroke.classList.toggle('secondary',!active);
 if(active){
  stroke.removeAttribute('aria-pressed');
  stroke.setAttribute('aria-expanded',String(type==='golf'));
  stroke.setAttribute('aria-controls','eventStrokePlayers');
 }else{
  stroke.removeAttribute('aria-expanded');
  stroke.removeAttribute('aria-controls');
  stroke.setAttribute('aria-pressed',String(type==='golf'));
 }
 show('chooseMatchPlay',!active);
 $('chooseMatchPlay').setAttribute('aria-pressed',String(type==='matchplay'));
 show('setupOpenMatch',active);
 $('setupOpenMatch').textContent=planningStroke?'Change to a Match Play Event':'Construct a Match Play Event';
 show('setupStrokePlayers',!active&&type==='golf');
 $('setupStrokePlayers').disabled=active||type!=='golf';
 show('eventStrokePlayers',planningStroke);
 $('openPermanentPlayers').href='roster.html?'+new URLSearchParams({group:g.id});
 $('setupOpenStroke').href='planner.html?'+new URLSearchParams({group:g.id,new:'1',intake:'1'});
 $('setupOpenMatch').href='matchplay.html?'+new URLSearchParams({group:g.id});
}
function saveSetupIntake(){
 if(!setupScope||restoringSetup)return;
 try{localStorage.setItem(setupIntakeKey(setupScope.group),JSON.stringify({
   ...setupIntake(setupScope.group),type:$('setupEventType').value
 }));}catch{/* Group setup recovery remains available. */}
}
function setupSnapshot(){return {firstEventType:$('setupEventType').value,qualifierPaste:setupDrafts.load(setupScope.user,setupScope.group)?.qualifierPaste||setupIntake(setupScope.group).qualifiers||'',groupName:$('setupGroupName').value,golferCount:$('golferCount').value,courseIds:checked('courseOptions'),additionalCourses:$('additionalCourses').value,coursePaste:$('coursePaste').value,...setupPlayers.draft()};}
function saveSetupDraft(){if(restoringSetup||!setupScope||!setupPlayers||!setupDirty)return;const result=setupDrafts.save(setupScope.user,setupScope.group,setupScope.revision,setupSnapshot());$('setupDraftStatus').textContent=result.persisted?'Group setup changes saved in this browser at '+new Date(result.draft.savedAt).toLocaleTimeString()+'.':'This browser couldn’t save your group setup changes. Use Download group setup backup before closing this page.';if(!result.persisted){$('organiserAccountDetails').open=true;$('setupRecovery').open=true;}return result;}
function restoreSetupValues(g,draft){restoringSetup=true;try{$('setupEventType').value=draft.firstEventType??(draft.players?.some(p=>p.firstName)||draft.playerPaste?'golf':'');
renderSetupIntake(g);
if(g.group_name_pending)$('setupGroupName').value=draft.groupName??'';$('golferCount').value=draft.golferCount??'';$('additionalCourses').value=draft.additionalCourses??'';$('coursePaste').value=draft.coursePaste??'';setupPlayers?.dispose();setupPlayers=mountPlayerList($('setupPlayers'),draft.players||[],{optionalId:true,pasteText:draft.playerPaste,limit:()=>g.setup_status==='active'?g.golfer_count:$('golferCount').value,onChange:()=>{setupDirty=true;saveSetupDraft();playerSaveStatus('Player changes are entered on this device. Save Player List to Group Players before event planning.');}});const selected=new Set(draft.courseIds||[]);$('courseOptions').querySelectorAll('input[type=checkbox]').forEach(box=>box.checked=selected.has(box.value));updateCount();setupSubmitState(false);setupDirty=true;}finally{restoringSetup=false;}}
function restoreSetupDraft(g){setupScope={user:setupUserId,group:g.id,revision:g.setup_revision};setupDirty=false;setupReviewDirty=false;$('coursePaste').value='';$('coursePasteFeedback').textContent='';$('restoreSetupDraft').hidden=true;const draft=setupDrafts.load(setupUserId,g.id);if(!draft){$('setupDraftStatus').textContent=g.setup_status==='awaiting_setup'?'Your setup saves automatically on this device as you type. Submit when ready.':'';return;}if(g.setup_status==='active'){$('setupDraftStatus').textContent='You have group setup changes saved in this browser from '+australianDateTime(draft.savedAt)+'. Restore them to continue editing.';$('restoreSetupDraft').hidden=false;$('restoreSetupDraft').textContent='Restore saved group setup changes';$('restoreSetupDraft').onclick=()=>{restoreSetupValues(g,draft);setupReviewDirty=true;setupSubmitState(false,true,true);$('setupDraftStatus').textContent='Restored the device draft for review. Submit group-size or course changes for owner review.';$('restoreSetupDraft').hidden=true;saveSetupDraft();};return;}if(draft.baseRevision===g.setup_revision){restoreSetupValues(g,draft);$('setupDraftStatus').textContent='Restored your device draft from '+australianDateTime(draft.savedAt)+'. Not submitted yet.';}else{$('setupDraftStatus').textContent='A device draft is retained, but this customer’s cloud setup has changed. The submitted cloud information is shown. You can restore your draft for review.';$('restoreSetupDraft').hidden=false;$('restoreSetupDraft').textContent='Restore saved group setup changes';$('restoreSetupDraft').onclick=()=>{restoreSetupValues(g,draft);$('restoreSetupDraft').hidden=true;saveSetupDraft();};}}
function resetPrivate(){saveSetupDraft();setupScope=null;setupDirty=false;setupReviewDirty=false;show('organiserAccess',true);show('organiserAccountDetails',false);$('organiserAccountDetails').open=false;show('playerLimitRequest',false);setupPlayers?.dispose();setupPlayers=null;eventPlayerGroup=null;eventPlayers=null;permanentPlayers=[];$('eventStrokePlayers').querySelector('tbody').replaceChildren();$('accountAccessLink').textContent='Owner / organiser sign-in';$('accountAccessLink').href='#organiserAccess';show('activationApproved',false);show('playerHeading',true);$('playerJoin').classList.remove('compact-player-join');show('joiningRequestNotice',false);show('pendingRequests',false);$('pendingRequestList').replaceChildren();show('customerEngagement',false);show('ownerAlerts',false);owner=false;placePlayerEntry(false);closeDraftList();$('pageTitle').textContent='Players & organisers';privateSections.forEach(id=>show(id,false));['groupSelect','organiserList','playerList','eventList','customerList','courseOptions','courseReview','reviewSummary'].forEach(id=>$(id).replaceChildren());groups=[];courses=[];selected='';editing=null;owner=false;}
async function action(fn){if(busy)return;busy=true;const buttons=[...document.querySelectorAll('form button[type=submit],form button:not([type])')];buttons.forEach(b=>b.disabled=true);try{await fn();}catch(e){message(e.message||'Unable to save. Refresh and try again.',true);if($('setupFeedback').textContent==='Submitting setup…')$('setupFeedback').textContent=e.message||'Unable to submit. Please try again.';$('message').scrollIntoView({block:'center'});}finally{busy=false;buttons.forEach(b=>b.disabled=b.dataset.awaitingApproval==='true');}}
function bindForm(id,fn){$(id).onsubmit=e=>{e.preventDefault();action(()=>fn(e));};}
async function refresh(preferred=selected||new URLSearchParams(location.search).get('reviewGroup')||''){const serial=++loadSerial;resetPrivate();const {data,error}=await client.auth.getUser();if(serial!==loadSerial)return;
 if(error||!data.user||data.user.is_anonymous){
  show('login',true);show('account',false);
  const target=setupGroupTarget(location.href);
  if(target||linkProblem){
   show('playerJoin',false);
   $('signInGuidance').textContent='Enter the email address that received your invitation or approval. Select Request a sign-in link, then open the new email on this device to continue.';
   $('accountAccessLink').href='#login';
  }
  message(linkProblem||(!target?'Owners and organisers: enter your email below to access your account.':''),!!linkProblem);
  return;
 }
 signedInUser=data.user;setupUserId=data.user.id;show('login',false);show('account',true);$('signedInAs').textContent=`Signed in as ${data.user.email}`;
 const [isOwner,nextGroups]=await Promise.all([api.isOwner(),api.groups()]);
 const catalogue=isOwner?await api.courses():await api.courseOptions();const nextReady=isOwner?await api.readyInvitationCourses():[];if(serial!==loadSerial)return;readyCourses=nextReady;
 owner=isOwner;document.querySelector(owner?'#customerEngagement .engagement-columns':'#organiserHelpHost').append($('helpInbox'));$('helpInboxHeading').textContent=owner?'To assist an existing customer:':'Event help requests';show('organiserAccess',false);
 show('organiserAccountDetails',!owner&&nextGroups.length>0);
 if(owner)$('owner').after($('groups'));
 else $('organiserGroupDetails').append($('groups'));
 $('accountAccessLink').textContent=owner?'Owner administration':'Organiser Account details';
 $('accountAccessLink').href=owner?'#customerEngagement':nextGroups.length?'#organiserAccountDetails':'#account';
 if(!owner&&location.hash==='#organiserAccountDetails')$('organiserAccountDetails').open=true;show('playerHeading',owner);$('playerJoin').classList.toggle('compact-player-join',!owner);show('customerEngagement',owner);show('playerJoin',!owner);groups=nextGroups;courses=catalogue;if(owner)renderReadyInvitationCourses();$('pageTitle').textContent=owner?"Owner's Customer Administration Page":'Organiser setup & events' ;show('owner',owner);show('groups',groups.length>0);
 if(owner){if(!ownerNotifications)ownerNotifications=startOwnerNotifications({client,isOwner:()=>owner,onRequests:next=>{groups=next.map(g=>g.id===selected?(groups.find(x=>x.id===selected)||g):g);const pending=next.filter(g=>g.enabled&&!g.archived_at&&(g.setup_status==='pending_review'||g.change_request_pending));$('pendingRequestList').querySelectorAll('[data-live-request],:scope > button').forEach(n=>n.remove());for(const g of pending){if(![...$('groupSelect').options].some(o=>o.value===g.id))$('groupSelect').append(new Option(customerLabel(g)+' · '+status(g),g.id));const row=entry('');row.dataset.liveRequest='true';button(row,'Review Request - '+customerLabel(g)+' · '+g.golfer_count+' golfers',async()=>{groups=groups.map(x=>x.id===g.id?g:x);selected=g.id;$('groupSelect').value=g.id;await loadGroup();$('review').scrollIntoView({block:'start'});});$('pendingRequestList').append(row);}show('pendingRequests',pending.length>0||$('pendingRequestList').children.length>0);},onOpen:g=>action(async()=>{if(!g)return;groups=groups.map(x=>x.id===g.id?g:x);selected=g.id;$('groupSelect').value=g.id;await loadGroup();$('review').scrollIntoView({block:'start'});})});else void ownerNotifications.refresh();}else if(ownerNotifications){await ownerNotifications.stop();ownerNotifications=null;}

 $('groupHeading').textContent=owner?'Selected customer':'Your group';
 const help=await api.helpRequests();const activeHelp=help.filter(r=>['open','assisting'].includes(r.status));show('helpInbox',owner||activeHelp.length>0);$('helpRequestList').replaceChildren();activeHelp.slice().reverse().forEach(r=>{const row=entry(`${groups.find(g=>g.id===r.group_id)?.name||'Customer'} · ${r.description} · ${r.status}`);const link=document.createElement('a');link.href='help.html?request='+encodeURIComponent(r.id);link.textContent='Open help request';row.append(link);$('helpRequestList').append(row);});
 if(owner){try{const edits=await api.courseCorrections();if(edits.length){const row=entry(`${edits.length} organiser course correction(s) need review.`);const link=document.createElement('a');link.href='courses.html';link.textContent='Review course corrections';row.append(link);$('pendingRequestList').append(row);show('pendingRequests',true);}}catch{}const pending=groups.filter(g=>g.enabled&&!g.archived_at&&(g.setup_status==='pending_review'||g.change_request_pending));show('pendingRequests',pending.length>0||$('pendingRequestList').children.length>0);pending.forEach(g=>button($('pendingRequestList'),`Review Request - ${customerLabel(g)} · ${g.golfer_count} golfers · ${g.requested_course_ids.length} courses`,async()=>{selected=g.id;$('groupSelect').value=selected;await loadGroup();$('review').scrollIntoView({block:'start',behavior:'smooth'});}));}

 groups.forEach(g=>{const o=document.createElement('option');o.value=g.id;o.textContent=owner?customerLabel(g)+' · '+status(g)+(g.golfer_count?' · '+g.golfer_count+' golfers':''):(g.group_name_pending?'Organiser '+g.organiser_name+' — Group Name pending':g.name);$('groupSelect').append(o);if(owner){const row=entry('');row.className='customer-row';const text=document.createElement('span');row.dataset.search=customerLabel(g).toLowerCase();text.textContent=`${customerLabel(g)} · ${status(g)}${g.golfer_count?` · ${g.golfer_count} golfers`:''}`;row.append(text);button(row,'Review customer setup',async()=>{selected=g.id;$('groupSelect').value=selected;await loadGroup();$('review').scrollIntoView({block:'start',behavior:'smooth'});});$('customerList').append(row);}});
 filterCustomers();
 if(owner&&!groups.length)$('customerList').textContent='No customers yet. Create your first customer group below.';
 if(!groups.length&&!setupGroupTarget(location.href)){message(owner?'Create your first customer group below.':'Your account is ready. The owner needs to approve your group access.');return;}
 let remembered='';try{remembered=localStorage.getItem('gesLastSetupGroup:'+setupUserId)||'';}catch{}
 selected=chooseSetupGroup(groups,location.href,preferred,remembered);
 if(!selected){$('groupSelect').value='';message('This invitation is for a customer setup that is not available to the signed-in account. Check the email shown above and sign in with the email that received the invitation. Choose another group explicitly if needed.',true);return;}
 $('groupSelect').value=selected;await loadGroup();
}
function filterCustomers(){const q=$('customerSearch').value.trim().toLowerCase();$('customerList').querySelectorAll('.customer-row').forEach(row=>row.hidden=!row.dataset.search.includes(q));}
function checked(container){return [...$(container).querySelectorAll('input[type=checkbox]:checked')].map(n=>n.value);}
function checkRow(parent,id,text,checkedValue=false){const l=document.createElement('label');l.className='check';const box=document.createElement('input');box.type='checkbox';box.value=id;box.checked=checkedValue;const s=document.createElement('span');s.textContent=text;l.append(box,s);parent.append(l);return box;}
function courseName(id){return courses.find(c=>c.id===id)?.name||`Unavailable course (${id})`;}
function auDate(value,withTime=false){if(!value)return '';const date=new Date(/^\d{4}-\d{2}-\d{2}$/.test(value)?value+'T12:00:00':value);return new Intl.DateTimeFormat('en-AU',withTime?{day:'2-digit',month:'2-digit',year:'numeric',hour:'numeric',minute:'2-digit',second:'2-digit'}:{day:'2-digit',month:'2-digit',year:'numeric'}).format(date);}
function courseDetails(parent,c){const d=document.createElement('details');d.className='courseDetails';const s=document.createElement('summary');s.textContent=`View saved details: ${c.name}`;d.append(s);
 const details=c.details||{};
 const add=text=>{const p=document.createElement('p');p.textContent=text;d.append(p);};
 for(const [key,label] of [['region','Region'],['address','Address'],['website','Website'],['clubPhone','Club phone'],['clubEmail','Club email']])if(details[key])add(`${label}: ${details[key]}`);
 for(const [category,rawData] of [['Men',details],['Women',details.womenTeeData]]){
 const data=rawData&&GolfCourseCategories.data(details,category.toLowerCase());if(!data||!Object.keys(data.teeScorecards||{}).length)continue;add(category+'’s Tee Data');if(data.needsReview)add('Copied data — needs checking against the official card.');
 for(const [tee,card] of Object.entries(data.teeScorecards||{})){
  const info=data.teeDetails?.[tee]||{};add(`${info.name||tee} tee${info.colour?` · ${info.colour}`:''} · Par ${info.par||'not recorded'} · Slope ${info.slope||'not recorded'} · Scratch ${info.scratch||'not recorded'}`);
  const wrap=document.createElement('div');wrap.className='table-scroll';const table=document.createElement('table');const caption=document.createElement('caption');caption.textContent=`${info.name||tee} scorecard`;table.append(caption);
  const head=document.createElement('tr');['Hole','Par','Index','Metres'].forEach(t=>{const th=document.createElement('th');th.scope='col';th.textContent=t;head.append(th);});table.append(head);
  for(let i=0;i<18;i++){const row=document.createElement('tr');[i+1,card.par?.[i],card.index?.[i],card.metres?.[i]].forEach(v=>{const td=document.createElement('td');td.textContent=v===undefined||v===''?'—':String(v);row.append(td);});table.append(row);}wrap.append(table);d.append(wrap);
 }
 }
 if(!Object.keys(details.teeScorecards||{}).length&&!Object.keys(details.womenTeeData?.teeScorecards||{}).length)add('No saved hole-by-hole scorecard. Course details need checking before use.');
 const accepted=details.masterAcceptedAt||details.acceptedAt;if(accepted)add(`Latest accepted course update: ${auDate(accepted,true)}`);
 const confirmed=[...new Set((details.versions||[]).map(v=>v.confirmedDate).filter(Boolean))].sort().reverse();add(confirmed.length?`Saved confirmation dates: ${confirmed.map(value=>auDate(value)).join(', ')}`:'No saved confirmation date. Check this course against current club information.');parent.append(d);}
function updateCount(){
 const selectedCourseIds=checked('courseOptions');
 $('selectionCount').textContent=`(${selectedCourseIds.length} selected)`;
 if($('additionalCourseRequest').hidden)return;
 const group=current();
 const requestList=$('additionalCourseList');
 const choice=$('additionalCourseChoice');
 const available=alphabeticalCourses(courses.filter(c=>courseIsAvailable(c)&&
   !group.requested_course_ids.includes(c.id)&&!selectedCourseIds.includes(c.id)));
 choice.replaceChildren(new Option(available.length?'Choose a course':'No more courses available',''),
   ...available.map(c=>new Option(c.name,c.id)));
 $('addRequestedCourse').disabled=true;
 requestList.replaceChildren();
 const staged=courses.filter(c=>selectedCourseIds.includes(c.id)&&!group.requested_course_ids.includes(c.id));
 for(const course of alphabeticalCourses(staged)){
  const item=document.createElement('li');
  const remove=document.createElement('button');
  remove.type='button';remove.className='secondary';remove.textContent='Remove';
  remove.setAttribute('aria-label','Remove '+course.name);
  remove.onclick=()=>setCourseRequested(course.id,false);
  item.append(document.createTextNode(course.name+' '),remove);
  requestList.append(item);
 }
 show('additionalCourseList',staged.length>0);
 show('submitAdditionalCourses',staged.length>0);
}
function setCourseRequested(courseId,selected){
 const box=[...$('courseOptions').querySelectorAll('input[type=checkbox]')]
   .find(input=>input.value===courseId&&!input.disabled);
 if(!box)return;
 box.checked=selected;
 box.dispatchEvent(new Event('change',{bubbles:true}));
}
function applyCourseSearch(){const mode=$('courseSearchBy').value,value=$('courseSearchValue').value;let visible=0;$('courseOptions').querySelectorAll('input[type=checkbox]').forEach(box=>{const c=courses.find(c=>c.id===box.value);const matches=!!c&&courseIsAvailable(c)&&courseSearchMatches(c,mode,value);box.parentElement.hidden=!matches;if(matches)visible++;});$('courseSearchResult').textContent=`Showing ${visible} of ${courses.filter(courseIsAvailable).length} courses. Your ticked courses stay selected when you change the search.`;$('courseScrollRegion').scrollTop=0;}
function setCourseSearchChoices(){const mode=$('courseSearchBy').value,labels={alphabetical:['Starting letter','All letters'],region:['Region','All regions'],state:['State','All states / provinces'],country:['Country','All countries']};$('courseSearchValueLabel').textContent=labels[mode][0];$('courseSearchValue').replaceChildren(new Option(labels[mode][1],'__all__'));courseSearchChoices(courses.filter(courseIsAvailable),mode).forEach(value=>$('courseSearchValue').append(new Option(value||'Not recorded',value)));applyCourseSearch();}
function setupSubmitState(awaiting,active=false,changed=false){const b=$('setupSubmitButton');b.dataset.awaitingApproval=String(awaiting);b.disabled=awaiting;b.hidden=active&&!changed;b.textContent=awaiting?'Setup submitted successfully. Awaiting owner approval.':active?'Submit group size or course changes for owner review':'Submit for final access approval';$('setupFeedback').textContent='';}
function renderSetup(g,activePlayers=[]){
 const active=g.setup_status==='active';
 $('setupHeading').textContent=active?'Event setup':'Group setup request';
 $(active?'approvedSetupRecovery':'initialSetupRecovery').append($('setupRecovery'));
 $('setupRecovery').open=!active;
 show('setupGroupNameField',!active||g.group_name_pending);
 show('playerLimitRequest',active&&g.enabled&&!g.archived_at);
 show('additionalCourseRequest',active&&g.enabled&&!g.archived_at);
 $('additionalCourseRequest').open=false;
 const pendingCourses=courseRequests.filter(course=>!course.confirmed||course.approved===false);
 $('additionalCourseStatus').textContent=pendingCourses.length&&g.change_request_pending?
   'Awaiting course approval for '+pendingCourses.map(course=>course.name).join(', ')+'.':'';
 show('additionalCourseStatus',!!$('additionalCourseStatus').textContent);
 $('playerLimitRequest').open=false;
 show('reviewCapacityRequest',false);
 $(active?'approvedCapacityFields':'initialCapacityFields').append($('setupCapacityFields'));
 $('golferCountLabel').textContent=active?'Requested player limit':'Number of golfers in your group';
 setupSubmitState((g.setup_status==='pending_review'||g.change_request_pending),active,false);$('setupGroupName').value=g.group_name_pending?'':g.name;$('setupGroupName').readOnly=!g.group_name_pending;$('golferCount').value=g.requested_golfer_count||g.golfer_count||'';const currentPlayers=active?[]:g.requested_players||[];const intake=setupIntake(g.id);
if(active){
 permanentPlayers=activePlayers.filter(p=>p.active);
 show('loadPermanentPlayers',permanentPlayers.length>0);
 if(eventPlayerGroup!==g.id){
  eventPlayerGroup=g.id;playerSaveStatus('');
  show('permanentPlayerListNameFields',false);
  $('permanentPlayerListName').value='';
  eventPlayers=mountEventPlayerList($('eventStrokePlayers'),g.golfer_count);
 }
}else{eventPlayerGroup=null;eventPlayers=null;permanentPlayers=[];}
$('setupEventType').value=active?'':(intake.type??(currentPlayers.length?'golf':''));
if(active&&new URLSearchParams(location.search).get('plan')==='stroke')$('setupEventType').value='golf';
renderSetupIntake(g);
setupPlayers?.dispose();setupPlayers=mountPlayerList($('setupPlayers'),currentPlayers,{optionalId:true,limit:()=>active?g.golfer_count:$('golferCount').value,onChange:()=>{setupDirty=true;saveSetupDraft();}});$('coursePicker').hidden=g.setup_status!=='awaiting_setup';$('coursePicker').open=g.setup_status==='awaiting_setup';$('selectedCourses').replaceChildren();courseRequests.forEach(r=>{const row=entry(r.name+(r.confirmed?(r.approved===false?' — Complete · awaiting access approval':' — Confirmed and accessible'):' — Data being prepared · not yet accessible'));row.classList.toggle('pending-course',!r.confirmed);$('selectedCourses').append(row);});$('additionalCourses').value=g.additional_courses||'';$('courseOptions').replaceChildren();
 alphabeticalCourses(courses.filter(c=>courseIsAvailable(c)||g.requested_course_ids.includes(c.id))).forEach(c=>{const box=checkRow($('courseOptions'),c.id,c.name,g.requested_course_ids.includes(c.id));box.disabled=!courseIsAvailable(c);box.onchange=updateCount;});updateCount();$('courseSearchBy').value='alphabetical';setCourseSearchChoices();
 $('setupIntro').textContent=active?'':(g.setup_status==='pending_review'||g.change_request_pending)?'Your request is awaiting the owner’s course checks and approval. You can correct and resubmit it.':'Tell us how many golfers are in your group and choose the courses you intend to use. Player names and Golf IDs can be supplied now or added later.';if(active){$('countHelp').textContent='';$('setupPlayersHelp').textContent='These are your saved Group Players. Add names or paste a list, then save directly to your group. Existing player details are retained. The approved active-player limit is enforced.';$('setupReviewHelp').textContent='A changed group size or course selection will be sent to the owner for review; new course access starts only after approval.';}else{$('countHelp').textContent='This is the total number of golfers who may participate in your events from time to time—not the number playing in any particular event.';$('setupPlayersHelp').textContent='Providing the names you already have will make setting up your events easier because those players will be added to your Player List on approval. You do not need to supply names for the full number of golfers requested. You can add the remaining players later as they join your group. You can paste names along with GolfLink, GA handicap and email when you have them. Choose No Official Handicap only when that applies.';$('setupReviewHelp').textContent='Your player list, selected courses and group size will be sent to the owner for review. Changes after activation require a new review.';}restoreSetupDraft(g);
}
async function renderReview(g){$('reviewCoursesLink').href='courses.html?group='+encodeURIComponent(g.id);$('reviewSummary').replaceChildren();$('courseReview').replaceChildren();const summary=entry(g.golfer_count?`${g.golfer_count} golfers in the group · ${courseRequests.length} requested courses`:'The organiser has not submitted a setup request yet.');$('reviewSummary').append(summary);if(g.change_request_pending)$('reviewSummary').append(entry('Current allowance: '+g.golfer_count+' golfers. Requested allowance: '+g.requested_golfer_count+'. Existing access remains active until approval.'));const submittedPlayers=g.requested_players||[];if(g.setup_status==='active')$('reviewSummary').append(entry('Player access is managed directly in Group Players and is not part of this group-size or course-access approval.'));else{$('reviewSummary').append(entry(`${submittedPlayers.length} player names supplied. On setup approval new players are added automatically; existing player details are retained.`));const playerDetails=document.createElement('details'),playerSummary=document.createElement('summary');playerSummary.textContent=`Player names supplied (${submittedPlayers.length}) — press to view`;playerDetails.className='supplied-player-details';playerDetails.append(playerSummary);for(const p of submittedPlayers)playerDetails.append(entry(`${p.firstName} ${p.lastName} · Golf ID: ${handicapLabel(p)}`));$('reviewSummary').append(playerDetails);}
 if(g.submitted_at)$('reviewSummary').append(entry(`Submitted ${australianDateTime(g.submitted_at)}`));
 const progress=approvalProgress(courseRequests,courses);$('reviewSummary').append(entry(`${progress.total} requested courses · ${progress.ready} confirmed and ready · ${progress.total-progress.ready} still being prepared or awaiting access confirmation`));
 const confirmed=document.createElement('div'),pending=document.createElement('div');
 for(const [host,label] of [[confirmed,'Confirmed Courses'],[pending,'Yet to be reviewed']]){const h=document.createElement('h3');h.textContent=label;$('courseReview').append(h,host);}
 for(const request of courseRequests){const row=entry(''),title=document.createElement('strong');title.textContent=request.name;row.append(title);row.classList.add('course-request-row');(request.confirmed?confirmed:pending).append(row);
  if(request.course_id){const c=courses.find(c=>c.id===request.course_id);if(!request.confirmed&&c){const box=checkRow(row,c.id,'I have checked this course and confirm its data is up to date.');box.onchange=()=>{if(!box.checked)return;action(async()=>{try{await api.reviewRequestedCourse(g,request,c,true);await refresh(g.id);}catch(e){box.checked=false;throw e;}});};}
   const link=document.createElement('a');link.href='courses.html?course='+encodeURIComponent(request.course_id)+'&group='+encodeURIComponent(g.id);link.textContent='Check or prepare course data';row.append(link);if(c)courseDetails(row,c);
  }else{const note=document.createElement('p');note.textContent='No master course linked yet. Choose an existing course or create a course to prepare its data.';row.append(note);const select=document.createElement('select');select.append(new Option('Choose the matching master course…',''));alphabeticalCourses(courses.filter(courseIsAvailable)).forEach(c=>select.append(new Option(c.name,c.id)));select.setAttribute('aria-label','Match '+request.name+' to master course');row.append(select);
   button(row,'Link selected course',async()=>{const c=courses.find(c=>c.id===select.value);if(!c)throw Error('Choose the matching master course first.');await api.reviewRequestedCourse(g,request,c,false);await refresh(g.id);});
   button(row,'Create course to prepare data',async()=>{const id=await api.createRequestedCourse(g,request);location.href='courses.html?course='+encodeURIComponent(id)+'&group='+encodeURIComponent(g.id);});
  }
 }
 if(!progress.ready)confirmed.append(entry('No courses confirmed yet. You may activate planning while course preparation continues.'));
 if(progress.ready===progress.total)pending.append(entry('All requested courses are confirmed.'));
 if(g.reviewed_at)$('reviewSummary').append(entry(`Activated ${australianDateTime(g.reviewed_at)}`));
 show('activateGroup',true);document.querySelector('#activateGroup button').hidden=!(g.enabled&&(g.setup_status==='pending_review'||g.change_request_pending));
}
function downloadEmailDraft(content,filename){
 const url=URL.createObjectURL(new Blob([content],{type:'message/rfc822'}));
 const link=document.createElement('a');
 link.href=url;
 link.download=filename;
 link.click();
 setTimeout(()=>URL.revokeObjectURL(url),1000);
}
function prepareApprovalEmail(row,email,group,organiserName){
 const existing=row.querySelector('.approval-email-tools');
 if(existing){existing.scrollIntoView({block:'center'});return;}
 const panel=document.createElement('div');
 panel.className='approval-email-tools invitation-actions';
 const body=finalApprovalBody(group,organiserName);
 const html=finalApprovalHtml(group,organiserName);
 const feedback=document.createElement('p');
 feedback.setAttribute('role','status');
 button(panel,'Copy formatted approval',async()=>{
  await copyFormattedInvitation(html,body);
  feedback.textContent='Formatted approval copied. Paste it into a new message in your email app or webmail.';
 });
 const open=document.createElement('a');
 open.className='planning-button';
 open.textContent='Open approval email';
 open.href=emailDraft(email,approvalSubject,'');
 open.onclick=event=>{
  event.preventDefault();
  return action(async()=>{
   await copyFormattedInvitation(html,body);
   feedback.textContent='Formatted approval copied. Paste it into the new email and keep its formatting.';
   location.href=open.href;
  });
 };
 panel.append(open);
 button(panel,'Download formatted approval draft',()=>{
  downloadEmailDraft(formattedDraftFile(email,approvalSubject,body,html),'Golf-Event-Scorer-approval.eml');
  feedback.textContent='Formatted approval draft downloaded with the link to this group.';
 });
 const help=document.createElement('p');
 help.textContent='Copy the approval to paste into webmail, or open a new message and paste the copied approval. The downloaded draft already includes the design and link.';
 panel.append(help,feedback);
 row.append(panel);
 panel.scrollIntoView({block:'center'});
}
async function loadGroup(){saveSetupDraft();setupScope=null;setupDirty=false;const serial=++loadSerial,g=current();['approvals','setup','review','organiserHome','roster','events','eventEditor'].forEach(id=>show(id,false));editing=null;['organiserList','playerList','eventList'].forEach(id=>$(id).replaceChildren());const activeOrganiser=!owner&&g.enabled&&!g.archived_at&&g.setup_status==='active';show('activationApproved',activeOrganiser);placePlayerEntry(activeOrganiser);closeDraftList();$('selectedCustomerNo').value=g.customer_no||'TEST';$('groupStatus').textContent=status(g);show('joiningRequestNotice',owner&&g.enabled&&!g.archived_at&&(g.setup_status==='pending_review'||g.change_request_pending));$('groupStatus').classList.toggle('active-status',g.enabled&&g.setup_status==='active');sessionStorage.setItem('gesSelectedGroup',g.id);try{localStorage.setItem('gesLastSetupGroup:'+setupUserId,g.id);}catch{}
 $('customerContactLink').href='customers.html?group='+encodeURIComponent(g.id);
 show('planningLimits',false);
 courseRequests=await api.courseRequests(g.id);if(serial!==loadSerial)return;
 renderPlanningAccess(g);
 if(owner&&g.enabled&&!g.archived_at&&g.setup_status==='active'&&new URLSearchParams(location.search).get('plan')==='stroke'){
  const activePlayers=await api.players(g.id);if(serial!==loadSerial)return;
  show('setup',true);renderSetup(g,activePlayers);
 }
 if(owner){show('approvals',true);show('review',true);$('customerName').value=g.group_name_pending?'':g.name;$('renameGroup').hidden=!!g.group_name_pending;await renderReview(g);const members=await api.organisers(g.id);if(serial!==loadSerial)return;
 if(!members.length)$('organiserList').textContent='No organisers approved yet.';
 for(const member of members){
  const row=entry(`${member.email} · ${member.enabled?'Access approved':'Suspended'}`);
  button(row,member.enabled?'Suspend organiser':'Restore organiser',async()=>{
   await api.setOrganiserEnabled(g.id,member.user_id,!member.enabled);
   await refresh(g.id);
  });
  if(member.enabled&&g.setup_status==='active'){
   const organiserName=member.user_id===g.submitted_by||members.length===1?g.organiser_name:'';
   const approvalGroup={...g,courseRequests:courseRequests.map(request=>({...request,confirmed:request.confirmed&&courses.some(course=>course.id===request.course_id)}))};
   button(row,'Prepare approval email',()=>prepareApprovalEmail(row,member.email,approvalGroup,organiserName));
  }
  $('organiserList').append(row);
 }
 $('toggleGroup').textContent=g.enabled?'Suspend group access':'Restore group access';
 }else{show('setup',g.enabled);let activePlayers=[];if(g.enabled&&g.setup_status==='active'){const [players,events]=await Promise.all([api.players(g.id),api.events(g.id)]);if(serial!==loadSerial)return;activePlayers=players;show('organiserHome',true);show('events',true);}renderSetup(g,activePlayers);}
 if(owner||(g.enabled&&g.setup_status==='active')){
  const events=await api.events(g.id);if(serial!==loadSerial)return;releaseVerifiedDrafts(events);for(const e of events)if(e.status==='archived')retireLocalEvent(eventRetirementTarget(e,events));show('events',true);
  const startEvent=$('startCustomerEvent');
  const newEvent=$('newCustomerEvent');
  newEvent.open=false;
  newEvent.hidden=!owner||!g.enabled||!!g.archived_at||g.setup_status!=='active';
  startEvent.href='groups.html?'+new URLSearchParams({group:g.id,plan:'stroke'})+'#eventScoringFormat';
  const matchplay=$('startMatchplayEvent');
  matchplay.hidden=g.golfer_count<8;
  matchplay.href='matchplay.html?group='+encodeURIComponent(g.id);
  startEvent.onclick=event=>{
   if(!plannerNavigationReady())return false;
   if(event.ctrlKey||event.metaKey||event.shiftKey||event.altKey)return;
   event.preventDefault();
   return action(async()=>{
    if($('setup').hidden){
     const players=await api.players(g.id);
     if(serial!==loadSerial)return;
     renderSetup(g,players);
     show('setup',true);
    }
    $('setupEventType').value='golf';
    renderSetupIntake(g);
    history.replaceState(null,'',startEvent.href);
    openScoringFormat();
   });
  };
  matchplay.onclick=()=>plannerNavigationReady();
  events.slice().reverse().forEach(e=>{
   const matchplayEvent=e.planning_data?.event?.eventType==='matchplay';
   const publishedMatchplay=matchplayEvent&&Boolean(e.planning_data.event.publishedAt);
   const displayStatus=publishedMatchplay&&e.status!=='archived'?'published':e.status;
   const row=entry(`${e.name} · ${australianDate(e.event_date)} · ${e.field_size} players · ${displayStatus}`);row.classList.add("event-list-entry");row.id="event-record-"+e.id;const metadata=document.createElement("span");metadata.textContent=row.textContent;row.textContent="";row.append(metadata);
   const helpLink=document.createElement('a');helpLink.className='planning-button';helpLink.href='help.html?group='+encodeURIComponent(g.id)+'&event='+encodeURIComponent(e.id);helpLink.textContent=owner?'Event help & saved plan':'Request Help';if(!matchplayEvent)row.append(helpLink);
   if(g.enabled&&!g.archived_at)button(row,matchplayEvent?(e.status==='archived'?'View Match Play results':'Open Match Play'):(e.status==='draft'?'Open event planner':'View event results'),()=>{if(!plannerNavigationReady())return;location.href=(matchplayEvent?'matchplay.html':'planner.html')+'?group='+encodeURIComponent(g.id)+'&event='+encodeURIComponent(e.id);});
   if(!matchplayEvent)button(row,'Create next event',async()=>{if(!plannerNavigationReady())return;const name=prompt('Name for the new event:',e.name+' — Next event');if(!name?.trim())return;const date=prompt('Start date (YYYY-MM-DD):','');if(!date)return;if(!/^\d{4}-\d{2}-\d{2}$/.test(date))throw Error('Enter the date as YYYY-MM-DD.');const request=prepareRepeatRequest(localStorage,setupUserId,e.id,name,date);const id=await api.repeatEvent(e,request.name,request.date,request.requestId);location.href='planner.html?group='+encodeURIComponent(g.id)+'&event='+encodeURIComponent(id);});
   if(e.status!=='archived'&&!publishedMatchplay)button(row,'Archive event',async()=>{if(!confirm('Archive '+e.name+'? The plan and scores are retained; the join code stops working.'))return;await api.manageRecord('event',e,'archive');const cleanup=retireLocalEvent(eventRetirementTarget(e,events));if(cleanup.protected)alert('Event archived online. Unsent changes or saved copies needing review remain on this device.');await refresh(g.id);});
   else if(!e.planning_data?.event?.publishedAt&&!e.planning_data?.event?.finalResults)button(row,'Restore draft',async()=>{await api.manageRecord('event',e,'restore');await refresh(g.id);});
   button(row,'Delete event permanently',async()=>{const test=isPurgeTestName(e.name);const name=prompt(test?'Permanently erase '+e.name+'? All event plans, scores, results, saved copies and event-use history will be deleted. Shared players and courses are kept. Offline devices clear their copies when they reconnect with the updated app. Type the event name to confirm:':'Permanently delete '+e.name+' and all its online scores and publication? Group players and a compact customer-use entry are kept. Type the event name to confirm:');if(name===null)return;const result=await api.manageRecord('event',e,'delete',name);if(result?.purged)purgeDeletedTestEvent({...eventRetirementTarget(e,events),name:e.name,liveIds:result.liveIds});else retireLocalEvent({...eventRetirementTarget(e,events),deleted:true});await refresh(g.id);});$('eventList').append(row);
  });
 }
 if(owner){$('archiveCustomer').textContent=g.archived_at?'Restore archived customer':'Archive customer';$('toggleGroup').hidden=!!g.archived_at;}

 message('');document.querySelector('#roster a').href='roster.html?group='+encodeURIComponent(g.id);
 const focused=revealEventManagement(document,location.href,g.id);
 if(focused.missing)message('That saved event is no longer available. Choose an event from the list below.',true);
 if(activeOrganiser&&!focused.opened&&!focused.missing&&!location.hash&&setupGroupTarget(location.href)===g.id){
  $('organiserHome').scrollIntoView({block:'start'});
 }
}
function renderReadyInvitationCourses(){
 const ids=new Set(checked('inviteCourseOptions'));$('inviteCourseOptions').replaceChildren();
 alphabeticalCourses(readyCourses).forEach(c=>{const box=checkRow($('inviteCourseOptions'),c.id,c.name,ids.has(c.id));box.onchange=()=>{invitationChanged();updateInviteCourseCount();};});updateInviteCourseCount();
}
function updateInviteCourseCount(){$('inviteCourseCount').textContent=checked('inviteCourseOptions').length+' confirmed courses selected';}
function invitationChanged(){invitationRequestId=crypto.randomUUID();preparedInvitation=null;show('invitationReady',false);}
function readyInvitationInput(){
 if($('inviteMode').value!=='ready')return {};
 const groupName=$('inviteGroupName').value.trim(),golferCount=Number($('inviteGolferCount').value),ids=checked('inviteCourseOptions');
 if(!groupName)throw Error('Enter the Group Name.');if(!Number.isInteger(golferCount)||golferCount<1||golferCount>10000)throw Error('Enter the number of golfers (1–10,000).');if(!ids.length)throw Error('Choose at least one confirmed course.');
 return {readySetup:{groupName,golferCount,courses:ids.map(id=>{const c=readyCourses.find(c=>c.id===id);if(!c)throw Error('A selected course changed. Refresh and review the course list.');return {id,revision:c.revision};})}};
}
async function initialise(){try{const cfg=validateAccountConfig(window.GES_ACCOUNT_CONFIG);client=window.supabase.createClient(cfg.url,cfg.key,{global:{fetch:window.GolfCloudRequest?.fetch},auth:{storageKey:'golfEventScorerGroupAuth',persistSession:true,detectSessionInUrl:true,autoRefreshToken:true}});api=createGroupApi(client,cfg.url);}catch(e){message(e.message,true);return;}
 bindForm('inviteCustomer',async()=>{
  const result=await api.prepareInvitation({email:$('inviteEmail').value.trim(),organiserName:$('inviteOrganiserName').value.trim(),isTest:$('inviteIsTest').checked,requestId:invitationRequestId,...readyInvitationInput()});
  preparedInvitation=result;
  const preview=document.createElement('template');
  preview.innerHTML=invitationHtml(result);
  for(const link of preview.content.querySelectorAll('a'))link.removeAttribute('href');
  $('invitationText').replaceChildren(preview.content);
  $('openInvitationEmail').href=emailDraft(result.email,invitationSubject(result),'');show('invitationReady',true);$('invitationStatus').textContent=(result.group.is_test_customer?'TEST invitation — no customer number. ':'')+(result.group.setup_status==='active'?'Ready-to-plan invitation prepared for ':'Invitation prepared for ')+result.email+'.';
  await refresh(result.group.id);show('inviteCustomer',true);show('invitationReady',true);$('invitationReady').scrollIntoView({block:'center'});
 });
 $('inviteCustomerButton').onclick=()=>{const visible=$('inviteCustomer').hidden;show('inviteCustomer',visible);$('inviteCustomerButton').setAttribute('aria-expanded',String(visible));if(visible)$('inviteEmail').focus();};
 ['inviteEmail','inviteOrganiserName','inviteIsTest'].forEach(id=>$(id).oninput=invitationChanged);
 ['inviteGroupName','inviteGolferCount'].forEach(id=>$(id).oninput=invitationChanged);
 $('inviteMode').onchange=()=>{invitationChanged();const ready=$('inviteMode').value==='ready';show('inviteReadySetup',ready);$('inviteGroupName').required=ready;$('inviteGolferCount').required=ready;};
 $('copyInvitation').onclick=()=>action(async()=>{if(!preparedInvitation)throw new Error('Prepare an invitation first.');await copyFormattedInvitation(invitationHtml(preparedInvitation),invitationBody(preparedInvitation));$('invitationStatus').textContent='Formatted invitation copied. Paste it into the body of a new email.';});
 $('openInvitationEmail').onclick=async event=>{event.preventDefault();await action(async()=>{if(!preparedInvitation)throw Error('Prepare an invitation first.');await copyFormattedInvitation(invitationHtml(preparedInvitation),invitationBody(preparedInvitation));$('invitationStatus').textContent='Formatted invitation copied. Paste it into the new email. Choose Keep Source Formatting if prompted.';location.href=$('openInvitationEmail').href;});};
 $('downloadInvitation').onclick=()=>action(async()=>{if(!preparedInvitation)throw Error('Prepare an invitation first.');downloadEmailDraft(invitationDraftFile(preparedInvitation),'Golf-Event-Scorer-invitation.eml');$('invitationStatus').textContent='Formatted draft downloaded with clickable links. Open it, check the recipient and send when ready.';});
 $('courseSearchBy').onchange=setCourseSearchChoices;$('courseSearchValue').onchange=applyCourseSearch;
 $('groupName').oninput=()=>{$('newCustomerNo').value=$('groupName').value.toUpperCase().includes('TEST')?'TEST':'Automatic';};
 $('customerSearch').oninput=()=>{filterCustomers();show('customerList',true);$('customersButton').setAttribute('aria-expanded','true');};
 bindForm('signIn',async()=>{const {error}=await client.auth.signInWithOtp({email:$('email').value.trim(),options:{emailRedirectTo:setupSignInUrl(location.href)}});if(error)throw error;message('Check your email for the new sign-in link. Open it on this device to continue to your organiser account.');});
 bindForm('createGroup',async()=>{const id=await api.createGroup($('groupName').value);$('createGroup').reset();await refresh(id);});
 bindForm('renameGroup',async()=>{const g=current();await api.renameGroup(g.id,$('customerName').value,g.setup_revision);await refresh(g.id);message('Group Name saved.');});
 bindForm('approve',async()=>{const g=current();await api.approveOrganiser(g.id,$('organiserEmail').value);$('approve').reset();await refresh(g.id);});
 $('accountAccessLink').onclick=()=>{
  if($('accountAccessLink').hash==='#organiserAccountDetails')$('organiserAccountDetails').open=true;
 };
 $('openPlanner').onclick=event=>{event.preventDefault();if(!plannerNavigationReady())return;clearEventIntake();$('setupEventType').value='';renderSetupIntake(current());openScoringFormat();};
 for(const [mode,name] of Object.entries(strokeIntakeModes))
  $('strokeIntakeMode').add(new Option(name,mode));
 $('strokeIntakeMode').onchange=()=>{
  if(!allowsGenericHandicap($('strokeIntakeMode').value))$('genericHandicap18').value='no';
  playerSaveStatus('');
  renderSetupIntake(current());
 };
 $('openEventDrafts').onclick=openDraftList;
 $('playerEntryMenu').ontoggle=()=>{if($('playerEntryMenu').open)showSavedPlayerEvents();};
 $('setupOpenMatch').onclick=()=>plannerNavigationReady();
 $('jumpToPlayerSave').onclick=()=>{
  const options=$('playerSaveOptions');
  options.focus({preventScroll:true});
  options.scrollIntoView({block:'center'});
 };
 function strokeIntake(editor){
  const mode=$('strokeIntakeMode').value;
  return {...editor.eventIntake(mode),mode,genericHandicap18:allowsGenericHandicap(mode)&&$('genericHandicap18').value==='yes'};
 }
 function writeStrokeIntake(groupId,{rows,...settings},profiles,namedList){
  const roster=eventPlayerRows(rows,profiles);
  sessionStorage.setItem(strokeIntakeKey(setupUserId,groupId),JSON.stringify({...settings,roster,namedList}));
 }
 $('setupOpenStroke').onclick=()=>{
  if(!plannerNavigationReady())return false;
  try{writeStrokeIntake(current().id,strokeIntake(eventPlayers),permanentPlayers);return true;}
  catch(error){playerSaveStatus(error.message,true);return false;}
 };
 $('clearEventPlayers').onclick=()=>{if(plannerNavigationReady())clearEventIntake();};
 $('loadPermanentPlayers').onclick=()=>{
  if(!plannerNavigationReady())return;
  eventPlayers.replace(permanentPlayers.map(groupPlayerForIntake));
  playerSaveStatus(permanentPlayers.length+' permanent players copied into this event.');
 };
 $('toggleStrokeList').onclick=()=>{
  const open=$('strokeListContents').hidden;
  show('strokeListContents',open);
  $('toggleStrokeList').setAttribute('aria-expanded',String(open));
  $('toggleStrokeList').textContent=open?'Close list':'Open list';
 };
 for(const [id,type] of [['chooseStrokePlay','golf'],['chooseMatchPlay','matchplay']]){
  $(id).onclick=()=>{
   const group=current();
   $('setupEventType').value=type;
   renderSetupIntake(group);
   if(group.setup_status!=='active'){
    saveSetupIntake();
    saveSetupDraft();
   }
  };
 }
 const setupEdited=e=>{if(restoringSetup||e?.target?.closest?.('#eventStrokePlayers, #strokeIntakeChoice, #genericHandicapChoice')||['courseSearchBy','courseSearchValue'].includes(e?.target?.id))return;setupDirty=true;saveSetupDraft();if(e?.target?.closest?.('#setupPlayers')||e?.target?.id==='setupEventType')return;setupReviewDirty=true;const active=current().setup_status==='active';setupSubmitState(false,active,true);};
 $('submitSetup').addEventListener('input',setupEdited);$('submitSetup').addEventListener('change',setupEdited);
 $('additionalCourseChoice').onchange=()=>{
  $('addRequestedCourse').disabled=!$('additionalCourseChoice').value;
 };
 $('addRequestedCourse').onclick=()=>setCourseRequested($('additionalCourseChoice').value,true);
 $('approvedCapacityFields').addEventListener('input',event=>{
  setupEdited(event);
  show('reviewCapacityRequest',true);
 });
 $('golferCount').addEventListener('invalid',()=>{
  if($('playerLimitRequest').hidden)return;
  $('organiserAccountDetails').open=true;
  $('playerLimitRequest').open=true;
 });
 $('setupPlayers').addEventListener('click',e=>{if(e.target.closest('button')){setupDirty=true;saveSetupDraft();}});
 $('saveSetupPlayers').onclick=()=>{
  if(!plannerNavigationReady())return;
  show('permanentPlayerListNameFields',true);
  $('permanentPlayerListName').focus();
 };
 $('permanentPlayerListName').onkeydown=event=>{
  if(event.key!=='Enter'||event.isComposing)return;
  event.preventDefault();
  $('saveNamedPlayersAndContinue').click();
 };
 $('saveNamedPlayersAndContinue').onclick=()=>action(async()=>{
  if(!plannerNavigationReady())return;
  const name=$('permanentPlayerListName').value.trim();
  if(!name){playerSaveStatus('Enter a Player’s Group Name.',true);$('permanentPlayerListName').focus();return;}
  const g=current(),editor=eventPlayers,panel=$('eventStrokePlayers');
  if(g.setup_status!=='active'||!editor)return;
  rosterSaveInProgress=true;panel.inert=true;
  try{
   const list=editor.read();
   if(!list.length)throw Error('Enter at least one player.');
   const intake=strokeIntake(editor);
   const online=await api.players(g.id);
   playerSavePlan(list,online,g.golfer_count);
   await api.importPlayers(g.id,list);
   const saved=await api.players(g.id);
   verifyPlayerSave(list,saved);
   if(eventPlayers!==editor)return;
   permanentPlayers=saved.filter(p=>p.active);
   show('loadPermanentPlayers',true);
   const profileIds=eventPlayerRows(list,permanentPlayers).map(player=>player.id);
   const namedList=saveNamedPlayerGroup(localStorage,g.id,name,profileIds);
   writeStrokeIntake(g.id,intake,permanentPlayers,{id:namedList.id,name:namedList.name});
   location.assign($('setupOpenStroke').href);
  }catch(error){playerSaveStatus(error.message,true);}
  finally{rosterSaveInProgress=false;panel.inert=false;}
 });
 bindForm('submitSetup',async(event)=>{
 const courseRequest=event?.submitter?.id==='submitAdditionalCourses';
 setupDirty=true;saveSetupDraft();$('setupFeedback').textContent='Submitting setup…';const g=current(),form=$('submitSetup');saveSetupIntake();form.inert=true;try{await api.submitSetup(g.id,g.setup_revision,Number($('golferCount').value),checked('courseOptions'),$('additionalCourses').value,g.setup_status==='active'?(g.requested_players||[]):$('setupEventType').value==='golf'?setupPlayers.read(Number($('golferCount').value)):[],$('setupGroupName').value.trim());setupDrafts.clear(setupUserId,g.id);setupDirty=false;setupScope=null;setupReviewDirty=false;await refresh(g.id);if(courseRequest){$('organiserAccountDetails').open=true;$('additionalCourseRequest').open=true;$('additionalCourseRequest').scrollIntoView({block:'nearest'});message('Course request submitted for approval.');}else{$('setupSubmitButton').scrollIntoView({block:'center'});message('');}}finally{form.inert=false;}});
 $('addPastedCourses').onclick=()=>{try{const result=importCourseList($('coursePaste').value,courses,$('additionalCourses').value),ids=new Set([...checked('courseOptions'),...result.matchedIds]);$('courseOptions').querySelectorAll('input[type=checkbox]').forEach(box=>box.checked=ids.has(box.value));$('additionalCourses').value=result.additional;$('coursePaste').value='';updateCount();setupDirty=true;saveSetupDraft();if(current().setup_status==='active'){setupReviewDirty=true;setupSubmitState(false,true,true);}else setupSubmitState(false);$('coursePasteFeedback').textContent=result.matchedIds.length+' course(s) matched in the list; '+result.added+' new course request(s) added below. Check the choices before submitting.';}catch(error){$('coursePasteFeedback').textContent=error.message;}};
 $('downloadSetupDraft').onclick=()=>{if(!setupScope||!setupPlayers)return;const data={...setupSnapshot(),baseRevision:setupScope.revision,savedAt:new Date().toISOString()},blob=new Blob([JSON.stringify(data,null,2)],{type:'application/json'}),url=URL.createObjectURL(blob),link=document.createElement('a');link.href=url;link.download='golf-event-setup-draft.json';link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};
 document.addEventListener('visibilitychange',()=>{if(document.hidden)saveSetupDraft();});window.addEventListener('pagehide',()=>saveSetupDraft());
 bindForm('activateGroup',async()=>{const g=current();await api.activateGroup(g.id,g.setup_revision,courseRequests.filter(r=>r.confirmed).map(r=>r.course_id),false);await refresh(g.id);message(approvalMessage(courseRequests,courses)+' Use Email final approval beside the organiser to notify them.');$('approvals').scrollIntoView({block:'start'});});
 bindForm('createEvent',async()=>{await api.createEvent(selected,$('eventName').value,$('eventDate').value,Number($('fieldSize').value));$('eventName').value='';await refresh(selected);});
 bindForm('saveEvent',async()=>{if(!editing)throw new Error('Choose an event first.');await api.saveEvent({...editing,name:$('editName').value,event_date:$('editDate').value,field_size:Number($('editSize').value),planning_data:{...editing.planning_data,notes:$('editNotes').value}});await refresh(selected);message('Event draft saved.');});
 $('addGolfCourses').onclick=()=>{$('coursePicker').hidden=false;$('coursePicker').open=true;$('coursePicker').scrollIntoView({block:'center',behavior:'smooth'});};
 $('customersButton').onclick=()=>{const open=$('customerList').hidden;show('customerList',open);$('customersButton').setAttribute('aria-expanded',String(open));};
 $('cancelEdit').onclick=()=>{show('eventEditor',false);editing=null;};$('refresh').onclick=()=>action(()=>refresh());$('signOut').onclick=()=>action(async()=>{saveSetupDraft();await ownerNotifications?.signOut();await ownerNotifications?.stop();ownerNotifications=null;++loadSerial;resetPrivate();$('invitationText').textContent='';$('openInvitationEmail').removeAttribute('href');show('invitationReady',false);$('inviteCustomer').reset();const {error}=await client.auth.signOut();if(error)throw error;await refresh();});
 $('archiveCustomer').onclick=()=>action(async()=>{const g=current();if(!confirm(g.archived_at?'Restore customer access?':'Archive '+g.name+'? Organiser and live scoring access will stop. All records are retained.'))return;await api.manageRecord('group',g,g.archived_at?'restore':'archive');await refresh(g.id);});
 $('deleteCustomer').onclick=()=>action(async()=>{const g=current(),name=prompt('Remove operational data for '+g.name+'? This removes operational group access, players, events and scores. The customer contact record and compact past-use history are retained. Type the customer name to confirm:');if(name===null)return;await api.manageRecord('group',g,'delete',name);await refresh();});
 $('groupSelect').onchange=()=>action(async()=>{selected=$('groupSelect').value;const url=new URL(location.href);url.searchParams.set('group',selected);url.searchParams.delete('reviewGroup');url.searchParams.delete('manageEvent');url.hash='';history.replaceState(null,'',url);await loadGroup();});$('toggleGroup').onclick=()=>action(async()=>{const g=current();await api.setGroupEnabled(g.id,!g.enabled);await refresh(g.id);});
 client.auth.onAuthStateChange(e=>{if(e==='SIGNED_OUT'){sessionStorage.removeItem('gesSelectedGroup');$('invitationText').textContent='';$('openInvitationEmail').removeAttribute('href');show('invitationReady',false);++loadSerial;resetPrivate();show('account',false);show('login',true);}if(e==='SIGNED_IN')setTimeout(()=>action(()=>refresh()),0);});await refresh();setInterval(async()=>{if(owner||busy||document.hidden||!selected||document.querySelector('#submitSetup:focus-within')||current().setup_status!=='pending_review'&&!current().change_request_pending)return;try{const updated=(await api.groups()).find(g=>g.id===selected);if(updated?.enabled&&updated.setup_status==='active'&&!updated.change_request_pending)await action(()=>refresh(selected));}catch{}},30000);if(location.hash==='#organiserHome'&&!owner&&!$('organiserHome').hidden)$('organiserHome').scrollIntoView({block:'start'});if(location.hash==='#eventScoringFormat'&&!$('setup').hidden)openScoringFormat();if(location.hash==='#review'&&owner)$('review').scrollIntoView({block:'start'});
}
initialise().catch(e=>message(e.message,true));

$('copyCustomerLink').onclick=async()=>{const link=$('customerAppLink'),status=$('copyLinkStatus');try{await navigator.clipboard.writeText(link.href);status.textContent='App link copied. Paste it into your email.';}catch{const range=document.createRange();range.selectNodeContents(link);const selection=window.getSelection();selection.removeAllRanges();selection.addRange(range);status.textContent='The link is selected. Press Ctrl+C to copy, then paste it into your email.';}};

let checkingAvailability=false;
setInterval(async()=>{
 if(checkingAvailability||document.hidden||busy||owner||!selected||!client)return;
 const g=groups.find(g=>g.id===selected);if(g?.setup_status!=='active')return;
 checkingAvailability=true;
 try{const next=await api.courseRequests(g.id);if(selected!==g.id)return;courseRequests=next;renderPlanningAccess(g);$('selectedCourses').replaceChildren();next.forEach(r=>{const row=entry(r.name+(r.confirmed?(r.approved===false?' — Complete · awaiting access approval':' — Confirmed and accessible'):' — Data being prepared · not yet accessible'));row.classList.toggle('pending-course',!r.confirmed);$('selectedCourses').append(row);});}catch{/* Retain the displayed list during a temporary connection loss. */}finally{checkingAvailability=false;}
},30000);

document.addEventListener('click',event=>{const link=event.target.closest?.('a[href]');if(link&&new URL(link.href,location.href).pathname.endsWith('/planner.html')&&!plannerNavigationReady())event.preventDefault();},true);
