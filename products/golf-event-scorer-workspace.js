  function gesOpenNewEvent() {
    const ctx=window.GES_PLANNER_CONTEXT;
    const matchPlayUrl = 'matchplay.html?group=' + encodeURIComponent(ctx.group.id);
    $('#modalContent').innerHTML = `<h2>Start a New Event</h2><div class="rowBtns">
      <button class="primary" id="gesChooseStroke">Stroke Play</button>
      ${ctx.group.golfer_count >= 8 ? '<button class="soft" id="gesChooseMatch">Match Play</button>' : ''}
      <button class="soft" id="gesCancelEventType">Cancel</button>
    </div>`;
    $('#modalShade').classList.add('open');
    const open = action => {
      if (persistStore() === false) return alert('Keep this page open and retry: the saved events could not be stored on this device.');
      action();
    };
    $('#gesChooseStroke').onclick = () => open(() => location.assign('groups.html?'+new URLSearchParams({group:ctx.group.id,plan:'stroke'})+'#eventScoringFormat'));
    if ($('#gesChooseMatch')) $('#gesChooseMatch').onclick = () => open(() => location.assign(matchPlayUrl));
    $('#gesCancelEventType').onclick = () => $('#modalShade').classList.remove('open');
  }
  function gesContinueWorkspaceEvent(id) {
    const ctx=window.GES_PLANNER_CONTEXT;
    const record=store.eventWorkspace.find(r=>String(r.id)===String(id));
    if(!record?.event)return alert('This saved event could not be found. Reopen My Events.');
    // Always reopen by identity. activeEventId alone does not prove that the
    // current form or the online save destination belongs to this event.
    if(persistStore()===false)return alert('The device copy could not be saved. Keep this page open and retry.');
    ctx.openWorkspace(record).catch(error=>alert(error.message));
  }
  function gesOpenMyEvents() {
    const ctx=window.GES_PLANNER_CONTEXT;
    captureCurrentEvent();
    const rows=ctx.workspaceRows(store.eventWorkspace||[],ctx.events);
    rows.sort((a,b)=>{
      const active=String(store.activeEventId||'');
      if(String(a.record?.id)===active)return -1;
      if(String(b.record?.id)===active)return 1;
      return String(b.record?.event?.date||b.draft?.event_date||'').localeCompare(String(a.record?.event?.date||a.draft?.event_date||''));
    });
    const cards=rows.map(({record,draft,earlier,olderOnline},i)=>{
      const e=record?.event||draft?.planning_data?.event||{},name=e.name||draft?.name||'Untitled event';
      const date=e.date||draft?.event_date,players=e.fieldSize||draft?.field_size||0;
      const archived=record?.archived||draft?.status==='archived';
      const status=draft?.status&&draft.status!=='draft'?draft.status:eventWorkspaceStatus(e);
      const storage=olderOnline?'Device draft linked to an earlier online copy':draft?(record?'Saved online · device copy on this device':'Saved online'):'Saved on this device';
      const stamp=draft?.updated_at||record?.updatedAt||draft?.created_at||record?.createdAt;
      const saved=stamp&&!Number.isNaN(Date.parse(stamp))?australianDateTime(stamp):'';
      const courseName=ctx.courses.find(c=>c.id===e.course1)?.name||draft?.planning_data?.courseSnapshots?.find(c=>c.id===e.course1)?.name||'';
      return `<article class="myEventCard ${String(record?.id)===String(store.activeEventId)?'current':''} ${archived?'archived':''}"><div class="myEventSummary"><small>${esc(earlier?'EARLIER SAVED COPY':archived?'ARCHIVED':status)}</small><h3>${esc(name)}</h3><p>${date?esc(formatEventDate(date)):'Date not set'} · ${players} players · ${esc(storage)}</p>${courseName?`<p>${esc(courseName)}</p>`:''}${saved?`<p><small>Last saved ${esc(saved)}</small></p>`:''}</div><div class="myEventActions"><button class="primary" data-gesopenevent="${i}">${earlier?'View saved copy':status==='Draft'||draft?.status==='draft'?'Continue Setup':'Open Event'}</button>${record?`<button class="soft" data-gesduplicate="${esc(record.id)}">Duplicate</button>`:''}${draft?`<a class="soft" href="${esc(ctx.eventManagementTarget(ctx.group.id,draft.id))}">Manage online event</a>`:record?`<button class="soft" data-archiveevent="${esc(record.id)}">${archived?'Restore':'Archive'}</button><button class="danger" data-gesdeletelocal="${esc(record.id)}">Delete</button>`:''}</div></article>`;
    });
    const mainCards=cards.filter((_,i)=>!rows[i].earlier).join('');
    const earlierCards=cards.filter((_,i)=>rows[i].earlier).join('');
    $('#modalContent').innerHTML=`<div class="myEventsHead"><div><small>${esc(ctx.group.name)} · ORGANISER WORKSPACE</small><h2>My Events</h2><p>Choose a saved event to continue, or press + New Event to start another. Online events can be reopened on your other devices. Device-only drafts stay on this device until saved online.</p><p id="gesWorkspaceStatus" role="status"></p></div><div class="myEventsHeadActions"><button class="primary" id="newEventFromWorkspace">+ New Event</button><button class="soft" id="closeMyEvents">Close</button></div></div><div class="myEventList">${mainCards||'<div class="card"><p>No events saved yet. Press + New Event to begin.</p></div>'}</div>${earlierCards?`<details class="earlierEventCopies"><summary>Earlier saved copies (${rows.filter(r=>r.earlier).length})</summary><p>These older copies belong to events listed above. They are kept for recovery. Open a copy to inspect it or use Manage online event to archive it.</p><div class="myEventList">${earlierCards}</div></details>`:''}`;
    $('#modalShade').classList.add('open');
    $('#closeMyEvents').onclick=()=>$('#modalShade').classList.remove('open');
    $('#newEventFromWorkspace').onclick=gesOpenNewEvent;
    $$('[data-gesopenevent]').forEach(button=>button.onclick=async()=>{
      const row=rows[Number(button.dataset.gesopenevent)];if(row.earlier)return gesViewEarlierCopy(row);button.disabled=true;
      try{if(persistStore()===false)throw Error('The device copy could not be saved. Retry before leaving this page.');await ctx.openWorkspace(row.record,row.draft);}
      catch(error){$('#gesWorkspaceStatus').textContent=error.message;button.disabled=false;}
    });
    $$('[data-gesduplicate]').forEach(button=>button.onclick=()=>{
      const record=store.eventWorkspace.find(r=>String(r.id)===button.dataset.gesduplicate);if(!record?.event)return;
      const event=structuredClone(record.event);event.workspaceId=uid();event.name=(event.name||'Golf Event')+' — Copy';event.status='planned';event.locked=false;
      resetDuplicatedEventRuntime(event);delete event.lockedAt;delete event.publishedAt;
      const copy={id:event.workspaceId,event,cloud:null,cloudPlayers:[],createdAt:new Date().toISOString(),updatedAt:new Date().toISOString()};
      store.eventWorkspace.push(copy);if(writeLocalStore()===false)return alert('The copy could not be saved. Keep this page open.');
      ctx.openWorkspace(copy).catch(error=>alert(error.message));
    });
    $$('[data-archiveevent]').forEach(button=>button.onclick=()=>toggleWorkspaceArchive(button.dataset.archiveevent));
    $$('[data-gesdeletelocal]').forEach(button=>button.onclick=()=>{
      const id=button.dataset.gesdeletelocal,record=store.eventWorkspace.find(r=>String(r.id)===id);if(!record)return;
      if(!confirm('Delete '+(record.event?.name||'this device draft')+' from this device? Other saved events will be kept.'))return;
      const previous=structuredClone(store);workspaceShrinkAuthorised=true;store.eventWorkspace=store.eventWorkspace.filter(r=>String(r.id)!==id);
      if(String(store.activeEventId)===id){store.event=null;store.activeEventId=null;delete store.cloud;store.cloudPlayers=[];}
      if(writeLocalStore()===false){store=previous;return alert('The draft could not be deleted. Retry after saving a backup.');}gesOpenMyEvents();
    });
  }
  function gesViewEarlierCopy({draft}) {
    const ctx=window.GES_PLANNER_CONTEXT,e=draft.planning_data?.event||{};
    const courses=Array.from({length:e.days||1},(_,i)=>{
      const day=i+1,id=e['course'+day],course=ctx.courses.find(c=>c.id===id)||draft.planning_data?.courseSnapshots?.find(c=>c.id===id);
      return `<p>${e.days>1?'Day '+day+' · ':''}${esc(course?.name||'Course not recorded')}</p>`;
    }).join('');
    $('#modalContent').innerHTML=`<div class="myEventsHead"><div><small>EARLIER SAVED COPY</small><h2>${esc(e.name||draft.name)}</h2><p>This earlier copy is kept for inspection. Return to My Events to continue the current event.</p></div></div><p>${esc(formatEventDate(e.date||draft.event_date))} · ${e.fieldSize||draft.field_size||0} players</p>${courses}<p>${(e.competitions||[]).map(id=>esc(competitionNames[id]||id)).join(' · ')||'No competitions selected in this copy'}</p><div class="rowBtns"><button class="primary" id="backFromEarlierCopy">Back to My Events</button><a class="soft" href="${esc(ctx.eventManagementTarget(ctx.group.id,draft.id))}">Manage this saved copy</a></div>`;
    $('#modalShade').classList.add('open');$('#backFromEarlierCopy').onclick=openMyEvents;
  }
