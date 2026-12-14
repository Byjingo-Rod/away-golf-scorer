  if (window.GES_PLANNER_CONTEXT) {
    const ctx=window.GES_PLANNER_CONTEXT;
    window.GES_APPLY_SAVED_PLAN=(original,merged)=>{
      if(store.event&&String(store.event.workspaceId)===String(original.workspaceId)){store.event=GolfSafeCloud.merge(original,store.event,merged).data;captureCurrentEvent();const record=store.eventWorkspace.find(r=>String(r.id)===String(store.event.workspaceId));if(record&&ctx.event)record.draftId=ctx.event.id;if(writeLocalStore()===false)throw Error('Saved online, but the tablet copy could not be updated. Keep this page open and reopen this event from your group.');}
      if($('#wizardShade').classList.contains('open')&&W.event&&String(W.event.workspaceId)===String(original.workspaceId))W.event=GolfSafeCloud.merge(original,W.event,merged).data;
    };
    window.GES_OPEN_HELP=async()=>{
      if(W.step===1&&$('#wizardShade').classList.contains('open'))syncEventFields();
      const snapshot=W?.event&&$('#wizardShade').classList.contains('open')?structuredClone(W.event):structuredClone(store.event||{});
      if(!ctx.event){alert('Save your event draft online first, then request help.');return;}
      if(ctx.isOwner){location.href='help.html?event='+encodeURIComponent(ctx.event.id)+'&group='+encodeURIComponent(ctx.group.id);return;}
      const description=prompt('Describe the problem. This asks the app owner to inspect this event and help you correct it. Your current entries are included, even if not saved online.');if(description===null)return;
      try{if(description.trim().length<5)throw Error('Please describe the problem in at least 5 characters.');const id=await ctx.api.requestHelp(ctx.event.id,description,{event:snapshot});location.href='help.html?request='+encodeURIComponent(id);}catch(error){alert('Help request was not sent: '+error.message+' Keep this page open and try again when online.');}
    };
document.body.classList.add("gesOrganiser");
    $('#plannerRequestHelp').onclick=()=>window.GES_OPEN_HELP();
    const eventPlan=ctx.event?.planning_data?.event??ctx.localRecord?.event;
    const eventRoster=ctx.eventRoster??eventPlan?.eventRoster;
    const hasNamedList=ctx.namedPlayerList||eventPlan?.loadedPlayerLists?.some(list=>store.playerLists.some(saved=>saved.id===list.id));
    const roster=hasNamedList&&eventRoster
      ? [...new Map([...ctx.players,...eventRoster].map(person=>[String(person.id),person])).values()]
      : eventRoster??ctx.players;
    store.players=roster.map(p=>({...p.details,id:p.id,name:p.name,golfLink:p.details?.registration||'',gaCategory:p.details?.gaCategory==='women'?'women':'men',ga:p.ga ?? null,gaUpdatedAt:p.ga != null ? (p.details?.gaUpdatedAt || p.updated_at || p.created_at || new Date().toISOString()) : null,rosterActive:p.active,eventsPlayed:0}));
    ctx.onCoursesChanged=()=>{store.courses=ctx.courses.map(c=>({...structuredClone(c.details),id:c.id,name:c.name,available:c.planningReady===true,planningPending:c.planningReady!==true}));};ctx.onCoursesChanged();
    captureCurrentEvent();
    store.template=null;delete store.cloud;store.cloudPlayers=[];
    if(!ctx.historicalCopy&&ctx.event?.planning_data?.event)store.event=structuredClone(ctx.event.planning_data.event);
    else if(!ctx.historicalCopy&&ctx.localRecord)store.event=structuredClone(ctx.localRecord.event);
    else {store.event=null;store.activeEventId=null;}
    // All previously saved events remain in the workspace when opening the library or a new form.

    const bound=ctx.localRecord||ctx.event&&(store.eventWorkspace||[]).find(r=>r.draftId===ctx.event.id);
    if(ctx.localRecord&&store.event)store.event.workspaceId=String(ctx.localRecord.id);
    if(store.event&&!store.event.workspaceId&&bound)store.event.workspaceId=String(bound.id);
    if(store.event&&ctx.event?.planning_data?.event){captureCurrentEvent();const record=(store.eventWorkspace||[]).find(r=>String(r.id)===String(store.event.workspaceId));if(record)record.draftId=ctx.event.id;}
    if(store.event?.locked && !store.event.courseSnapshot && ctx.event?.planning_data?.courseSnapshots)store.event.courseSnapshot=ctx.event.planning_data.courseSnapshots.map(c=>({...structuredClone(c.details),id:c.id,name:c.name}));

    if(ctx.liveEvent&&!ctx.archived){
      store.cloud={role:"organiser",eventId:ctx.liveEvent.id,
        joinCode:ctx.liveCodes?.playerCode||ctx.liveEvent.join_code,
        spectatorCode:ctx.liveCodes?.spectatorCode};
    }
    sessionStorage.setItem('golfEventScorerMyEventsShown1562','1');
    $('#newEvent').onclick=()=>gesOpenNewEvent();
    $('#cancelWizard').onclick=()=>{$('#wizardShade').classList.remove('open');openMyEvents();};
    $('#saveEventDraft').onclick=async()=>{
      if(W.step===1)syncEventFields();
      if(!W.event.name)return alert('Please enter an event name before saving the draft.');
      const b=$('#saveEventDraft');b.disabled=true;
      try{if(saveWizardDraft()===false)throw Error("The draft was not saved on this device. Keep the editor open and retry.");await ctx.save(structuredClone(store.event));$('#wizardShade').classList.remove('open');nav('home');openMyEvents();alert('Event draft saved online. Continue Setup reopens this same event.');}
      catch(e){alert(e.message||'Could not save online. Your draft is still on this device. Try Save Draft again.');}
      finally{b.disabled=false;}
    };
    if(ctx.archived){setTimeout(()=>openPastEvent(ctx.liveEvent.id,ctx.event.name,true),0);}
    else if(ctx.historicalCopy)setTimeout(()=>gesViewEarlierCopy({draft:ctx.event}),0);
    else if(ctx.library)setTimeout(openMyEvents,0);
    else if(ctx.newEvent)setTimeout(()=>{
      ctx.openingForm=true;try{openWizard();}finally{ctx.openingForm=false;}
      W.event.workspaceId=uid();ctx.selectedWorkspaceId=W.event.workspaceId;
      if(ctx.eventRoster){
        W.event.eventRoster=structuredClone(ctx.eventRoster);
        if(ctx.namedPlayerList)W.event.loadedPlayerLists=[ctx.namedPlayerList];
        const statedHandicaps=ctx.eventRoster.filter(p=>Number.isFinite(p.details?.stated));
        if(statedHandicaps.length)
          W.event.strokeSuppliedHandicaps=Object.fromEntries(statedHandicaps.map(p=>[p.id,p.details.stated]));
        if(ctx.strokeIntakeMode){
          W.event.strokeIntakeMode=ctx.strokeIntakeMode;
          W.event.genericHandicap18=ctx.genericHandicap18===true;
          if(typeof ctx.strokeSexMissing==="boolean") W.event.strokeSexMissing=ctx.strokeSexMissing;
          W.event.gaCategories=Object.fromEntries(ctx.eventRoster.map(p=>[p.id,p.details.gaCategory]));
          if(ctx.customerDraw){
            W.event.strokeCustomerDraw=ctx.customerDraw;
            W.event.startMethods.day1="shotgun";
          }
        }
        if(ctx.eventRoster.length)W.event.fieldSize=ctx.eventRoster.length;
        for(const p of ctx.eventRoster)W.invites.set(String(p.id),'accepted');
        renderWizard();
      }
    },0);
    else if(ctx.event&&!ctx.event.planning_data?.event)setTimeout(()=>{
      captureCurrentEvent();store.event=null;store.activeEventId=null;
      ctx.openingForm=true;try{openWizard();}finally{ctx.openingForm=false;}W.event.name=ctx.event.name;W.event.date=ctx.event.event_date;W.event.fieldSize=ctx.event.field_size;
      W.event.workspaceId=ctx.selectedWorkspaceId||uid();ctx.selectedWorkspaceId=W.event.workspaceId;W.newEvent=false;renderWizard();
    },0);
    else if(store.event)setTimeout(()=>{ctx.selectedWorkspaceId=store.event.workspaceId;if(store.event.draftStep)reopenEventPlan();else nav("home");},0);
  }

  function scorerIndividualScores(event) {
    return eventDays(event).flatMap(day=>{
      if(event.cancelledRounds?.["day"+day]||ambroseIsOn(event,day))return [];
      const method=dayScoringMethod(day,event);
      const stableford=method==="finalStableford"||(method!=="finalGross"&&!competitionIsOn("stroke",day,event));
      const scoring=stableford?"Stableford points":"Gross strokes";
      const rows=calculateLeaderboard({type:stableford?"single":"strokeGross",day});
      return rows.filter(row=>row.thru===18&&Number.isFinite(row.total)).map(row=>{
        const occupant=window.GolfPlayerSubstitution?.occupant(event,row.id,player(row.id),day);
        return {id:String(occupant?.profileId||occupant?.id||row.id),day,date:eventDate(day,event),
          score:row.total,scoring,handicap:playerDailyHandicap(row.id,day)};
      });
    });
  }

  function saveScorerDraftDailyHandicap(day, input, redraw = true) {
    const event=store.event, context=window.GES_PLANNER_CONTEXT;
    if(event.locked || context.historicalCopy || dailyHandicapLocked(day,event)) {
      if(redraw)renderTeamsPage();
      return false;
    }
    const id=String(input.dataset.dailyhcp);
    const plus=$(`[data-dailyplus="${id}"]`)?.checked;
    const value=Number(input.value);
    try {
      if(input.value==="" || !Number.isInteger(value) || value<0 || value>(plus?20:54))
        throw Error("Enter a whole playing handicap from +20 to 54.");
      const handicap=plus&&value!==0?-value:value;
      const next=structuredClone(event);
      const update=(round,tee)=>{
        const key="day"+round;
        teeHandicapsFor(round,tee,next)[id]=handicap;
        ((next.teeHandicapSources[key] ||= {})[tee] ||= {})[id]="late-stated";
        (next.dailyHandicaps[key] ||= {})[id]=handicap;
      };
      ensureEventGaHandicaps(next);
      const teeFor=round=>selectedEventTee(round,next,eventCourseCategory(round,next,id));
      update(day,teeFor(day));
      if(day===1 && next.days===2 && String(next.course1)===String(next.course2) &&
          !dailyHandicapLocked(2,event) && dayFieldIds(2,event).map(String).includes(id) &&
          sharedActualId(id,1,event)===sharedActualId(id,2,event)) {
        const tee=teeFor(2), previous=teeHandicapsFor(2,tee,next)[id];
        if(previous==null || previous==="")update(2,tee);
      }
      store.event=next;
      if(!persistStore()) {
        store.event=event;
        captureCurrentEvent();
        throw Error("This device could not save the handicap.");
      }
      context.autoSave(next);
    } catch(error) {
      alert(error.message);
      if(redraw)renderTeamsPage();
      return false;
    }
    if(redraw)renderTeamsPage();
    return true;
  }

  function bindScorerDraftTeamControls(day) {
    const inputs=$$("[data-dailyhcp]");
    for(const [index,input] of inputs.entries()) {
      input.oninput=()=>{input.dataset.hcpEdited="true";};
      input.onblur=()=>{
        if(input.dataset.hcpEdited)saveScorerDraftDailyHandicap(day,input);
      };
      input.onchange=null;
      const plus=$(`[data-dailyplus="${input.dataset.dailyhcp}"]`);
      if(plus)plus.onchange=()=>saveScorerDraftDailyHandicap(day,input);
      input.onkeydown=event=>{
        if(event.key!=="Enter" || event.isComposing)return;
        event.preventDefault();
        const next=inputs[index+1]?.dataset.dailyhcp;
        if(input.dataset.hcpEdited) {
          delete input.dataset.hcpEdited;
          if(!saveScorerDraftDailyHandicap(day,input)) {
            $(`[data-dailyhcp="${input.dataset.dailyhcp}"]`)?.focus();
            return;
          }
        }
        const target=next ? $(`[data-dailyhcp="${next}"]`) : $("#saveGroups");
        target?.focus();
        target?.select?.();
      };
    }
    const button=$("#saveGroups");
    if(!button)return;
    // Keep the active field mounted until the click can commit both edits.
    button.onpointerdown=event=>{
      if(document.activeElement?.dataset.hcpEdited)event.preventDefault();
    };
    button.onclick=()=>{
      const active=document.activeElement;
      if(active?.dataset.hcpEdited && !saveScorerDraftDailyHandicap(day,active,false))return;
      const event=store.event;
      if(event.locked || window.GES_PLANNER_CONTEXT.historicalCopy || dailyHandicapLocked(day,event))return;
      const key="day"+day, previous=structuredClone(event.groupSetup[key]);
      const oldOrder=event.teamOrderSwap, oldSwap=event.swapPlayer;
      try {
        ensureShortTeamSelections(event.groupSetup[key],day);
        event.groupSetup[key].saved=true;
        event.swapPlayer=null;
        delete event.teamOrderSwap;
        if(!persistStore()) {
          event.groupSetup[key]=previous;
          event.teamOrderSwap=oldOrder;
          event.swapPlayer=oldSwap;
          captureCurrentEvent();
          throw Error("This device could not save the teams.");
        }
        window.GES_PLANNER_CONTEXT.autoSave(event);
      } catch(error) {
        alert(error.message);
      }
      renderTeamsPage();
    };
  }

  function bindScorerDeemedHandicapPreview(day, event, teeInputs) {
    const original = new Map();
    return function refreshPreview(input) {
      const {id, day: round} = readDeemedHandicapInput(input);
      if (round !== day) return;
      const tee = selectedEventTee(round, event, eventGaCategory(id, event));
      const key = tee + "|" + id;
      const target = teeInputs.find(cell => cell.dataset.teequickhcp === key);
      if (!target) return;
      const source = $('[data-hcpsource="' + key + '"]');
      const plus = $('[data-teequickplus="' + key + '"]');
      const sign = $('[data-teesigned="' + key + '"]');
      if (!source || !plus || !sign) return;
      const appliedSource = event.teeHandicapSources?.["day" + day]?.[tee]?.[id];
      if (appliedSource === "club-confirmed" || appliedSource === "late-stated") return;
      const draft = event.deemedHandicapDraft?.[id];
      if (!input.validity.valid || !Number.isFinite(draft)) {
        const saved = original.get(target);
        if (!saved) return;
        target.value = saved.value;
        target.readOnly = saved.readOnly;
        target.classList.toggle("missingTeeHandicap", saved.missing);
        delete target.dataset.deemedPreview;
        plus.checked = saved.plus;
        plus.disabled = saved.plusDisabled;
        sign.classList.toggle("plus", saved.plus);
        source.className = saved.sourceClass;
        source.textContent = saved.sourceText;
        original.delete(target);
        return;
      }
      if (!original.has(target)) original.set(target, {
        value: target.value, readOnly: target.readOnly, missing: target.classList.contains("missingTeeHandicap"),
        plus: plus.checked, plusDisabled: plus.disabled, sourceClass: source.className, sourceText: source.textContent,
      });
      target.value = handicapMagnitude(draft);
      target.readOnly = true;
      target.classList.remove("missingTeeHandicap");
      target.dataset.deemedPreview = "true";
      plus.checked = draft < 0;
      plus.disabled = true;
      sign.classList.toggle("plus", draft < 0);
      source.className = "hcpSource deemed";
      source.textContent = "Pending";
    };
  }


  function scorerReviewDifferenceCells(field, fieldName, value) {
    const differences=[];
    const isRecord=item=>item!==null&&typeof item==="object"&&!Array.isArray(item);
    const compare=(incoming,online,path)=>{
      if(GolfSafeCloud.equal(incoming,online))return;
      if(isRecord(incoming)&&isRecord(online)){
        for(const key of new Set([...Object.keys(incoming),...Object.keys(online)]))
          compare(incoming[key],online[key],[...path,fieldName(key)]);
        return;
      }
      if(Array.isArray(incoming)&&Array.isArray(online)){
        if([...incoming,...online].every(item=>isRecord(item)&&item.id!=null) &&
           [incoming,online].every(items=>new Set(items.map(item=>String(item.id))).size===items.length)){
          const byId=items=>new Map(items.map(item=>[String(item.id),item]));
          const left=byId(incoming),right=byId(online);
          for(const id of new Set([...left.keys(),...right.keys()])){
            const a=left.get(id),b=right.get(id);
            compare(a,b,[...path,a?.name||b?.name||id]);
          }
        }else{
          const heading=["Par","Index","Metres","Yards"].includes(path.at(-1))?"Hole ":"Item ";
          for(let i=0;i<Math.max(incoming.length,online.length);i++)
            compare(incoming[i],online[i],[...path,heading+(i+1)]);
        }
        return;
      }
      differences.push({path,incoming,online});
    };
    compare(field.local,field.remote,[]);
    const display=side=>differences.map(change=>{
      const name=change.path.at(-1),setting=change[side];
      const flag=field.path[0]==="courses"&&name==="Planning Pending";
      const label=change.path.join(" · ");
      const detail=flag&&(setting===false||setting===undefined)?"Ready for planning"+(setting===undefined?" (default)":""):setting===undefined?"Not recorded":value(setting);
      return `<div>${label?`<strong>${esc(label)}</strong><br>`:""}${esc(detail)}</div>`;
    }).join("");
    return `<td>${display("incoming")}</td><td>${display("online")}</td>`;
  }


  function scorerPlayerCompany(id, day) {
    if(id==null||String(id)===NO_PARTNER_ID)return "";
    const event=store.event,actual=String(sharedActualId(id,day,event));
    const imported=event.eventRoster?.find(row=>String(row.id)===actual);
    return String((imported ? imported.details?.company : event.playerCompanies?.[actual])??"").trim();
  }

  function scorerTeamCompanies(ids, day, title="") {
    const key=value=>value.trim().replace(/\s+/g," ").toLowerCase();
    const seen=new Set([key(title)]);
    return ids.map(id=>scorerPlayerCompany(id,day)).filter(company=>{
      const normal=key(company);
      if(seen.has(normal))return false;
      seen.add(normal);
      return true;
    }).join(" · ");
  }

  function scorerTeamCompanyHtml(ids, day, title) {
    const companies=scorerTeamCompanies(ids,day,title);
    return companies?`<div class="teamCompany">${esc(companies)}</div>`:"";
  }


  function scorerWomenReviewCandidates(event, ids) {
    const suggestedNames=new Set(("abigail alice alison amanda amy angela anna anne audrey barbara beatrice beth bonnie carol caroline catherine charlotte christine claire cynthia danielle deborah diana dorothy elaine elizabeth emily emma esther evelyn fiona florence frances gabrielle georgia grace hannah helen holly isabella jacqueline jane janet jennifer jessica joanna josephine julia julie karen katherine kathleen laura leah linda lisa louise lucy margaret maria marie marilyn mary melanie melissa michelle monica natalie nicole olivia pamela patricia paula penelope phoebe rachel rebecca rose rosemary ruth samantha sandra sarah sharon sophia stephanie susan sylvia teresa vanessa victoria violet wendy yvonne").split(" "));
    const rows=new Map((event.eventRoster||[]).map(row=>[String(row.id),row]));
    return [...new Set(ids.map(String))].flatMap(id=>{
      if(id===NO_PARTNER_ID||eventGaCategory(id,event)!=="men"||event.confirmedHandicapCategories?.[id])return [];
      const row=rows.get(id),person=player(id);
      if(!person||row?.details?.sexSupplied===true||(!row&&person.gaCategory))return [];
      const name=person.name;
      const first=String(row?.details?.firstName||name).trim().split(/\s+/)[0].toLowerCase();
      return [{id,name,suggested:row?.details?.sexSupplied===false&&suggestedNames.has(first)}];
    });
  }

  function bindScorerWomenReview(day, ids, commitGa) {
    const trigger=$("#searchAddWomen");
    if(!trigger)return;
    trigger.onclick=()=>{
      const existing=$("#searchAddWomenPanel");
      if(existing){existing.hidden=!existing.hidden;trigger.setAttribute("aria-expanded",String(!existing.hidden));return;}
      const candidates=scorerWomenReviewCandidates(W.event,ids), selected=new Set();
      const panel=document.createElement("section");
      panel.id="searchAddWomenPanel";
      panel.className="eventGaEntry";
      panel.innerHTML=`<h3>Search and Add Women</h3><p>Review the first-name suggestions, search the remaining players, or paste a list of confirmed full names.</p>
        <label>Search full names <input id="womenReviewSearch" type="search"></label>
        <label><input id="womenReviewAll" type="checkbox"> Show all eligible players</label>
        <label>Paste confirmed names, one per line <textarea id="womenReviewPaste" rows="2"></textarea></label>
        <button type="button" class="soft" id="womenReviewMatch">Tick exact matches</button>
        <div id="womenReviewList" class="quickHandicapList"></div>
        <p id="womenReviewStatus" role="status"></p>
        <button type="button" class="primary" id="womenReviewApply">Move Selected to Women</button>`;
      $(".handicapEntryHead").after(panel);
      trigger.setAttribute("aria-expanded","true");
      const find=id=>panel.querySelector("#"+id);
      const normal=value=>value.trim().replace(/\s+/g," ").toLowerCase();
      const status=find("womenReviewStatus"),apply=find("womenReviewApply");
      const render=(note="")=>{
        const query=normal(find("womenReviewSearch").value);
        const visible=candidates.filter(row=>query?normal(row.name).includes(query):find("womenReviewAll").checked||row.suggested||selected.has(row.id));
        const list=find("womenReviewList");
        list.innerHTML=visible.map(row=>`<div><label><input type="checkbox" value="${esc(row.id)}" ${selected.has(row.id)?"checked":""}> ${esc(row.name)}</label></div>`).join("")||"<p>No matches. Search a name or show all eligible players.</p>";
        const report=()=>{status.textContent=[selected.size+" selected.",note].filter(Boolean).join(" ");apply.disabled=!selected.size;};
        list.querySelectorAll("input").forEach(box=>box.onchange=()=>{if(box.checked)selected.add(box.value);else selected.delete(box.value);report();});
        report();
      };
      find("womenReviewSearch").oninput=()=>render();
      find("womenReviewAll").onchange=()=>render();
      find("womenReviewMatch").onclick=()=>{
        const unmatched=[];
        for(const name of new Set(find("womenReviewPaste").value.split(/\r?\n/).map(value=>value.trim()).filter(Boolean))){
          const matches=candidates.filter(row=>normal(row.name)===normal(name));
          if(matches.length===1)selected.add(matches[0].id);
          else unmatched.push(name);
        }
        find("womenReviewSearch").value="";
        render(unmatched.length?"Check unmatched or duplicate names: "+unmatched.join(", "):"");
      };
      apply.onclick=()=>{
        if(!selected.size)return;
        commitGa();
        const previous=W.event;
        try{
          W.event=structuredClone(previous);
          const eligible=new Set(scorerWomenReviewCandidates(W.event,ids).map(row=>row.id));
          for(const id of selected){
            if(!eligible.has(id))throw Error("The player list changed. Reopen Search and Add Women.");
            changeWizardHandicapSex(W.event,id,deemedHandicapRound(id,day),W.event.deemedHandicapDraft?.[id]);
            delete W.event.deemedHandicapDraft?.[id];
          }
        }catch(error){W.event=previous;status.textContent=error.message;return;}
        W.handicapCategory="women";
        openWizardHandicapEntry(day,{focusFirst:false});
        $("#wizardSexStatus").textContent=selected.size+" moved to Women for this event.";
      };
      render();
      find("womenReviewSearch").focus();
    };
  }
