  function gesProposedHandicapRow(id,day) {
    if(!player(id)?.noOfficialHandicap)return '';
    const anchor=W.event.proposedHandicaps?.[id],same=anchor?.day===day&&String(anchor.courseId)===String(W.event['course'+day]);
    return `<div class="gesProposedHandicap"><small>No Official Handicap · event estimate only</small><div><label>Set Handicap for this tee<select data-proposedtee="${esc(id)}">${enabledEventTees(W.event,day).map(tee=>`<option value="${tee}" ${same&&anchor.tee===tee?'selected':''}>${EVENT_TEE_LABELS[tee]} — ${esc(teeMarkerColour(tee,course(W.event['course'+day])))}</option>`).join('')}</select></label><label>Proposed handicap<input type="number" min="-10" max="54" step="1" data-proposedhcp="${esc(id)}" value="${same?esc(anchor.handicap):''}" placeholder="e.g. 19"></label><button type="button" class="soft" data-estimatega="${esc(id)}">Set estimated GA</button></div><small data-estimatestatus="${esc(id)}" role="status">${same?`Day ${day}: ${esc(teeMarkerColour(anchor.tee,course(anchor.courseId)))} tee · ${esc(anchor.handicap)} hcp · estimated GA ${esc(anchor.ga)}`:'Choose a tee and proposed handicap, then set the estimated GA.'}</small></div>`;
  }
  function gesBindProposedHandicaps(day) {
    $$('[data-eventgaplus]').forEach(control=>{if(player(control.dataset.eventgaplus)?.noOfficialHandicap)control.disabled=true;});
    $$('[data-eventgacategory]').forEach(control=>{if(!player(control.dataset.eventgacategory)?.noOfficialHandicap)return;const existing=control.onchange;control.onchange=()=>{existing?.();const id=control.dataset.eventgacategory;delete W.event.gaHandicaps[id];if(W.event.proposedHandicaps)delete W.event.proposedHandicaps[id];$(`[data-eventga="${id}"]`).value='';$(`[data-estimatestatus="${id}"]`).textContent='Category changed. Press Set estimated GA again.';};});
    $$('[data-estimatega]').forEach(button=>button.onclick=()=>{
      const id=button.dataset.estimatega,status=$(`[data-estimatestatus="${id}"]`);
      try {
        const tee=$(`[data-proposedtee="${id}"]`).value,raw=$(`[data-proposedhcp="${id}"]`).value;
        if(raw.trim()==='')throw Error('Enter the proposed handicap.');
        const category=$(`[data-eventgacategory="${id}"]`).value,handicap=Number(raw),rating=teeRatingForDailyHandicap(day,tee,W.event);
        const ga=estimateEventGa(handicap,rating,category,calculateDailyHandicap);
        W.event.gaHandicaps[id]=ga;W.event.gaCategories[id]=category;
        W.event.proposedHandicaps=W.event.proposedHandicaps||{};W.event.proposedHandicaps[id]={day,courseId:W.event['course'+day],tee,handicap,category,ga};
        const input=$(`[data-eventga="${id}"]`);input.value=Math.abs(ga).toFixed(1);$(`[data-eventgaplus="${id}"]`).checked=ga<0;$(`[data-gasigned="${id}"]`).classList.toggle('plus',ga<0);
        status.textContent=`Day ${day}: ${rating.teeColour} tee · ${handicap} hcp · estimated GA ${ga.toFixed(1)}. Calculate Event Handicaps applies this across the event.`;
      }catch(error){status.textContent=error.message;}
    });
    $$('[data-proposedtee],[data-proposedhcp]').forEach(input=>input.onchange=()=>{const id=input.dataset.proposedtee||input.dataset.proposedhcp;delete W.event.gaHandicaps[id];if(W.event.proposedHandicaps)delete W.event.proposedHandicaps[id];$(`[data-eventga="${id}"]`).value='';$(`[data-estimatestatus="${id}"]`).textContent='Proposed handicap changed. Press Set estimated GA again.';});
  }

  function gesCheckEstimates(ids) {
    for(const id of ids){
      if(!player(id)?.noOfficialHandicap)continue;
      const a=W.event.proposedHandicaps?.[id];
      if(!a||String(a.courseId)!==String(W.event['course'+a.day])||!enabledEventTees(W.event,a.day).includes(a.tee)||a.category!==eventGaCategory(id,W.event)||calculateDailyHandicap(eventGaHandicap(id,W.event),teeRatingForDailyHandicap(a.day,a.tee,W.event),a.category)!==a.handicap){
        alert(`Set the proposed tee handicap for ${player(id)?.name || 'this player'} first. Recheck it if the course, tee ratings or category has changed.`);return false;
      }
    }
    return true;
  }
