// Product-only local retention. Cloud results, customer contacts and use history
// are never changed here. Every removal is either a verified duplicate or follows
// a successful, explicitly requested server archive/delete.
const PREFIX='golfEventScorer13', JOURNAL='golfEventScorerWorkspaceJournalV1';
const copy=x=>structuredClone(x);
const object=x=>!!x&&typeof x==='object'&&!Array.isArray(x);
const equal=(a,b)=>JSON.stringify(stable(a))===JSON.stringify(stable(b));
function stable(x){return Array.isArray(x)?x.map(stable):object(x)?Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])])):x;}
function read(storage,key){try{const x=JSON.parse(storage.getItem(key)||'null');return object(x)?x:null;}catch{return null;}}
function keys(storage){return Array.from({length:storage.length},(_,i)=>storage.key(i)).filter(Boolean);}
function write(storage,key,value){storage.setItem(key,JSON.stringify(workspaceKey(key)?compactWorkspace(value):value));}
const workspaceKey=k=>k===PREFIX||k.startsWith(PREFIX+':');
const eventId=e=>String(e?.workspaceId||e?.id||'');
const viewFields=new Set(['playerVerificationStage','playerRoundMode','playerPreviewAck','playerPreviewDay','playerPreviewId','leaderboardTab','leaderboardScrollLeft','playerRulesOpen','returnToMarkedVerification','playerHolePos']);
function covered(event,other){
 if(!eventId(event)||eventId(event)!==eventId(other))return false;
 return Object.entries(event).every(([k,v])=>viewFields.has(k)||equal(v,other[k]));
}
function events(value){return [...(value?.eventWorkspace||[]).map(r=>r.event),value?.event].filter(object);}
function guarded(storage){const state=read(storage,'golfSafeSaves.v1');if(storage.getItem('golfSafeSaves.v1')&&!state)return null;return state||{};}
function protectedRecord(s){return !!(s?.pending||s?.conflict||s?.conflictId||s?.blocked||s?.virgin||s?.reviewedFrom);}
export function maintainStorage(storage=localStorage,now=Date.now()){
 try{return compactStorage(storage,now);}catch(error){return {error:String(error?.message||error)};}
}
function compactStorage(storage,now){
 const before=keys(storage).reduce((n,k)=>n+2*(k.length+(storage.getItem(k)||'').length),0);
 // Journals equal to an atomically written primary store contain no unique data.
 for(const key of keys(storage).filter(k=>k===JOURNAL||k.startsWith(JOURNAL+':'))){
  const journal=read(storage,key),primary=read(storage,key.replace(JOURNAL,PREFIX));
  if(journal?.data&&primary&&Object.entries(journal.data).every(([k,v])=>equal(v,primary[k]??(k==='cloudPlayers'?[]:null))))storage.removeItem(key);
 }
 const workspaces=keys(storage).filter(workspaceKey).map(key=>({key,value:read(storage,key)})).filter(x=>x.value);
 // Retire the legacy unscoped event only when a scoped workspace holds every
 // non-display field. Never infer duplication from a name, date or status.
 const legacy=workspaces.find(x=>x.key===PREFIX);
 if(legacy&&!legacy.value.event&&!legacy.value.activeEventStoredInWorkspace){
  const candidates=workspaces.filter(x=>x.key!==PREFIX).flatMap(x=>events(x.value));
  const next=copy(legacy.value),duplicate=e=>candidates.some(c=>covered(e,c));
  next.eventWorkspace=(next.eventWorkspace||[]).filter(r=>!duplicate(r.event));
  if(next.event&&duplicate(next.event)){next.event=null;next.activeEventId=null;delete next.cloud;next.cloudPlayers=[];}
  if(!(next.eventWorkspace||[]).some(r=>String(r.id)===String(next.activeEventId))&&!next.event)next.activeEventId=null;
  if(!equal(next,legacy.value))write(storage,PREFIX,next);
 }
 const snapshotKey='golfEventScorerBeforeLeavingPlayerEvent',snapshot=read(storage,snapshotKey);
 if(snapshot?.event){
  const candidates=keys(storage).filter(workspaceKey).flatMap(k=>events(read(storage,k)));
  if(candidates.some(e=>covered(snapshot.event,e))){
   const compact={savedAt:snapshot.savedAt,eventReference:eventId(snapshot.event),cloud:snapshot.cloud};
   for(const field of ['players','courses']){const pool=keys(storage).filter(workspaceKey).flatMap(k=>read(storage,k)?.[field]||[]);if(snapshot[field]?.some(row=>!pool.some(other=>equal(row,other))))compact[field]=snapshot[field];}
   write(storage,snapshotKey,compact);
  }
 }
 const drafts=read(storage,'gesSafeDrafts.v1');
 if(drafts){let changed=false;for(const [id,s] of Object.entries(drafts))if(!protectedRecord(s)&&Number.isFinite(s.savedAt)&&now-s.savedAt>7*86400000){delete drafts[id];changed=true;}if(changed)write(storage,'gesSafeDrafts.v1',drafts);}
 const after=keys(storage).reduce((n,k)=>n+2*(k.length+(storage.getItem(k)||'').length),0);
 return {before,after,freed:before-after};
}
// Called only with fresh authenticated rows from this group's API. A failed
// fetch, a missing row, or a different plan never authorises local deletion.
export function releaseVerifiedDrafts(rows,storage=localStorage){
 const drafts=read(storage,'gesSafeDrafts.v1');if(!drafts)return;
 let changed=false;for(const row of rows){const s=drafts[row.id];if(s&&!protectedRecord(s)&&equal(s.base,row.planning_data)){delete drafts[row.id];changed=true;}}
 if(changed)write(storage,'gesSafeDrafts.v1',drafts);
}
export function retireLocalEvent({draftId,workspaceId,liveId,deleted=false,finishedReceipt=null},storage=localStorage){
 const safe=guarded(storage);if(!safe)return {protected:true};
 const finished=finishedReceipt?.schema===2 && String(finishedReceipt.eventId)===String(liveId);
 const ids=new Set([draftId,workspaceId,liveId].filter(Boolean).map(String));
 const liveIds=new Set(liveId?[String(liveId)]:[]);
 for(const key of keys(storage).filter(workspaceKey)){const v=read(storage,key);for(const r of [...(v?.eventWorkspace||[]),{event:v?.event,cloud:v?.cloud}]){const id=r.cloud?.eventId||r.event?.cloudEventId||r.event?.pastCloudEventId;if(ids.has(eventId(r.event))||id&&ids.has(String(id))){if(eventId(r.event))ids.add(eventId(r.event));if(id){ids.add(String(id));liveIds.add(String(id));}}}}
 if(!ids.size)return {protected:true};
 const drafts=read(storage,'gesSafeDrafts.v1');
 if(storage.getItem('gesSafeDrafts.v1')&&!drafts)return {protected:true};
 if(!deleted&&!finished&&(protectedRecord(drafts?.[draftId])||Object.entries(safe).some(([k,s])=>ids.has(k.split(':')[0])&&protectedRecord(s))))return {protected:true};
 const matches=(e,cloud)=>ids.has(eventId(e))||!!cloud?.eventId&&ids.has(String(cloud.eventId));
 // Older score copies without an online sign-off receipt cannot be treated as
 // verified uploads merely because the server event has been archived.
 if(!deleted&&!finished&&keys(storage).filter(workspaceKey).some(key=>{const v=read(storage,key);return [...(v?.eventWorkspace||[]),{event:v?.event,cloud:v?.cloud}].some(r=>matches(r.event,r.cloud)&&Object.keys(r.event?.scoring||{}).length&&!r.event?.finalResults?.cloudAcceptedAt);}))return {protected:true};
 for(const key of keys(storage)){
  if(!workspaceKey(key)&&key!==JOURNAL&&!key.startsWith(JOURNAL+':')&&key!=='golfEventScorerBeforeLeavingPlayerEvent')continue;
  const saved=read(storage,key);if(!saved)continue;const value=saved.data||saved;
  const old=value.eventWorkspace||[];value.eventWorkspace=old.filter(r=>!matches(r.event,r.cloud));if(old.some(r=>String(r.id)===String(value.activeEventId)&&matches(r.event,r.cloud)))value.activeEventId=null;
  if(matches(value.event,value.cloud)||ids.has(String(value.eventReference||''))){value.event=null;value.activeEventId=null;delete value.cloud;value.cloudPlayers=[];}
  if(old.length!==value.eventWorkspace.length||!equal(saved,read(storage,key))){
   if(key.includes('BeforeLeavingPlayerEvent')){if(value.players?.length||value.courses?.length)write(storage,key,{players:value.players||[],courses:value.courses||[]});else storage.removeItem(key);}else {write(storage,key,saved);if(workspaceKey(key))storage.setItem(key.replace(PREFIX,'golfEventScorerActiveWriterV1'),'retired-'+Date.now());}
  }
 }
 if(drafts&&draftId&&Object.hasOwn(drafts,draftId)){delete drafts[draftId];write(storage,'gesSafeDrafts.v1',drafts);}
 // Safe Cloud maintains an in-memory copy: use its API on app pages to avoid
 // a subsequent poll resurrecting removed records; group pages have no adapter.
 for(const id of liveIds){if(globalThis.window?.GolfSafeCloud)window.GolfSafeCloud.discardEventCopies(id);else {for(const k of Object.keys(safe))if(k.startsWith(id+':'))delete safe[k];write(storage,'golfSafeSaves.v1',safe);}}
 maintainStorage(storage);return {protected:false};
}

