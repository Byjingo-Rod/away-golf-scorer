(() => {
  "use strict";
  const copy = value => value === undefined ? undefined : JSON.parse(JSON.stringify(value));
  const object = value => value !== null && typeof value === "object" && !Array.isArray(value);
  const equal = (a,b) => {
    if(a===b)return true;
    if(Array.isArray(a)&&Array.isArray(b)){
      if(a.length!==b.length)return false;
      if(a.length&&[a,b].every(v=>v.every(x=>object(x)&&x.id!==undefined)&&new Set(v.map(x=>String(x.id))).size===v.length))return a.every(x=>b.some(y=>String(x.id)===String(y.id)&&equal(x,y)));
      return a.every((v,i)=>equal(v,b[i]));
    }
    if(object(a)&&object(b)){const keys=Object.keys(a);return keys.length===Object.keys(b).length&&keys.every(k=>Object.hasOwn(b,k)&&equal(a[k],b[k]));}
    return false;
  };
  function merge(base,local,remote,path=[]) {
    if(equal(local,remote))return {data:copy(local),conflicts:[]};
    if(equal(local,base))return {data:copy(remote),conflicts:[]};
    if(equal(remote,base))return {data:copy(local),conflicts:[]};
    const last=path.at(-1);
    if(["furthestPos"].includes(last) && [base,local,remote].every(v=>v===undefined||typeof v==="number"))return {data:Math.max(local||0,remote||0),conflicts:[]};
    if(["finalUpdateAt","finalUpdateCloudSentAt","finalisedAt"].includes(last) && typeof local==="string"&&typeof remote==="string")return {data:local>remote?local:remote,conflicts:[]};
    if(Array.isArray(local)&&Array.isArray(remote)&&Array.isArray(base)) {
      if(["emergencyRecoveryLog"].includes(last)&&equal(local.slice(0,base.length),base)&&equal(remote.slice(0,base.length),base)) {
        const extra=local.slice(base.length).filter(v=>!remote.slice(base.length).some(w=>equal(v,w)));
        return {data:copy([...remote,...extra]),conflicts:[]};
      }
      if(["players","courses"].includes(last)&&[base,local,remote].every(a=>a.every(v=>object(v)&&v.id!==undefined)&&new Set(a.map(v=>String(v.id))).size===a.length)) {
        const toMap=a=>Object.fromEntries(a.map(v=>[String(v.id),v]));
        const result=merge(toMap(base),toMap(local),toMap(remote),path);
        return {data:Object.values(result.data),conflicts:result.conflicts};
      }
      if(last==="groups"&&local.length===base.length&&remote.length===base.length) {
        const data=[],conflicts=[];
        for(let i=0;i<base.length;i++){const result=merge(base[i],local[i],remote[i],[...path,String(i)]);data.push(result.data);conflicts.push(...result.conflicts);}
        return {data,conflicts};
      }
    }
    if(object(local)&&object(remote)&&(object(base)||base==null)) {
      const data={},conflicts=[];
      for(const key of new Set([...Object.keys(base||{}),...Object.keys(local),...Object.keys(remote)])) {
        if(["__proto__","constructor","prototype"].includes(key))throw Error("Invalid saved field");
        const result=merge(base?.[key],local[key],remote[key],[...path,key]);
        if(result.data!==undefined)data[key]=result.data;
        conflicts.push(...result.conflicts);
      }
      return {data,conflicts};
    }
    return {data:copy(local),conflicts:[{path,base:copy(base),local:copy(local),remote:copy(remote)}]};
  }
  const key="golfSafeSaves.v1", retentionMs=30*24*60*60*1000;
  const finishedIds=new Set();
  let activeEvent="",cloudStatus="",state={},unreadable=false,scorecardExitHandler=null;
  const storageFailures=new Map();
  const storageFailureDetails=[];
  let measuredAt=0,measuredBytes=0;
  function showHealth(){
    if(typeof document==="undefined")return;
    let node=document.getElementById("golfSaveHealth");
    if(!node){node=document.createElement("div");node.id="golfSaveHealth";node.setAttribute("role","status");node.setAttribute("aria-live","polite");node.style.cssText="box-sizing:border-box;padding:7px 12px;background:#edf4fa;color:#17324d;font:500 13px/1.35 system-ui,-apple-system,'Segoe UI',sans-serif;overflow-wrap:anywhere;display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;border-bottom:1px solid #d6e3ef";const header=document.querySelector("header");if(header)header.after(node);else document.body?.prepend(node);}
    const counts=saveHealth(activeEvent),messages=[];
    if(storageFailures.size)messages.push(...new Set(storageFailures.values()));
    if(Date.now()-measuredAt>5000){measuredAt=Date.now();measuredBytes=0;try{for(let i=0;i<localStorage.length;i++){const k=localStorage.key(i);measuredBytes+=2*(k.length+(localStorage.getItem(k)||"").length);}}catch{}}
    if(measuredBytes>=4*1024*1024)messages.push("App’s local storage is getting full — Review unwanted data.");
    if(counts.conflicts)messages.push(`${counts.conflicts} saved ${counts.conflicts===1?"copy needs":"copies need"} organiser review.`);
    if(counts.blocked)messages.push("Accepted-card changes retained on this device for organiser review.");
    if(counts.pending){
      const parts=[];
      if(counts.pendingCards)parts.push(`${counts.pendingCards} scorecard${counts.pendingCards===1?"":"s"}`);
      if(counts.pendingPlans)parts.push(`${counts.pendingPlans} event plan${counts.pendingPlans===1?"":"s"}`);
      messages.push(`${parts.join(" and ")} ${counts.pending===1?"is":"are"} waiting to upload.`);
    }
    if(cloudStatus)messages.push(cloudStatus);
    let messageNode=node.querySelector(".golfSaveHealthMessage"),exitCell=node.querySelector(".golfSaveHealthExit");
    if(!messageNode){node.textContent="";messageNode=document.createElement("span");messageNode.className="golfSaveHealthMessage";messageNode.style.cssText="min-width:0;flex:1 1 150px";exitCell=document.createElement("span");exitCell.className="golfSaveHealthExit";exitCell.style.cssText="display:inline-flex;align-items:center;justify-content:flex-end;gap:8px;white-space:nowrap";const button=document.createElement("button"),note=document.createElement("span");button.type="button";button.textContent="← Exit";button.setAttribute("aria-label","Exit player view");button.style.cssText="padding:6px 11px;border:1px solid #b8cadb;border-radius:7px;background:#fff;color:#173d61;font:600 13px/1.2 system-ui,-apple-system,'Segoe UI',sans-serif;cursor:pointer";button.onclick=()=>{if(document.querySelector(".page.active #playerExperience"))scorecardExitHandler?.();};note.textContent="Scores remain saved.";note.style.cssText="color:#526579;font-size:12px;font-weight:500";exitCell.append(button,note);node.append(messageNode,exitCell);}
    messageNode.textContent=messages.join(" ");
    const scorecardExit=document.querySelector(".page.active #playerExperience");exitCell.hidden=!scorecardExit||!scorecardExitHandler;
    node.hidden=!messages.length&&!scorecardExit;
    // App Storage already has a permanent button on the home page. Keep this
    // strip as a concise warning instead of presenting the same action twice.
  }
  function pruneRecords(records,active,now=Date.now()){
    let removed=0;
    for(const [k,s] of Object.entries(records))if(!active(k)&&Number.isFinite(s.savedAt)&&now-s.savedAt>retentionMs&&!s.pending&&!s.conflict&&!s.conflictId&&!s.blocked&&!s.virgin&&!s.reviewedFrom){delete records[k];removed++;}
    return removed;
  }
  function prune(){return pruneRecords(state,k=>k.startsWith(activeEvent+":"));}
  function storageRecords(){
    return Object.entries(state).map(([record,s])=>{const [eventId,kind,day,playerId]=record.split(":");
      const reason=eventId===activeEvent?"Current event":s.pending?"Waiting to upload":s.conflict||s.conflictId?"Needs organiser review":s.blocked?"Correction needs review":!s.acknowledged||s.virgin||s.reviewedFrom?"Recovery copy protected":!s.savedAt?"Save not verified":"Saved online";
      return {record,eventId,kind,day:+day||null,playerId,name:s.pending?.event?.name||s.base?.event?.name||eventId,bytes:2*(record.length+JSON.stringify(s).length),pending:!!s.pending,status:s.cancelledRound?"Cancelled round · history only":s.conflict||s.conflictId?"Needs organiser review":s.blocked?"Correction needs review":s.pending?"Waiting to upload":reason,removable:reason==="Saved online"};
    });
  }
  function removeStorageRecord(record){
    const row=storageRecords().find(r=>r.record===record);
    if(!row?.removable)throw Error("This copy is protected. Upload or review it first.");
    if(unreadable||!equal(JSON.parse(localStorage.getItem(key)||"{}"),state))throw Error("Saved copies changed in another window. Reopen the app before cleaning up.");
    const previous=state[record];delete state[record];
    try{persist();}catch(error){state[record]=previous;throw error;}
    measuredAt=0;showHealth();
  }
  function discardTestEvent(eventId, preserveRoundHistory = false){
    if(!eventId)throw Error("The test event could not be identified.");
    if(unreadable)throw Error("Saved-copy recovery data is unreadable; nothing was removed.");
    const stored=JSON.parse(localStorage.getItem(key)||"{}");
    if(!object(stored))throw Error("Saved-copy recovery data could not be read; nothing was removed.");
    // Background score polling can legitimately refresh this store while the
    // confirmation question is open. Work from the latest protected copy after
    // the user has explicitly confirmed removal of a TEST event.
    if(!equal(stored,state))state=stored;
    const prefix=String(eventId)+":";
    const removed=Object.keys(state).filter(record=>record.startsWith(prefix) &&
      !(preserveRoundHistory && state[record].cancelledRound));
    if(!removed.length)return 0;
    const previous=copy(state);
    for(const record of removed)delete state[record];
    try{persist();}catch(error){state=previous;throw error;}
    measuredAt=0;showHealth();return removed.length;
  }
  // A player who deliberately removes a completed event from a phone no
  // longer needs that event's local recovery records. The confirmed cloud
  // scores are not touched; this only clears this browser's Safe Cloud copy.
  function discardEventCopies(eventId){return discardTestEvent(eventId,true);}
  function discardDeletedEventCopies(eventId,currentEventId){
    if(!eventId||eventId===currentEventId||unreadable)return 0;
    let latest;try{latest=JSON.parse(localStorage.getItem(key)||'{}');}catch(_){return 0;}
    if(!object(latest))return 0;
    if(!equal(latest,state))state=latest;
    const rows=Object.entries(state).filter(([key])=>key.startsWith(eventId+":"));
    if(rows.some(([,s])=>s.pending||s.conflict||s.conflictId||s.blocked||s.reviewedFrom))return 0;
    return discardEventCopies(eventId);
  }
  function discardAbandonedRecord(record,allowActiveTest=false){
    if(unreadable)throw Error("Saved-copy recovery data is unreadable; nothing was removed.");
    const stored=JSON.parse(localStorage.getItem(key)||"{}");
    if(!object(stored))throw Error("Saved-copy recovery data could not be read; nothing was removed.");
    if(!equal(stored,state))state=stored;
    const row=storageRecords().find(item=>item.record===record);
    if(!row?.pending||(row.eventId===activeEvent&&!allowActiveTest))throw Error("Only an unsent copy from an event that is no longer open, or an explicitly confirmed TEST event, can be discarded here.");
    const previous=state[record];delete state[record];
    try{persist();}catch(error){state[record]=previous;throw error;}
    measuredAt=0;showHealth();return true;
  }
  async function retryStorageRecord(record){
    const [id,kind,day,player]=record.split(":"),s=state[record];
    if(id!==activeEvent)throw Error("Open this event before retrying its upload.");
    if(!s?.pending||s.cancelledRound||s.conflict||s.conflictId||s.blocked)throw Error("This copy needs organiser review rather than Retry Upload.");
    return save(id,kind,copy(s.pending),+day||null,player||null,{status:s.pending?.event?.locked?"locked":"preview"});
  }
  function storageWrite(k,value){
    try{localStorage.setItem(k,value);storageFailures.delete(k);showHealth();}
    catch(e){storageFailures.set(k,"A local copy was not saved. Keep the App open and try again.");storageFailureDetails.push({at:new Date().toISOString(),area:"Safe Cloud · "+k,message:String(e?.message||e||"Browser storage write failed")});if(storageFailureDetails.length>20)storageFailureDetails.shift();showHealth();throw e;}
  }
  try{state=JSON.parse(localStorage.getItem(key)||"{}");if(!object(state))throw Error("Invalid saved copies");}catch{unreadable=true;storageFailures.set(key,"Saved-copy recovery data could not be read. Keep the app open and export a backup before clearing app data.");state={};}
  const persist=()=>{if(unreadable){showHealth();throw Error("Saved-copy recovery data is unreadable; the original has been preserved.");}prune();storageWrite(key,JSON.stringify(state));};
  // Prune clean, acknowledged copies on startup as well as after a later
  // save. Pending uploads, conflicts and recovery copies remain protected.
  if(!unreadable&&prune())storageWrite(key,JSON.stringify(state));
  function saveHealth(id, cancelledRounds){
    const rows=Object.entries(state).filter(([k])=>{
      if (!id || !k.startsWith(id+":")) return false;
      const [,kind,day]=k.split(":");
      return kind!=="score" || (!state[k].cancelledRound && !cancelledRounds?.["day"+day]);
    });
    const pendingRows=rows.filter(([,s])=>s.pending&&!s.conflict&&!s.blocked);
    return {
      pending:pendingRows.length,
      pendingCards:pendingRows.filter(([record])=>record.split(":")[1]==="score").length,
      pendingPlans:pendingRows.filter(([record])=>record.split(":")[1]==="event").length,
      conflicts:rows.filter(([,s])=>s.conflict).length,
      blocked:rows.filter(([,s])=>s.blocked).length
    };
  }
  function hasDurablePendingPlan(id) {
    if (!id || unreadable || storageFailures.has(key)) return false;
    const record = entry(id,"event"), plan = state[record];
    if (!plan?.pending || plan.conflict || plan.conflictId || plan.blocked) return false;
    try {
      const stored = JSON.parse(localStorage.getItem(key)||"{}");
      return equal(stored[record],plan);
    } catch {
      return false;
    }
  }
  const error=(message,code)=>Object.assign(new Error(message),{code});
  let api,raw;
  function entry(id,kind,day,player){return [id,kind,day||"",player||""].join(":");}
  function safeData(kind,value){
    const data=copy(value);
    if(kind==="event"&&object(data?.event)){
      delete data.event.finalUpdateCloudSentAt;
      delete data.event.joinCode;
    }
    if(kind==="event"&&Array.isArray(data?.courses))for(const course of data.courses){
      if(!object(course))continue;
      delete course.versions;delete course.activeVersionId;
      if(object(course.womenTeeData)){
        delete course.womenTeeData.versions;
        delete course.womenTeeData.activeVersionId;
      }
    }
    return data;
  }
  function remember(k,data,revision,kind){if(!state[k]?.acknowledged){state[k]={...state[k],base:safeData(kind,data),revision,acknowledged:true,virgin:true};persist();}return state[k];}
  const finished = bundle => {
    const event=bundle?.event?.event_data?.event;
    return Boolean(event?.awardedResults?.finishedAt);
  };
  function rememberCancelledRounds(id,bundle){
    const rounds = bundle?.event?.event_data?.event?.cancelledRounds;
    if (!rounds) return;
    let changed = false;
    for (const [record, copy] of Object.entries(state)) {
      const [eventId, kind, day] = record.split(":");
      if (eventId !== id || kind !== "score" || !rounds["day"+day] || copy.cancelledRound ||
          !(copy.pending || copy.conflict || copy.conflictId)) continue;
      copy.cancelledRound = true;
      changed = true;
    }
    if (changed) persist();
  }
  function ingest(id,bundle){
    rememberCancelledRounds(id,bundle);
    if(finished(bundle)){finishedIds.add(id);discardEventCopies(id);return bundle;}
    remember(entry(id,"event"),bundle.event.event_data,bundle.event.revision,"event");
    for(const row of bundle.scores||[])remember(entry(id,"score",row.day,row.scorer_player_id),row.score_data,row.revision,"score");
    return bundle;
  }
  async function retain(id,kind,day,player,s,remote,result,local,base){
    // Never build a review from the mutable pending property after awaiting
    // the network. A background refresh may have acknowledged and removed it
    // while this save was in flight. The immutable save snapshot is the copy
    // that must be retained for organiser review.
    s.conflict={event_id:id,kind,day,player_id:player,base:base===undefined?null:copy(base),local:copy(local),remote:remote.data,revision:remote.revision,fields:result.conflicts};persist();
    try{const row=await raw.safeControl("retain",s.conflict);s.conflict.id=row.id;persist();}catch(e){s.conflictUploadError=String(e.message||e);persist();}
    throw error("Conflicting changes retained. The organiser must review the saved copies.","GOLF_CONFLICT");
  }
  async function save(id,kind,data,day,player,options={}) {
    activeEvent=id;
    if(finishedIds.has(id))throw error("GOLF_FINISHED: Awarded results are final.","GOLF_FINISHED");
    if(kind==="score"&&state[entry(id,kind,day,player)]?.cancelledRound)
      throw error("GOLF_ROUND_CANCELLED: Saved locally for history.","GOLF_ROUND_CANCELLED");
    if(kind==="score"&&options.expectedPlayerId!=null&&String(player)!==String(options.expectedPlayerId))
      throw error("The scorecard identity changed before upload. The score remains saved on this phone.","GOLF_IDENTITY");
    const k=entry(id,kind,day,player);
    data=safeData(kind,data);
    // Save before any network operation. No acknowledged base moves on polling.
    const s=state[k] ||= {};s.pending=copy(data);persist();
    if(!s.acknowledged){
      if(kind==="score"&&raw.loadRound){
        const row=await raw.loadRound(id,day,player);
        remember(k,row?.score_data||{},row?.revision??null,kind);
      }else{
        const b=await raw.loadEvent(id);ingest(id,b);
      }
      if(!state[k].acknowledged)remember(k,{},null,kind);
    }
    const current=state[k];
    if(current!==s)return save(id,kind,data,day,player,options);
    if(s.conflict)throw error("Saved copies need organiser review.","GOLF_CONFLICT");
    const local=copy(s.pending===undefined?data:s.pending),base=s.virgin?undefined:copy(s.base);
    let remote=kind==="score"?{data:copy(s.base||{}),revision:s.revision??null}:null;
    for(let attempt=0;attempt<3;attempt++) {
      if(kind==="event"){
        const bundle=await raw.loadEvent(id),row=bundle.event;
        if(finished(bundle)){finishedIds.add(id);discardEventCopies(id);throw error("GOLF_FINISHED: Awarded results are final.","GOLF_FINISHED");}
        remote={data:row.event_data,revision:row.revision};
      }
      const result=merge(base,local,remote.data);
      if(result.conflicts.length)await retain(id,kind,day,player,s,remote,result,local,base);
      try{
        const response=kind==="event"?await raw.updateEvent(id,result.data,options.status,remote.revision):await raw.saveRound(id,day,player,result.data,{...options,expectedRevision:remote.revision});
        let acknowledged=result.data,ackRevision=response.revision;
        if(kind==="event"){if(response.saved_data){acknowledged=response.saved_data;}else{const fresh=await raw.loadEvent(id);acknowledged=fresh.event.event_data;ackRevision=fresh.event.revision;}}
        s.base=copy(acknowledged);s.revision=ackRevision;s.savedAt=Date.now();delete s.virgin;
        // Preserve edits staged after this upload began. Only clear the
        // pending copy when it is the exact immutable snapshot just saved.
        if(equal(s.pending,local))delete s.pending;
        persist();
        return {...response,revision:ackRevision,saved_data:copy(acknowledged)};
      }catch(e){
        if(/GOLF_FINISHED/.test(e.message||"")){finishedIds.add(id);discardEventCopies(id);throw e;}
        if (!["40001","PT409"].includes(e.code)){
          if (/GOLF_ROUND_CANCELLED/.test(e.message || "")) {s.cancelledRound=true;persist();}
          if(/GOLF_CLOSED/.test(e.message||"")){s.blocked=true;persist();}
          throw e;
        }
        if(kind==="score"&&raw.loadRound){
          const row=await raw.loadRound(id,day,player);
          remote={data:row?.score_data||{},revision:row?.revision??null};
        }else if(kind==="score"){
          const bundle=await raw.loadEvent(id);
          const row=(bundle.scores||[]).find(r=>Number(r.day)===Number(day)&&String(r.scorer_player_id??r.player_id)===String(player));
          remote={data:row?.score_data||{},revision:row?.revision??null};
        }
      }
    }
    throw error("Other devices are still saving. Your changes remain on this device. Retry shortly.","GOLF_BUSY");
  }
  function reconcile(id,kind,local,remote,revision,day,player){
    if(finishedIds.has(id))return copy(remote);
    local=safeData(kind,local);remote=safeData(kind,remote);
    const k=entry(id,kind,day,player),s=remember(k,remote,revision,kind);
    s.base=safeData(kind,s.base);
    if(s.pending!==undefined)s.pending=safeData(kind,s.pending);
    if(s.reviewedFrom){local=merge(s.reviewedFrom,local,s.base).data;delete s.reviewedFrom;}
    if(s.conflict)return copy(local);
    if (s.cancelledRound) return copy(remote);
    if (revision != null && s.revision != null && revision < s.revision)
      return merge(s.base, local, s.pending ?? s.base).data;
    const result=merge(s.virgin?undefined:s.base,s.pending?merge(s.base,local,s.pending).data:local,remote);
    if(result.conflicts.length){s.pending=copy(local);s.conflict={event_id:id,kind,day,player_id:player,base:s.virgin?null:s.base,local,remote,revision,fields:result.conflicts};persist();
      raw.safeControl("retain",s.conflict).then(row=>{s.conflict.id=row.id;persist();}).catch(()=>{});
      return copy(local);
    }
    s.base=copy(remote);s.revision=revision;delete s.virgin;
    if(equal(result.data,remote))delete s.pending;else s.pending=copy(result.data);
    persist();return result.data;
  }
  function install(adapter){
    raw={...adapter};api=adapter;
    adapter.loadAcceptedEvent=async (id,{readOnly=false}={})=>{const bundle=await raw.loadEvent(id);if(!readOnly)rememberCancelledRounds(id,bundle);if(!readOnly&&finished(bundle)){finishedIds.add(id);discardEventCopies(id);}return bundle;};
    adapter.loadEvent=async id=>{
      activeEvent=id;
      const bundle=await raw.loadEvent(id);
      rememberCancelledRounds(id,bundle);
      if(finished(bundle)){finishedIds.add(id);discardEventCopies(id);return bundle;}
      for(const [k,s] of Object.entries(state))if(s.conflict?.event_id===id&&!s.cancelledRound){
        try{
          // Repair reviews produced by the pre-15.96.44 timing race. Their
          // complete card is still protected in pending, but conflict.local
          // may be absent and the server correctly rejects that malformed
          // review until the local card is restored here.
          if(!object(s.conflict.local)&&object(s.pending)){
            s.conflict.local=copy(s.pending);
            s.conflict.fields=merge(s.conflict.base,s.conflict.local,s.conflict.remote).conflicts;
            delete s.conflictUploadError;persist();
          }
          // A phone can create a protected scorecard review while its
          // connection is failing. Retry placing that review online whenever
          // the event next loads so the organiser can recover it; never treat
          // the absence of a server review id as permission to discard it.
          if(!s.conflict.id){
            const retained=await raw.safeControl("retain",s.conflict);
            s.conflict.id=retained.id;delete s.conflictUploadError;persist();
          }
          const reviewed=await raw.safeControl("status",{event_id:id,id:s.conflict.id});
          if(reviewed?.resolved){const pending=s.pending?merge(s.conflict.local,s.pending,reviewed.data).data:reviewed.data;state[k]={base:copy(reviewed.data),revision:reviewed.revision,acknowledged:true,pending,reviewedFrom:copy(s.conflict.local)};persist();}
        }catch(e){s.conflictUploadError=String(e.message||e);persist();}
      }
      return ingest(id,bundle);
    };
    adapter.createEvent=async(...args)=>{const row=await raw.createEvent(...args);const id=row.event_id||row.id;const bundle=await raw.loadEvent(id);ingest(id,bundle);return row;};
    adapter.updateEvent=(id,data,status)=>status==="archived"?raw.updateEvent(id,data,status):save(id,"event",data,null,null,{status});
    adapter.updateEventAtRevision = (id, data, status, revision) =>
      raw.updateEvent(id, data, status, revision);
    adapter.saveRound=(id,day,player,data,options)=>save(id,"score",data,day,player,options);
    adapter.reconcile=reconcile;
    adapter.safeConflicts=async id=>{
      for(const s of Object.values(state))if(s.conflict?.event_id===id&&!s.conflict.id){try{const row=await raw.safeControl("retain",s.conflict);s.conflict.id=row.id;persist();}catch{}}
      return raw.safeControl("list",{event_id:id});
    };
    adapter.resolveSafeConflict=async(id,choices)=>{
      const response=await raw.safeControl("resolve",{id,choices});
      const k=entry(response.event_id,response.kind,response.day,response.player_id);
      state[k]={base:copy(response.data),revision:response.revision,acknowledged:true,savedAt:Date.now()};persist();return response;
    };
    adapter.pendingRounds=id=>Object.entries(state).filter(([k,s])=>k.startsWith(id+":score:")&&s.pending&&!s.cancelledRound&&!s.conflict&&!s.blocked).map(([k])=>{const parts=k.split(":");return {day:+parts[2],playerId:parts[3]};});
    adapter.pendingRoundData = (id, day, player) => {
      const s = state[entry(id, "score", day, player)];
      return s?.pending && !s.cancelledRound && !s.conflict && !s.conflictId && !s.blocked
        ? copy(s.pending) : null;
    };
    adapter.stageRound=(id,day,player,data)=>{if(finishedIds.has(id))return;activeEvent=id;const s=state[entry(id,"score",day,player)]||={};s.pending=copy(data);persist();};
    adapter.roundHoleAcknowledged = (id, day, player, hole, local, puttsRequired, onlineRow) => {
      const cached = state[entry(id, "score", day, player)];
      // A refresh may see a newer online card than the base kept for merging
      // edits. Use the verified server receipt for display only.
      const observedIsCurrent = onlineRow?.revision != null &&
        (cached?.revision == null || Number(onlineRow.revision) >= Number(cached.revision));
      const saved = (observedIsCurrent ? onlineRow.score_data : cached?.base)?.[String(hole)];
      return ["self", "official"].every(section => {
        const actual = saved?.[section], expected = local?.[section];
        return actual?.gross != null && expected?.gross != null &&
          String(actual.playerId) === String(expected.playerId) &&
          String(actual.gross).toUpperCase() === String(expected.gross).toUpperCase() &&
          (!puttsRequired || (actual.putts !== "" && actual.putts != null &&
            expected.putts !== "" && expected.putts != null &&
            Number(actual.putts) === Number(expected.putts)));
      });
    };
    adapter.roundSaveState=(id,day,player)=>{
      const s=state[entry(id,"score",day,player)]||{};
      return {
        acknowledged:!!s.acknowledged,
        revision:s.revision,
        pending:!!s.pending,
        conflict:!!(s.conflict||s.conflictId),
        blocked:!!s.blocked,
        finalisedAt:s.base?._meta?.finalisedAt||null,
        finalScoreConfirmedAt:s.base?._finalScore?.confirmedAt||null,
        savedAt:s.savedAt||0
      };
    };
    adapter.saveHealth=saveHealth;
    adapter.retainClosedEventCopies=async(id,rounds=[])=>{
      const bundle=await raw.loadEvent(id);
      if(finished(bundle)){discardEventCopies(id);return {retained:0,resolved:0,finished:true};}
      if(bundle.event?.status!=="archived")throw Error("This event is not archived. Open it and use normal sync.");
      for(const row of rounds){
        const remote=(bundle.scores||[]).find(r=>+r.day===+row.day&&String(r.scorer_player_id)===String(row.playerId));
        if(equal(row.data,remote?.score_data||{}))continue;
        const k=entry(id,"score",row.day,row.playerId),s=state[k]||={};
        if(!s.pending&&!s.conflict)s.pending=copy(row.data);
      }
      persist();let retained=0,resolved=0;
      for(const [k,s] of Object.entries(state)){
        if(!k.startsWith(id+":"))continue;
        const [,kind,day,player]=k.split(":");
        if(s.conflict?.id){
          const status=await raw.safeControl("status",{event_id:id,id:s.conflict.id});
          if(status?.resolved&&equal(s.pending||s.conflict.local,s.conflict.local)){
            state[k]={base:copy(status.data),revision:status.revision,acknowledged:true,savedAt:Date.now()};resolved++;persist();continue;
          }
          retained++;continue;
        }
        if(!s.pending&&!s.conflict&&!s.blocked)continue;
        const row=(bundle.scores||[]).find(r=>+r.day===+day&&String(r.scorer_player_id)===player);
        const remote=kind==="event"?bundle.event.event_data:row?.score_data||{};
        const local=copy(s.conflict?.local||s.pending||s.base||{});
        if(equal(local,remote)){
          state[k]={base:copy(remote),revision:kind==="event"?bundle.event.revision:row?.revision??null,acknowledged:true,savedAt:Date.now()};resolved++;persist();continue;
        }
        s.conflict={event_id:id,kind,day:+day||null,player_id:player||null,base:copy(s.base??null),local,remote:copy(remote),revision:kind==="event"?bundle.event.revision:row?.revision??null};persist();
        const review=await raw.safeControl("retain",s.conflict);s.conflict.id=review.id;persist();retained++;
      }
      return {retained,resolved};
    };
    adapter.pendingSafeSaves=id=>Object.values(state).filter(s=>s.conflict?.event_id===id).length;
    adapter.safeReconcileAcknowledged=(id,kind,data,revision,day,player)=>{state[entry(id,kind,day,player)]={base:safeData(kind,data),revision,acknowledged:true,savedAt:Date.now()};persist();};
    return adapter;
  }
  window.GolfSafeCloud={storageRecords,storageDiagnostics:()=>copy(storageFailureDetails),removeStorageRecord,discardTestEvent,discardEventCopies,discardDeletedEventCopies,discardAbandonedRecord,retryStorageRecord,merge,equal,install,storageWrite,pruneRecords,saveHealth,hasDurablePendingPlan,setScorecardExitHandler:handler=>{scorecardExitHandler=typeof handler==="function"?handler:null;showHealth();},reportStatus:(message,id)=>{activeEvent=id||"";cloudStatus=message;showHealth();}};
  if(typeof window.addEventListener==="function")window.addEventListener("DOMContentLoaded",showHealth);
})();
