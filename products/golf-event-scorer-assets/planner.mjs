import {strokeIntakeKey,strokeIntakeModes,allowsGenericHandicap} from './event-player-list.mjs';
import * as teamImport from './prearranged-teams.mjs';
window.GES_TEAM_IMPORT=teamImport;
import {startUpdateCheck} from './app-update.mjs';
startUpdateCheck();
import * as tabletStorage from './storage-maintenance.mjs';
window.GES_STORAGE=tabletStorage;
import {maintainStorage,retireLocalEvent} from './storage-maintenance.mjs';
maintainStorage();
window.GES_RETIRE_LOCAL_EVENT=retireLocalEvent;
import {linkedDraft,workspaceRows,workspaceTarget,assertPlanIdentity,eventManagementTarget,newestDrafts} from './planner-workspace.mjs';
import {requestedCourseRows} from './course-approval.mjs';
import {createGroupApi,validateAccountConfig} from './group-api.mjs';
const params=new URLSearchParams(location.search),cfg=validateAccountConfig(window.GES_ACCOUNT_CONFIG);
const client=window.supabase.createClient(cfg.url,cfg.key,{global:{fetch:window.GolfCloudRequest?.fetch},auth:{storageKey:'golfEventScorerGroupAuth',persistSession:true,detectSessionInUrl:false,autoRefreshToken:true}}),api=createGroupApi(client,cfg.url);
const banner=document.getElementById('plannerAccount');
try{
 const {data,error}=await client.auth.getUser();if(error||!data.user||data.user.is_anonymous)throw new Error('Sign in through Groups & Organiser Accounts first.');
 const groups=await api.groups(),id=params.get('group')||sessionStorage.getItem('gesSelectedGroup'),group=groups.find(g=>g.id===id);
 if(!group?.enabled||group.setup_status!=='active')throw new Error('The owner must activate this group before event planning.');
 const [players,courses,events,requests]=await Promise.all([api.players(group.id),api.courses(),api.events(group.id),api.courseRequests(group.id)]);
 let localRecord=null;
 if(params.has('workspace')){
  let saved;try{saved=tabletStorage.restoreWorkspace(JSON.parse(localStorage.getItem('golfEventScorer13:'+group.id)||'null'));}catch{throw Error('The saved event could not be read. Keep your backup and reopen My Events.');}
  localRecord=saved?.eventWorkspace?.find(r=>String(r.id)===params.get('workspace'));
  if(!localRecord?.event)throw Error('This saved event is unavailable on this device. Reopen My Events and choose its online copy if available.');
  localRecord={...localRecord,event:{...localRecord.event,workspaceId:String(localRecord.id)}};
 }
 const event=params.get('event')?events.find(e=>e.id===params.get('event')):linkedDraft(localRecord,events);
 if(params.get('event')&&!event)throw new Error('This event is not available for this group.');

 const liveEvent=event?await api.publicationForDraft(group.id,event.id):null;
 const usesRoleCodes=event?.planning_data?.event?.joiningProtocol==='role-codes';
 if(event&&event.status!=='draft'&&!liveEvent)throw new Error('This retained event has no published results.');
 const approved=requestedCourseRows(requests,courses).map(c=>({...c,...(event?.planning_data?.courseSnapshots?.find(saved=>saved.id===c.id)||{}),planningReady:c.planningReady||!!(liveEvent&&event?.planning_data?.courseSnapshots?.some(saved=>saved.id===c.id))}));
 let saveQueue=Promise.resolve(),autoTimer;
 let activeDraftId=event?.id;
 let draftState={};try{draftState=JSON.parse(localStorage.getItem('gesSafeDrafts.v1')||'{}');}catch{throw Error('Saved draft recovery data could not be read. The original is preserved; export a backup before clearing app data.');}
 const persistDrafts=()=>{GolfSafeCloud.pruneRecords(draftState,k=>k===(activeDraftId||event?.id));GolfSafeCloud.storageWrite('gesSafeDrafts.v1',JSON.stringify(draftState));const current=draftState[activeDraftId||event?.id];GolfSafeCloud.reportStatus(current?.conflictId?'Draft saved copies need organiser review':current?.pending?'Draft saved on this device · waiting to upload':current?.savedAt?'Draft saved online ✓':'',null);};
 const draftControl=async(action,args)=>{const {data,error}=await client.rpc('golf_safe_draft_control',{p_action:action,p_args:args});if(error)throw error;return data;};
 async function adoptDraftReview(eventId,incoming){
  const saved=draftState[eventId];if(!saved?.conflictId)return incoming;
  const reviewed=await draftControl('status',{id:saved.conflictId});if(!reviewed?.resolved)return incoming;
  const reconciled=GolfSafeCloud.merge(saved.conflictLocal,incoming,reviewed.data).data;
  saved.base=structuredClone(reviewed.data);saved.pending=structuredClone(reconciled);delete saved.conflictId;delete saved.conflictLocal;persistDrafts();return reconciled;
 }
 if(event&&!draftState[event.id]){const recovered=Object.entries(draftState).find(([,s])=>s.createdEventId===event.id);if(recovered){draftState[event.id]=recovered[1];delete draftState[recovered[0]];persistDrafts();}}
 if(event&&draftState[event.id]?.pending){draftState[event.id].pending=await adoptDraftReview(event.id,draftState[event.id].pending);}
 if(event){
  // Keep the last online baseline before opening a device copy. Local defaults
  // added while loading the planner are not changes made by an online editor.
  const saved=draftState[event.id];
  if(saved?.pending)event.planning_data.event=structuredClone(saved.pending.event);
  else {
   if(!localRecord||!saved?.base){
    const base=structuredClone(event.planning_data);
    if(localRecord&&base.event){
     // A device copy without a save record cannot have deleted fields it never saw.
     for(const field of Object.keys(base.event))if(!Object.hasOwn(localRecord.event,field))delete base.event[field];
    }
    draftState[event.id]={base};
   }
   if(localRecord)event.planning_data={...event.planning_data,event:structuredClone(localRecord.event)};
   persistDrafts();
  }
 }
 const isOwner=await api.isOwner();
 const historicalCopy=!localRecord&&event?.status==='draft'&&!!event.planning_data?.event?.workspaceId&&newestDrafts(events).get(String(event.planning_data.event.workspaceId))?.id!==event.id;
 const context={api,isOwner,group,players,events,historicalCopy,localRecord,workspaceRows,workspaceTarget,eventManagementTarget,selectedWorkspaceId:localRecord?.id||event?.planning_data?.event?.workspaceId||null,courses:approved,requests,event,archived:liveEvent?.status==='archived',newEvent:params.has('new'),save:async plan=>{
  if(context.finished)throw Error('GOLF_FINISHED: This event is retained as final results.');
   if(context.historicalCopy)throw Error('This is an earlier saved copy. Open the current event from My Events to make changes.');
   assertPlanIdentity(plan,context.selectedWorkspaceId);
   if(plan.fieldSize>group.golfer_count)throw new Error('Your approved limit is '+group.golfer_count+' golfers.');
   if(!plan.name?.trim()||!plan.date)throw new Error('Enter the event name and start date before saving.');
   if(!Number.isInteger(plan.days)||plan.days<1||plan.days>7||Array.from({length:plan.days},(_,i)=>plan['course'+(i+1)]).some(id=>!context.courses.some(c=>c.id===id&&c.planningReady)&&!(context.liveEvent&&context.event?.planning_data?.courseSnapshots?.some(c=>c.id===id))))throw new Error('Choose an approved course for every playing day.');
   if(!context.event){const creation=draftState['local:'+group.id+':'+(plan.workspaceId||'new')];const eventId=creation?.createdEventId||await api.createEvent(group.id,plan.name,plan.date,plan.fieldSize);if(creation){creation.createdEventId=eventId;persistDrafts();}context.event={id:eventId,planning_data:{}};activeDraftId=eventId;const fresh=(await api.events(group.id)).find(e=>e.id===eventId);if(!fresh)throw new Error('Draft created online. Retry Save Draft to load and update the same draft.');context.event=fresh;}
   activeDraftId=context.event.id;
   const eventId=context.event.id,temporaryState=draftState['local:'+group.id+':'+(plan.workspaceId||'new')],state=draftState[eventId]||=temporaryState?structuredClone(temporaryState):{base:structuredClone(context.event.planning_data)};
   const beforeReview=structuredClone(plan);
   const submitted=await adoptDraftReview(eventId,tabletStorage.draftPayload(context.event.planning_data,plan,context.courses));
   plan=submitted.event;window.GES_APPLY_SAVED_PLAN?.(beforeReview,plan);persistDrafts();
   for(let attempt=0;attempt<3;attempt++) {
    const current=(await api.events(group.id)).find(e=>e.id===eventId);if(!current)throw Error('Draft no longer available.');
    const merged=GolfSafeCloud.merge(state.base,submitted,current.planning_data);
    if(merged.conflicts.length){const retained=await draftControl('retain',{event_id:eventId,kind:'draft',base:state.base,local:submitted,remote:current.planning_data,revision:current.revision});state.conflictId=retained.id;state.conflictLocal=structuredClone(submitted);persistDrafts();throw Error('Draft changes retained. Press Review Draft Saved Copies to choose between the competing values.');}
    try{
     const final=merged.data.event,revision=await api.saveEvent({...current,name:final.name,event_date:final.date,field_size:final.fieldSize,planning_data:merged.data});
     const fresh=(await api.events(group.id)).find(e=>e.id===eventId);context.event={...current,...fresh,revision};const index=events.findIndex(e=>e.id===eventId);if(index<0)events.push(context.event);else events.splice(index,1,context.event);
     if(!state.pending||GolfSafeCloud.equal(state.pending,submitted)){state.base=structuredClone(fresh.planning_data);delete state.pending;}else if(state.pending){const rebased=GolfSafeCloud.merge(submitted,state.pending,fresh.planning_data);if(!rebased.conflicts.length){state.base=structuredClone(fresh.planning_data);state.pending=rebased.data;}}state.savedAt=Date.now();const temporary='local:'+group.id+':'+(plan.workspaceId||'new');if(draftState[temporary]?.pending&&GolfSafeCloud.equal(draftState[temporary].pending.event,plan))delete draftState[temporary];persistDrafts();
     window.GES_APPLY_SAVED_PLAN?.(plan,final);
     break;
    }catch(error){if(!['40001','PT409'].includes(error.code)||attempt===2)throw error;}
   }
   if(context.eventRoster)sessionStorage.removeItem(strokeIntakeKey(data.user.id,group.id));
   const url=new URL(location.href);url.searchParams.delete('new');url.searchParams.delete('intake');url.searchParams.set('event',context.event.id);history.replaceState(null,'',url);
 }};
 const intakeKey=strokeIntakeKey(data.user.id,group.id);
 if(context.newEvent&&!event&&!localRecord&&!params.has('rosterReady')){
  const intakeRecord=params.has('intake')?sessionStorage.getItem(intakeKey):null;
  if(params.has('intake')&&!intakeRecord)throw Error('The event player list is missing from this tab. Return to Event Planning, reopen the player list and continue from there.');
  const intake=intakeRecord?JSON.parse(intakeRecord):[];
  context.eventRoster=Array.isArray(intake)?intake:intake.roster;
  if(intake.namedList)context.namedPlayerList=intake.namedList;
  if (Object.hasOwn(strokeIntakeModes,intake.mode||'')) {
   context.strokeIntakeMode=intake.mode;
   context.genericHandicap18=allowsGenericHandicap(intake.mode)&&intake.genericHandicap18===true;
   if(typeof intake.sexMissing==="boolean") context.strokeSexMissing=intake.sexMissing;
   if (typeof intake.draw==='string'&&intake.draw) context.customerDraw=intake.draw;
  }
  if(!Array.isArray(context.eventRoster))throw Error('Return to Event Planning and check the player list.');
 }
 context.library=historicalCopy||!event&&!localRecord&&!context.newEvent;
 const localDraftKey=plan=>activeDraftId||context.event?.id||('local:'+group.id+':'+(plan.workspaceId||'new'));
 context.stage=plan=>{if(context.historicalCopy)throw Error('Earlier saved copies are available for inspection. Open the current event to make changes.');assertPlanIdentity(plan,context.selectedWorkspaceId);const key=localDraftKey(plan);tabletStorage.stageDraft(draftState,key,context.event?.planning_data,plan,context.courses);persistDrafts();};
 Object.defineProperty(context,'savePending',{get:()=>Object.values(draftState).some(s=>s.pending||s.conflictId)});
 const savePlan=context.save;
 context.save=plan=>{clearTimeout(autoTimer);const snapshot=structuredClone(plan);context.stage(snapshot);const task=saveQueue.then(()=>savePlan(snapshot));saveQueue=task.catch(()=>{});return task;};
 context.autoSave=plan=>{if(context.library||!plan?.workspaceId||String(plan.workspaceId)!==String(context.selectedWorkspaceId))return;clearTimeout(autoTimer);const snapshot=structuredClone(plan);context.stage(snapshot);autoTimer=setTimeout(()=>context.save(snapshot).catch(e=>{banner.textContent='Online save did not complete: '+e.message;banner.classList.add('error');}),700);};
 context.flush=()=>saveQueue;
 context.openWorkspace=async(record=null,draft=null)=>{
  clearTimeout(autoTimer);
  const reopeningCurrent=record ? String(record.id)===String(context.selectedWorkspaceId) : Boolean(draft&&draft.id===context.event?.id);
  if(!reopeningCurrent&&!context.historicalCopy&&context.savePending&&context.event){
   const pending=draftState[activeDraftId]?.pending?.event;
   if(pending)await context.save(pending);
  }
  await saveQueue;
  location.href=workspaceTarget(group.id,record,draft);
 };
 context.liveEvent=liveEvent;
 if(liveEvent&&!context.archived&&usesRoleCodes){
  context.liveCodes=await window.AwayCloud.organiserRoleCodes(liveEvent.id);
 }
 context.annualRpc=async (name,args)=>{
  const {data:{session}}=await client.auth.getSession();
  if(!session || session.user.is_anonymous)throw Error('Sign in through Groups & Organiser Accounts to open Annual Single Stableford.');
  const {data,error}=await client.rpc(name,{...args,p_group_id:group.id});
  if(error)throw error;
  return data;
 };
 window.GES_PLANNER_CONTEXT=context;
 const refreshCards=document.createElement('button');refreshCards.type='button';refreshCards.textContent='Refresh draft course cards from master';refreshCards.disabled=context.historicalCopy||!!context.event?.planning_data?.event?.locked||!!context.liveEvent;
 refreshCards.onclick=async()=>{if(!confirm('Replace this draft’s saved course cards with current master cards? Check tee ratings and handicaps afterwards.'))return;try{const [catalogue,requests]=await Promise.all([api.courses(),api.courseRequests(group.id)]);const latest=requestedCourseRows(requests,catalogue);context.requests=requests;context.courses.splice(0,context.courses.length,...latest);if(context.event){context.event.planning_data.courseSnapshots=latest.filter(c=>c.planningReady).map(c=>structuredClone(c));await context.save(structuredClone(context.event.planning_data.event));}location.reload();}catch(e){banner.textContent=e.message;}};

 const reviewDrafts=document.createElement('button');reviewDrafts.type='button';reviewDrafts.textContent='Review Draft Saved Copies';
 reviewDrafts.onclick=async()=>{
  try{
   if(!context.event)return alert('Save your draft first.');
   const rows=await draftControl('list',{event_id:context.event.id});if(!rows.length)return alert('There are no draft conflicts to review.');
   const row=rows[0],comparison=GolfSafeCloud.merge(row.base_data,row.local_data,row.remote_data),panel=document.getElementById('modalContent');
   panel.replaceChildren();const heading=document.createElement('h2');heading.textContent='Review Draft Saved Copies';panel.append(heading);
   const note=document.createElement('p');note.textContent='Choose the correct value for each difference. Independent changes are combined and both original copies are retained.';panel.append(note);
   const choices=[];
   const fieldName=key=>{const text=String(key);if(/^(?:[1-9]|1[0-8])$/.test(text))return 'Hole '+text;const words=text.replace(/([a-z0-9])([A-Z])/g,'$1 $2').replace(/[_-]+/g,' ').trim();return words?words[0].toUpperCase()+words.slice(1):'Field';};
   const describe=value=>{if(value===undefined)return 'This value was removed';if(value===null)return 'No value recorded';if(typeof value==='boolean')return value?'Yes':'No';if(typeof value==='string')return value||'Blank';if(typeof value==='number')return String(value);if(Array.isArray(value))return value.length?value.map((item,i)=>`Hole ${i+1}: ${describe(item)}`).join(' · '):'No entries';if(typeof value==='object'){const entries=Object.entries(value);return entries.length?entries.slice(0,12).map(([key,item])=>`${fieldName(key)}: ${describe(item)}`).join(' · '):'No details';}return String(value);};
   for(const field of comparison.conflicts){const name=field.path.map((key,i)=>i===0&&/^(?:[1-9]|1[0-8])$/.test(String(key))?'Hole '+key:fieldName(key)).join(' · ');const row=document.createElement('section');row.className='savedCopyDifference';const title=document.createElement('h3');title.textContent=name;const values=document.createElement('p');values.textContent='Incoming device value: '+describe(field.local)+' | Value already saved online: '+describe(field.remote);const label=document.createElement('label');label.textContent='For '+name+', which value should be kept?';const select=document.createElement('select');select.setAttribute('aria-label','For '+name+', choose which saved value to keep');for(const [v,t] of [['','Choose a value'],['local','Incoming device value'],['remote','Value already saved online']]){const option=document.createElement('option');option.value=v;option.textContent=t;select.append(option);}label.append(select);row.append(title,values,label);panel.append(row);choices.push({field,select});}
   const status=document.createElement('p'),save=document.createElement('button'),close=document.createElement('button');save.className='primary';save.textContent='Save Reviewed Draft';close.textContent='Close';panel.append(status,save,close);document.getElementById('modalShade').classList.add('open');close.onclick=()=>document.getElementById('modalShade').classList.remove('open');
   save.onclick=async()=>{if(choices.some(c=>!c.select.value)){status.textContent='Choose every difference first.';return;}save.disabled=true;try{await draftControl('resolve',{id:row.id,choices:choices.map(c=>({path:c.field.path,choice:c.select.value}))});delete draftState[context.event.id];persistDrafts();location.reload();}catch(error){status.textContent=error.message;save.disabled=false;}};
  }catch(error){alert(error.message||'Draft review did not open.');}
 };
 banner.replaceChildren();const title=document.createElement('strong');title.textContent=group.name+' · Active';banner.append(title,document.createTextNode(' — Event Planning'));const helpButton=document.createElement('button');helpButton.type='button';helpButton.textContent=isOwner?'Event help':'Request Help';helpButton.onclick=()=>window.GES_OPEN_HELP?.();banner.append(helpButton,refreshCards,reviewDrafts);
 document.querySelectorAll('.planner-back').forEach(link=>link.href='groups.html?group='+encodeURIComponent(group.id)+'#organiserHome');
 window.GES_RETAIN_FINISHED_EVENT=receipt=>{
  if(receipt?.schema!==2)return;
  const draftId=String(receipt.draftId||'');
  for(const [key,record] of Object.entries(draftState))if(key===draftId||String(record.createdEventId||'')===draftId)delete draftState[key];
  if(String(context.event?.id||'')===draftId){clearTimeout(autoTimer);context.finished=true;context.stage=()=>{};context.save=async()=>{throw Error('GOLF_FINISHED: This event is retained as final results.');};context.autoSave=()=>{};}
  persistDrafts();
 };
 await import('./app.js');
 let checkingCourses=false;
 const refreshAvailability=async()=>{if(checkingCourses||document.hidden)return;checkingCourses=true;try{const [catalogue,requests]=await Promise.all([api.courses(),api.courseRequests(group.id)]);const next=requestedCourseRows(requests,catalogue).map(c=>({...c,...(context.event?.planning_data?.courseSnapshots?.find(saved=>saved.id===c.id)||{}),planningReady:c.planningReady||!!(liveEvent&&context.event?.planning_data?.courseSnapshots?.some(saved=>saved.id===c.id))}));context.requests=requests;context.courses.splice(0,context.courses.length,...next);context.onCoursesChanged?.();}catch{/* Retain loaded cards during a temporary connection loss. Server checks still protect publication. */}finally{checkingCourses=false;}};
 const availabilityButton=document.createElement('button');availabilityButton.type='button';availabilityButton.textContent='Refresh course availability';availabilityButton.onclick=refreshAvailability;banner.append(availabilityButton);
 setInterval(refreshAvailability,30000);document.addEventListener('visibilitychange',()=>{if(!document.hidden)void refreshAvailability();});
}catch(error){banner.textContent=error.message||'Unable to load your group. Refresh and try again.';banner.classList.add('error');document.getElementById('app').hidden=true;}