// Store a single full copy of the selected event. The active pointer and its
// workspace record reconstruct the same in-memory store on reopen.
export function compactWorkspace(value){
 const result=restoreWorkspace(copy(value)),record=result?.eventWorkspace?.find(r=>String(r.id)===String(result.activeEventId));
 delete result.activeEventStoredInWorkspace;
 if(result?.event&&record?.event&&equal(result.event,record.event)){result.event=null;result.activeEventStoredInWorkspace=true;}
 return result;
}
export function restoreWorkspace(value){
 if(!value||value.event||!value.activeEventId)return value;
 const record=value.eventWorkspace?.find(r=>String(r.id)===String(value.activeEventId));
 if(record?.event){value.event=copy(record.event);delete value.activeEventStoredInWorkspace;}
 return value;
}
export function draftPayload(base,plan,courses){
 const selected=new Set(Array.from({length:plan.days||1},(_,i)=>plan['course'+(i+1)]));
 return JSON.parse(JSON.stringify({...copy(base||{}),event:copy(plan),courseSnapshots:courses.filter(c=>c.planningReady&&selected.has(c.id)).map(c=>({id:c.id,name:c.name,details:copy(c.details),updated_at:c.updated_at,revision:c.revision}))}));
}
export function stageDraft(records,id,base,plan,courses){
 if(!id)throw Error('This draft has no saved identity. Keep the planner open.');
 const state=records[id]||={base:copy(base||{})};
 state.pending=draftPayload(base,plan,courses);
 return state;
}
export function draftStorageRecords(storage=localStorage){
 const drafts=read(storage,'gesSafeDrafts.v1');if(!drafts)return [];
 return Object.entries(drafts).map(([id,s])=>({id,name:s.pending?.event?.name||s.base?.event?.name||'Untitled event draft',bytes:2*(id.length+JSON.stringify(s).length),status:s.conflictId?'Needs organiser review':s.pending?'Waiting to upload':s.savedAt?'Saved online':'Draft recovery baseline'}));
}
export function storageAreaLabel(key,value){
 if(key===PREFIX)return 'Player device workspace';
 let saved;try{saved=JSON.parse(value);}catch{return 'Saved group workspace — unreadable; protected';}
 const names=[...new Set(events(saved).map(e=>e.name).filter(Boolean))];
 return names.length?'Group workspace — '+names.slice(0,2).join(' · ')+(names.length>2?' · '+(names.length-2)+' more events':''):'Group workspace — '+(saved?.players?.length||0)+' players · '+(saved?.courses?.length||0)+' courses';
}

// Only a successful named server deletion, or a definitive missing-event
// response for a locally known TEST, may call this full local purge.
export const isPurgeTestName=name=>/^TEST(?:[^\p{L}\p{N}_]|$)/iu.test(String(name||'').trimStart());
export function purgeDeletedTestEvent(target,storage=localStorage){
 if(!isPurgeTestName(target.name))return {protected:true};
 const ids=new Set([target.draftId,target.workspaceId,target.liveId,...(target.liveIds||[])].filter(Boolean).map(String));
 for(const key of keys(storage).filter(workspaceKey)){
  const saved=read(storage,key);for(const row of [...(saved?.eventWorkspace||[]),{event:saved?.event,cloud:saved?.cloud}]){
   const e=row.event,live=row.cloud?.eventId||e?.cloudEventId||e?.pastCloudEventId;
   if(ids.has(eventId(e))||live&&ids.has(String(live))){if(eventId(e))ids.add(eventId(e));if(live)ids.add(String(live));}
  }
 }
 if(!ids.size)return {protected:true};
 for(const id of ids)retireLocalEvent({draftId:id,workspaceId:id,liveId:id,deleted:true},storage);
 // Remove exact event identities from connection maps, history, journals and
 // safety snapshots. Never remove a whole group workspace or a shared roster.
 function prune(value,root=false){
  if(Array.isArray(value))return value.map(x=>prune(x)).filter(x=>x!==undefined);
  if(!object(value))return value;
  if(!root&&['id','eventId','event_id','draftId','draft_id','eventReference'].some(k=>ids.has(String(value[k]||''))))return undefined;
  const out={};for(const [k,v]of Object.entries(value)){
   if(ids.has(k)||[...ids].some(id=>k.startsWith(id+':')))continue;
   const next=prune(v);if(next!==undefined)out[k]=next;
  }return out;
 }
 for(const key of keys(storage)){
  if(!/^(golfEventScorer|golfSafeSaves|gesSafeDrafts|gesLiveConnections)/.test(key)||/Auth|ActiveWriter/i.test(key))continue;
  let saved;try{saved=JSON.parse(storage.getItem(key));}catch{continue;}
  if(!saved||typeof saved!=='object')continue;
  // Standalone remembered connections and backup snapshots contain no shared
  // roster unless players/courses are explicitly present.
  if(!Array.isArray(saved)&&!saved.players&&!saved.courses&&['eventId','event_id','eventReference'].some(k=>ids.has(String(saved[k]||'')))){storage.removeItem(key);continue;}
  const next=prune(saved,true);if(!equal(next,saved))storage.setItem(key,JSON.stringify(next));
 }
 return {protected:false,ids:[...ids]};
}
export function purgeMissingTestCopies(liveId,storage=localStorage){
 for(const key of keys(storage).filter(workspaceKey)){
  const saved=read(storage,key);for(const row of [...(saved?.eventWorkspace||[]),{event:saved?.event,cloud:saved?.cloud}]){
   if([row.cloud?.eventId,row.event?.cloudEventId,row.event?.pastCloudEventId,row.event?.awardedResults?.eventId].some(id=>String(id||'')===String(liveId))&&isPurgeTestName(row.event?.name))return purgeDeletedTestEvent({name:row.event.name,workspaceId:eventId(row.event),liveId},storage);
  }
 }
 const safe=read(storage,'golfSafeSaves.v1')||{};
 for(const [key,saved] of Object.entries(safe))if(key.startsWith(liveId+':')){
  const name=saved.pending?.event?.name||saved.base?.event?.name||saved.remote?.event?.name;
  if(isPurgeTestName(name))return purgeDeletedTestEvent({name,liveId},storage);
 }
 return {protected:true};
}
