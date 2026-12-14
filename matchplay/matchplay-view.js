/* Browser-local review of Away's Match Play journey. Uses the real seeded event model. */
(function(){
'use strict';
const M=window.GolfMatchplay,S=window.GolfMatchplaySession;
const esc=x=>String(x??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let parHintObserver=null;
const openDetails=new Map();let renderedDetailsKey=null;
const celebratedEvents=new WeakMap();
const resultsTiming=new WeakMap();
let resultsTimer,openingTimer,finalsRotationTimer;
function matchplayMascots(cssClass, category=ctx.event.matchplay.categories, winners=[]) {
 const categories=category==='both'?['men','women']:[category==='women'?'women':'men'];
 const images=categories.map(group=>{
  const src=group==='women'?'./away-golf-woman-mascot.png':'./away-golf-mascot-mini.png';
  const won=winners.some(winner=>winner.category===group);
  return `<img src="${src}" alt="" data-mascot-category="${group}"${won?' class="mpMascotDeparted"':''}>`;
 }).join('');
 return `<span class="${cssClass}" aria-hidden="true">${images}</span>`;
}
let ctx=null,view={page:'code',grade:'',player:'',hole:null,all:false,board:'cards',boardRound:0,match:''};
const $=id=>ctx.host.querySelector('#'+id);
const button=(id,label,cls='soft')=>`<button id="${id}" class="${cls}">${label}</button>`;
function selected(){const grades=ctx.grades;if(!grades.some(g=>g.id===view.grade))view.grade=grades[0].id;return ctx.event.matchplay.draws[view.grade];}
function persist(){return ctx.save();}
async function attempt(action){try{await action();render();}catch(error){const el=$('mpNotice');if(el)el.textContent=error.message;else alert(error.message);}}
function command(payload,local){return ctx.command?ctx.command(payload):local();}
function playerColour(s,id){const j=M.playerJourney(s,id);return j.players?.indexOf(id)===1?'mpBlue':'mpGreen';}
function start(options){const same=ctx?.event===options.event&&ctx.host===options.host;ctx=options;if(!same)view={page:options.leaderboard?'leaderboard':options.connected?'scoring':'code',grade:options.initialGrade||'',player:options.connected?.playerId||'',hole:null,all:false,board:options.championship?'graph':'cards',boardRound:options.initialRound??(options.championship?3:0),match:''};else if(options.leaderboard)view.page='leaderboard';render();}
function openScorecard(){
 if(ctx?.connected?.role!=='player'||ctx.leaderboard||!['leaderboard','overview'].includes(view.page))return;
 view.grade=ctx.initialGrade||view.grade;
 view.player=ctx.connected.playerId;
 view.page='scoring';
 view.match='';
 view.tv=false;
 render();
}
function shell(s,html){if(renderedDetailsKey!==null)openDetails.set(renderedDetailsKey,new Set([...ctx.host.querySelectorAll('details')].filter(el=>el.open).map(el=>el.querySelector('summary')?.textContent.trim())));const detailsKey=[view.grade,view.player,view.page,view.match].join(':');parHintObserver?.disconnect();parHintObserver=null;ctx.host.innerHTML=`<div class="mpJourney"><div class="mpReviewTools"><strong>${ctx.liveAway?'Golf Event Scorer Match Play':ctx.connected?'Connected development review':'Match Play review · browser-local saves'}</strong><p>${ctx.liveAway?'Shared scoring and results.':ctx.connected?'Sample event shared between your devices.':'This saves on this device only. To score together on separate devices use the connected scoring test.'}</p>${!ctx.connected?'<p><a href="/connected-review">Open connected scoring test on this device</a></p>':''}<div class="mpReviewActions"><label>Grade<select id="mpJourneyGrade">${ctx.grades.map(g=>`<option value="${g.id}" ${g.id===view.grade?'selected':''}>${esc(g.name)}</option>`).join('')}</select></label>${button('mpJoinAgain','Event entry')}${button('mpShowLeaderboard','Leaderboard')}${button('mpBackDraw','Back to draw')}</div></div><div id="mpNotice" role="alert" aria-live="polite"></div>${html}</div>`;const expanded=openDetails.get(detailsKey);for(const el of ctx.host.querySelectorAll('details'))el.open=expanded?.has(el.querySelector('summary')?.textContent.trim())||false;renderedDetailsKey=detailsKey;if(ctx.connected){$('mpJoinAgain').hidden=true;$('mpJourneyGrade').disabled=!ctx.championship;}$('mpJourneyGrade').onchange=e=>{view.grade=e.target.value;view.player='';view.page=ctx.championship||view.page==='leaderboard'?'leaderboard':'names';view.hole=null;render();};$('mpJoinAgain').onclick=()=>{view.page='code';render();};$('mpShowLeaderboard').onclick=()=>{view.page='leaderboard';render();};
 const back=$('mpBackDraw');
 if(ctx.liveAway){
  $('mpShowLeaderboard').hidden=view.page==='leaderboard';
  back.hidden=ctx.connected?.role!=='player'||!!ctx.event.archivedAt||!['leaderboard','overview'].includes(view.page);
  back.textContent='My scorecard';
  back.onclick=openScorecard;
 }else back.onclick=ctx.draw;
}
function handicapFinalTitle(draw,gradeId){
 if(!M.handicapped(draw))return null;
 const category=draw.config.grade?.category||ctx.grades.find(grade=>grade.id===gradeId)?.category;
 if(category==='women')return 'Women’s Final';
 if(category==='men')return 'Men’s Final';
 const division=draw.config.division||'';
 if(/^(women|ladies)\b/i.test(division))return 'Women’s Final';
 if(/^men\b/i.test(division))return 'Men’s Final';
 return 'Final';
}
function matchHeading(draw,round){
 const title=ctx.event.name||draw.config.title;
 const final=round===3&&handicapFinalTitle(draw,view.grade);
 return final?`${title} - ${final}`:S.eventHeading(title,draw.config.division,M.ROUNDS[round]);
}
function header(s,key){const ids=M.opponents(s,key),st=M.matchState(s,key);return `<header class="mpMatchHeader"><small>${esc(matchHeading(s,M.location(key)[0]))}</small><div class="mpPlayers"><b class="mpGreen">${esc(M.getPlayer(s,ids[0])?.name||'Awaiting opponent')}</b><span>vs</span><b class="mpBlue">${esc(M.getPlayer(s,ids[1])?.name||'Awaiting opponent')}</b></div><strong>${esc(st.text)}</strong><p>${st.played||0} holes played · Scheduled ${M.scheduledHoles(s,key)}</p></header>`;}
function phone(s,html){
 return `<div class="mpPhone"><div class="mpPhoneBrand"><div>GOLF EVENT SCORER<br><b>Club Match Play</b></div>${matchplayMascots('mpPhoneMascots')}</div>${html}</div>`;
}
function testSwitch(s,key){if(ctx.connected)return ''; const ids=M.opponents(s,key);return `<div class="mpReviewSwitch"><span>Test the other player’s view:</span>${ids.map(id=>`<button data-mp-switch="${id}" class="soft">${esc(M.getPlayer(s,id)?.name)}</button>`).join('')}</div>`;}
function bindSwitch(){ctx.host.querySelectorAll('[data-mp-switch]').forEach(b=>b.onclick=()=>{view.player=b.dataset.mpSwitch;view.page='welcome';view.hole=null;render();});}
function render(){ctx.host.querySelector('.mpWinnerShot')?.stopWinnerShot?.();clearTimeout(resultsTimer);clearTimeout(openingTimer);clearTimeout(finalsRotationTimer);const s=selected();if(!s)return;const player=M.getPlayer(s,view.player),j=player?M.playerJourney(s,player.id):null;
 if(view.page==='code'){shell(s,phone(s,`<section class="mpPhoneBody"><h2>Join Match Play</h2><p>One event code covers all playoff rounds.</p><label>Event code<input id="mpEntryCode" maxlength="6" placeholder="${esc(ctx.event.matchplay.reviewCode)}" autocomplete="off"></label>${button('mpFindEvent','Find my event','primary')}<p class="hint">Review code: <b>${esc(ctx.event.matchplay.reviewCode)}</b></p></section>`));$('mpFindEvent').onclick=()=>attempt(()=>{if($('mpEntryCode').value.trim().toUpperCase()!==ctx.event.matchplay.reviewCode)throw Error('That code does not match this review event.');view.page='names';});return;}
 if(view.page==='names'){shell(s,phone(s,`<section class="mpPhoneBody"><h2>${esc(ctx.event.name)}</h2><h3>Select your name</h3><p class="hint">Player identity is simulated for this review.</p><div class="mpNameList">${s.seats.map(id=>{const p=M.getPlayer(s,id);return `<button data-mp-name="${id}" class="soft">${esc(M.playerLabel(s,id))}</button>`;}).join('')}</div></section>`));ctx.host.querySelectorAll('[data-mp-name]').forEach(b=>b.onclick=()=>{view.player=b.dataset.mpName;view.page='welcome';view.hole=null;render();});return;}
 if(view.page==='leaderboard'){renderBoard(s);return;}
 if(view.page==='overview'||view.page==='resultOverview'){renderOverview(s,view.match||j?.key);return;}
 if(!player){view.page='names';render();return;}
 if(['eliminated','champion'].includes(j.status)||j.lastWin&&view.page==='welcome'&&!s.matches[j.key]?.acknowledgements?.[player.id]){renderFinish(s,player,j);return;}
 if(j.status==='waiting'||!j.key){shell(s,phone(s,`<section class="mpPhoneBody"><h2>${esc(player.name.split(' ')[0])}, your next match is being arranged</h2><p>You have progressed to the ${esc(j.roundName)}. Your opponent will appear when the preceding result is confirmed.</p>${button('mpWaitingBoard','View leaderboard','primary')}</section>`));$('mpWaitingBoard').onclick=()=>{view.page='leaderboard';render();};return;}
 if(j.status==='confirmation'&&view.page!=='corrections'&&(view.page==='confirmation'||!ctx.connected||M.matchState(s,j.key).ready)){renderConfirmation(s,player,j);return;}
 if(view.page==='welcome'||!s.matches[j.key].acknowledgements?.[player.id]||s.matches[j.key].rulesAcknowledged?.[player.id]!==2){renderWelcome(s,player,j);return;}
 renderScoring(s,player,j);
}
function preferredLieNotice(key){
 const text=ctx.preferredLie?.(M.location(key)[0]);
 return text?`<p><b>${esc(text)}</b></p>`:'';
}
function renderWelcome(s,player,j){const w=S.welcome(M,s,player.id,j.key),handicap=M.handicapped(s),colour=playerColour(s,player.id),otherColour=colour==='mpGreen'?'mpBlue':'mpGreen';const description=!handicap?'This is a scratch match. Handicap strokes do not apply.':w.allowance?`You have ${w.allowance} handicap stroke${w.allowance===1?'':'s'} for this match. Your handicap holes will be highlighted during scoring.`:w.opponentAllowance?`Your opponent has ${w.opponentAllowance} handicap stroke${w.opponentAllowance===1?'':'s'} for this match. You play off 0. ${w.possessive} handicap holes will be highlighted during scoring.`:'You both play off 0 for this match.';const ids=M.opponents(s,j.key),h=M.matchHandicaps(s,j.key);shell(s,phone(s,`<section class="mpPhoneBody"><div class="mpWelcomeHeading"><h2>Welcome to the Play-offs</h2><h3>${esc(matchHeading(s,w.round))}</h3></div><p class="${colour}"><b>${esc(player.name)}${handicap?' · Hcp '+M.formatHcp(w.playing):''}</b></p><p>You are scheduled to tee off at <b>${esc(w.time)}</b> on <b>${esc(w.date.split('-').reverse().join('/'))}</b> from the <b>${esc(w.tee)}</b> starting at <b>course hole ${M.courseHole(s,1,j.key)}</b> at <b>${esc(w.course)}</b>.</p>${s.config.teeSchedule&&s.config.secondTimes[w.round]? `<p>Second 18 tee time <b>${esc(M.teeTime(s,w.round,M.location(j.key)[1],true))}</b>.</p>`:''}<p>Opponent: <b class="${otherColour}">${esc(w.opponent.name)}${handicap?' · Hcp '+M.formatHcp(w.opponentPlaying):''}</b>.</p><div class="mpAllowanceCard"><div class="mpPlayers">${ids.map((id,i)=>`<div class="${i?'mpBlue':'mpGreen'}"><b>${esc(M.getPlayer(s,id).name)}</b><br>${handicap?`Hcp ${M.formatHcp(h.playing[i])}<br><b>${'Playing off '+h.allowances[i]}</b>`:'Scratch'}</div>`).join('')}</div>${handicap?'<p class="mpAllowanceHint">Handicap holes will be highlighted during scoring</p>':''}</div>${preferredLieNotice(j.key)}<details class="mpStandingRules"><summary>Read before you start</summary><h3>Using this App</h3><ul>${S.USING_APP.map(rule=>`<li>${esc(rule).replace('Got it','<b class="mpActionText">Got it</b>')}</li>`).join('')}</ul><h3>Scoring rules</h3><ul>${S.standingRules().map(rule=>`<li>${esc(rule)}</li>`).join('')}</ul></details>${button('mpGotIt','Got it — open my scoring','primary')}</section>`)+testSwitch(s,j.key));$('mpGotIt').onclick=()=>attempt(async()=>{await command({operation:'acknowledge',key:j.key},()=>S.acknowledge(M,s,player.id,j.key,persist));view.page='scoring';view.hole=null;});bindSwitch();}
function enableScoringSwipe(){const host=ctx.host.querySelector('.mpPhone');if(!host)return;let start=null;
 host.addEventListener('touchstart',event=>{start=null;if(event.touches.length!==1||event.target.closest('button,input,select,textarea,a,[contenteditable],details,summary'))return;start={x:event.touches[0].clientX,y:event.touches[0].clientY};},{passive:true});
 host.addEventListener('touchmove',event=>{if(event.touches.length!==1)start=null;},{passive:true});
 host.addEventListener('touchcancel',()=>{start=null;},{passive:true});
 host.addEventListener('touchend',event=>{const from=start;start=null;const touch=event.changedTouches[0];if(S.isAdvanceSwipe(from,touch?{x:touch.clientX,y:touch.clientY}:null))$('mpNext')?.click();},{passive:true});
}
function fitParReminder(){
 const el=ctx.host.querySelector('.mpParHint');if(!el)return;
 let lastWidth=-1;
 const fit=()=>{const width=el.clientWidth;if(!width||width===lastWidth)return;lastWidth=width;el.style.fontSize='18px';const natural=el.scrollWidth;el.style.fontSize=(Math.floor(Math.min(18,18*(width-2)/natural)*10)/10)+'px';};
 fit();if(typeof ResizeObserver!=='undefined'){parHintObserver=new ResizeObserver(fit);parHintObserver.observe(el);}
}
function secondRoundWindow(rows,current){
 for(let start=19;start<=current;start++){
  let line=1,used=0,end=start-1;
  for(let hole=start;hole<=36;hole++){
   const width=S.holeCheck(rows[hole])==='agreed'?2:3;
   if(used+width>18){line++;used=0;}
   if(line>2)break;
   used+=width;end=hole;
  }
  if(end>=current)return {start,end};
 }
}
function scoringHoleStrip(s,key,current,turn=M.turnStatus(s,key)){
 const st=M.matchState(s,key),scheduled=M.scheduledHoles(s,key),rows=s.matches[key].holes;
 const side=M.opponents(s,key)[0]===view.player?'a':'b';
 const deviceNext=ctx.connected?M.deviceNextHole(s,key,side):0;
 const firstExtra=rows[scheduled+1];
 const scoredExtra=firstExtra?.concededTo||S.holeCheck(firstExtra)==='agreed'||
   (side==='a'?firstExtra?.selfA!=null&&firstExtra.markerB!=null:firstExtra?.selfB!=null&&firstExtra.markerA!=null);
 const secondRound=scheduled===36&&current>18&&current<=36&&turn.open;
 const {start,end}=secondRound?secondRoundWindow(rows,current):scheduled===36&&current<=18?{start:1,end:18}:{
  start:current>scheduled&&(scoredExtra||scheduled===36)?scheduled+1:1,
  end:Math.max(scheduled,current,st.played||0,deviceNext-1)
 };
 const issues=Object.keys(rows).map(Number).filter(hole=>S.holeCheck(rows[hole])==='disagreement');
 const earlierIssues=issues.filter(hole=>hole<start||hole>end);
 const holes=Array.from({length:end-start+1},(_,i)=>{
  const hole=start+i,state=S.holeCheck(rows[hole]),label=state==='unplayed'&&hole===current?'current':state;
  const holeLabel=secondRound&&state==='agreed'?String(hole):hole>18?hole+'/'+M.courseHole(s,hole,key):String(hole);
  return `<button class="mpHoleFlag ${label} ${hole===current?'selected':''}" data-mp-hole="${hole}" ${(turn.locked&&hole<=18||hole>Math.min(st.winnerId?st.played:Infinity,Math.max(current,st.nextHole,deviceNext)))?'disabled':''} aria-label="Match hole ${hole}: ${label}" ${hole===current?'aria-current="step"':''}><b>${holeLabel}</b><small>${state==='disagreement'?'!':state==='agreed'?'✓':state==='waiting'?'·':''}</small></button>`;
 }).join('');
 return `<div role="navigation" class="mpScoringTracker" aria-label="Match hole checks"><div class="mpTrackerKey"><span class="mpGreen">● Agreed</span><span class="mpRed">● Check</span><span class="mpBlue">● Current</span><span>● Awaiting check</span></div><div class="mpTrackerGrid${secondRound?' mpTrackerSecondRound':end>18?' mpTrackerGridDual':''}">${holes}</div>${issues.length?`<p class="mpTrackerAlert" role="alert">Check hole${issues.length>1?'s':''} ${issues.join(', ')}. The entries disagree.</p>`:''}${earlierIssues.map(hole=>`<button class="soft mpReviewHole" data-mp-hole="${hole}">Review hole ${hole}</button>`).join('')}</div>`;
}
function renderTurn(s,player,j,side,turn){
 const checked=turn.confirmed.includes(side);
 const status=checked?'Waiting for the other player to confirm.':
  turn.ready?'Both players must confirm before the second round opens.':'Check the red holes and complete any missing entries before confirming.';
 shell(s,phone(s,header(s,j.key)+scoringHoleStrip(s,j.key,18,turn)+`<section class="mpPhoneBody">
  <h2>Confirm the first 18 holes</h2>
  ${turn.ready?`<p><b>${esc(turn.position)}</b> after 18 holes</p>`:''}
  <p>${status}</p>
  ${button('mpConfirmTurn',checked?'First 18 confirmed':'Confirm first 18','primary')}
 </section>`)+testSwitch(s,j.key));
 $('mpConfirmTurn').disabled=checked||!turn.ready||!!ctx.pending?.();
 $('mpConfirmTurn').onclick=()=>attempt(async()=>{
  await command({operation:'confirm_turn',key:j.key,basis:turn.basis},
   ()=>S.transaction(s,()=>M.confirmTurn(s,j.key,side,turn.basis),persist));
 });
 ctx.host.querySelectorAll('[data-mp-hole]').forEach(el=>el.onclick=()=>{view.hole=Number(el.dataset.mpHole);render();});
 bindSwitch();
}
function renderScoring(s,player,j){const key=j.key,st=M.matchState(s,key),side=j.players[0]===player.id?'a':'b',turn=M.turnStatus(s,key);
 const nextHole=ctx.connected?M.deviceNextHole(s,key,side):st.nextHole;
 const decidingHole=st.winnerId?st.played:Infinity;
 const hole=Math.min(decidingHole,Math.max(turn.locked?19:1,view.hole||nextHole));
 if(ctx.matchConcessionPending?.(key)){
  shell(s,phone(s,header(s,key)+'<section class="mpPhoneBody"><h2>You conceded the match</h2><p>Saved on this device. The result will update when the entry syncs.</p></section>'));
  return;
 }
 if(turn.required&&!turn.open&&hole>18){view.hole=19;renderTurn(s,player,j,side,turn);return;}
 const returnToTurn=turn.required&&!turn.open&&nextHole>18;
 const waitingRow=s.matches[key].holes[hole]||{},waitingOwn=side==='a'?waitingRow.selfA:waitingRow.selfB,waitingMarked=side==='a'?waitingRow.markerB:waitingRow.markerA;
 const nav=!ctx.connected&&view.advance?.key===key&&view.advance.hole===hole?S.navigationStatus(M,s,key,hole,waitingOwn,waitingMarked,ctx.pending?.()||0):null;
 if(nav?.ready){view.advance=null;view.hole=hole+1;renderScoring(s,player,j);return;}
 const otherConcessions=Object.entries(s.matches[key].holes).filter(([number,row])=>Number(number)!==hole&&row.pendingConcession&&row.pendingConcession.recordedBy!==side);
 const info=S.holeInfo(M,s,key,hole),row=s.matches[key].holes[hole]||{},own=side==='a'?row.selfA:row.selfB,marked=side==='a'?row.markerB:row.markerA,conceded=!!row.concededTo,pending=row.pendingConcession,blocked=conceded||!!pending,concededTo=row.concededTo||pending?.to;view.hole=hole;
 const concedingName=blocked?esc(M.getPlayer(s,j.players[concededTo==='a'?1:0]).name):'';
 const concessionNotice=pending
   ? pending.recordedBy===side
     ? `You have conceded Hole ${hole}. Play can continue.`
     : `${concedingName} has conceded Hole ${hole}. Please acknowledge the concession and continue play.`
   : `${concedingName} conceded Hole ${hole}. ${ctx.connected?'Saved to shared event':'Saved on this device'} — no scores are required.`;
 const cells=[
  {label:'Marking',id:j.players[side==='a'?1:0],value:marked,kind:'marked',strokes:info.strokes[side==='a'?1:0]},
  {label:'Your score',id:player.id,value:own,kind:'own',strokes:info.strokes[side==='a'?0:1]}
 ];shell(s,phone(s,header(s,key)+scoringHoleStrip(s,key,hole,turn)+`<section class="mpPhoneBody">${view.page==='corrections'&&st.winnerId?button('mpBackToResult','Back to match result'):''}${returnToTurn?button('mpReturnToTurn','Review first 18 confirmation'):''}${otherConcessions.map(([number])=>`<p><button class="soft" data-mp-hole="${number}">Acknowledge concession on hole ${S.matchHoleLabel(M,s,Number(number))}</button></p>`).join('')}<h2 class="mpHoleTitle"><span>Hole ${info.course}${M.handicapped(s)?` <small>(index ${info.index})</small>`:''}</span><span>Par ${info.par}</span><span aria-label="${info.metres==null?'Distance unavailable':info.metres+' metres'}">${info.metres==null?'—':info.metres} m</span></h2>${info.dual?`<p class="mpMatchHoleNote"><b>Match Hole ${hole}</b></p>`:''}${cells.map(c=>`<div class="mpEntry ${playerColour(s,c.id)}"><h3>${c.label} · ${esc(M.getPlayer(s,c.id).name)}${c.strokes>0?` <small>(Strokes ${c.strokes})</small>`:''}</h3><div class="mpScoreLine"><div class="mpScoreControl"><button ${blocked?'disabled':''} data-mp-step="${c.kind}" data-delta="-1" aria-label="Decrease ${c.label}">−</button><button ${blocked?'disabled':''} data-mp-par="${c.kind}" class="mpScoreValue ${c.value==null?'mpUnset':''}" aria-label="${c.value==null?'Record par '+info.par:c.label+' '+c.value}">${blocked?'—':c.value??info.par}</button><button ${blocked?'disabled':''} data-mp-step="${c.kind}" data-delta="1" aria-label="Increase ${c.label}">+</button></div></div>${c.kind==='marked'&&pending&&pending.recordedBy!==side?button('mpConfirmConcession','Acknowledge concession','primary mpConfirmConcession'):''}</div>`).join('')}<div class="mpHoleNav">${button('mpPrevious','Previous')}${blocked?'':`<button id="mpConcedeHole" class="mpHoleConcede ${playerColour(s,player.id)}" ${S.canConcedeHole(row,side)?'':'disabled'}>Concede Hole</button>`}${button('mpNext',nav?'Waiting…':'Next Hole')}</div><div class="mpMatchActions">${button('mpConcedeMatch','Concede this match','soft mpConcedeAction')}${button('mpOpenOverview','Match Overview')}</div><p class="hint ${!blocked&&(own==null||marked==null)?'mpParHint':''}">${blocked?concessionNotice:own==null||marked==null?'The '+info.par+' is par for the hole. Tap it to record par or use − / +.':ctx.connected?(ctx.pending?.()?(ctx.connectionStatus?.()==='conflict'?'This entry needs attention. Use Compare entry above.':ctx.connectionStatus?.()==='pending'?'Your entry is on this device. Waiting for connection.':'Saving your entry…'):'Saved to shared event.'):'Saved on this device.'}</p><details><summary>Scoring reminders</summary>${preferredLieNotice(key)}<ul>${S.standingRules().map(rule=>`<li>${esc(rule)}</li>`).join('')}</ul></details><dialog id="mpConcedeHoleDialog" class="mpConcedeDialog" aria-labelledby="mpConcedeHoleTitle"><h2 id="mpConcedeHoleTitle">Are You Sure?</h2><p>You are giving up this hole. Once confirmed the concession cannot be retracted and will be recorded as a loss of hole.</p><div class="mpMatchActions">${button('mpCancelHole','Keep playing')}${button('mpFinalHole','Confirm concession','primary')}</div></dialog><dialog id="mpConcedeDialog" class="mpConcedeDialog" aria-labelledby="mpConcedeTitle"><h2 id="mpConcedeTitle">Are You Sure</h2><p>You are giving up your own match. Once the concede button is pressed it cannot be withdrawn. Your Marker does not have to confirm the concession for the concession to stand.</p><div class="mpMatchActions">${button('mpCancelConcede','Keep playing')}${button('mpFinalConcede','Concede match','primary')}</div><p id="mpConcedeError" role="alert"></p></dialog></section>`)+testSwitch(s,key));
 const write=(kind,value)=>attempt(async()=>{await command({operation:'score',key,hole,kind,value},()=>S.enter(M,s,player.id,key,hole,kind==='own'?value:own,kind==='marked'?value:marked,persist));});ctx.host.querySelectorAll('[data-mp-step]').forEach(b=>b.onclick=()=>{const value=b.dataset.mpStep==='own'?own:marked;write(b.dataset.mpStep,Math.min(30,Math.max(1,(value??info.par)+Number(b.dataset.delta))));});ctx.host.querySelectorAll('[data-mp-par]').forEach(b=>b.onclick=()=>{if((b.dataset.mpPar==='own'?own:marked)==null)write(b.dataset.mpPar,info.par);});const holeDialog=$('mpConcedeHoleDialog'),holePrompt=key+':'+hole;
 if($('mpConcedeHole'))$('mpConcedeHole').onclick=()=>{view.holeConcedePrompt=holePrompt;holeDialog.showModal();};
 $('mpCancelHole').onclick=()=>{view.holeConcedePrompt=null;holeDialog.close();};
 holeDialog.oncancel=()=>{view.holeConcedePrompt=null;};
 $('mpFinalHole').onclick=()=>attempt(async()=>{
  view.holeConcedePrompt=null;holeDialog.close();
  await command({operation:'concede_hole',key,hole,by:side},()=>S.requestConcession(M,s,player.id,key,hole,side,persist));
 });
 if(view.holeConcedePrompt===holePrompt&&S.canConcedeHole(row,side))holeDialog.showModal();
 if($('mpConfirmConcession'))$('mpConfirmConcession').onclick=()=>attempt(async()=>{await command({operation:'confirm_concession',key,hole},()=>S.confirmConcession(M,s,player.id,key,hole,persist));});if($('mpReturnToTurn'))$('mpReturnToTurn').onclick=()=>{view.hole=19;render();};$('mpPrevious').disabled=hole<=(turn.locked?19:1);$('mpPrevious').onclick=()=>{view.advance=null;view.hole=Math.max(turn.locked?19:1,hole-1);render();};const backToResult=$('mpBackToResult');
 if(backToResult)backToResult.onclick=()=>{view.page='confirmation';view.hole=null;view.advance=null;render();};
 $('mpNext').disabled=!!nav||hole>=decidingHole;$('mpNext').onclick=()=>attempt(()=>{const next=ctx.connected||blocked?{ready:blocked||own!=null&&marked!=null,missing:!blocked&&(own==null||marked==null),message:'Enter both scores before moving on.'}:S.navigationStatus(M,s,key,hole,own,marked,ctx.pending?.()||0);if(next.missing)throw Error(next.message);if(next.ready){view.advance=null;view.hole=hole+1;}else view.advance={key,hole};});if(nav)$('mpNotice').textContent=nav.message;$('mpOpenOverview').onclick=()=>{view.match=key;view.page='overview';render();};const dialog=$('mpConcedeDialog');$('mpConcedeMatch').onclick=()=>{view.concedePrompt=key;dialog.showModal();};$('mpCancelConcede').onclick=()=>{view.concedePrompt=null;dialog.close();};dialog.oncancel=()=>{view.concedePrompt=null;};$('mpFinalConcede').onclick=async()=>{try{$('mpFinalConcede').disabled=true;await command({operation:'concede_match',key},()=>S.transaction(s,()=>M.concedeMatch(s,key,side),persist));view.concedePrompt=null;render();}catch(error){const message=$('mpConcedeError');if(message)message.textContent=error.message;const final=$('mpFinalConcede');if(final)final.disabled=false;}};if(view.concedePrompt===key)dialog.showModal();ctx.host.querySelectorAll('[data-mp-hole]').forEach(el=>el.onclick=()=>{view.advance=null;view.hole=Number(el.dataset.mpHole);render();});bindSwitch();fitParReminder();enableScoringSwipe();}
function renderConfirmation(s,player,j){const st=M.matchState(s,j.key),side=j.players[0]===player.id?'a':'b',checked=s.matches[j.key].checks[side];shell(s,phone(s,header(s,j.key)+`<section class="mpPhoneBody"><h2>Confirm the match result</h2><p>${esc(M.getPlayer(s,st.winnerId)?.name)} · <b>${esc(st.text)}</b></p><p>${st.issues?'Scores disagree. Review the marked scores before confirming.':st.waiting?'Both players must enter and check every score before confirming. Use Correct my entries to complete missing checks.':'Confirm all displayed hole scores and the final result. Both opponents must confirm before the winner progresses.'}</p>${button('mpConfirmResult',checked?'Confirmed — waiting for opponent':'Confirm agreed result','primary')}${button('mpConfirmOverview','Review holes')}${st.issues||st.waiting?button('mpCorrectScores','Correct my entries'):''}<p id="mpConfirmHelp">${ctx.pending?.()?(ctx.connectionStatus?.()==='conflict'?'Use Compare entry above to resolve the unsent entry before confirming.':'Wait for your entries to sync before confirming.'):''}</p></section>`)+testSwitch(s,j.key));$('mpConfirmResult').disabled=checked||!!st.issues||!!st.waiting||!!ctx.pending?.();$('mpConfirmResult').onclick=()=>attempt(async()=>{await command({operation:'confirm_result',key:j.key},()=>S.confirm(M,s,player.id,j.key,persist));view.page='welcome';view.hole=null;});if($('mpCorrectScores'))$('mpCorrectScores').onclick=()=>{
 const rows=s.matches[j.key].holes;
 view.hole=Object.keys(rows).map(Number).sort((a,b)=>a-b).find(hole=>{
  const check=S.holeCheck(rows[hole]);
  return check==='disagreement'||check==='waiting';
 })||1;
 view.page='corrections';view.advance=null;render();
 };$('mpConfirmOverview').onclick=()=>{view.match=j.key;view.all=true;view.page='resultOverview';render();};bindSwitch();}
function renderFinish(s,player,j){const first=player.name.split(' ')[0],lost=j.status==='eliminated',champion=j.status==='champion';shell(s,phone(s,`<section class="mpPhoneBody"><small>Confirmed match result</small><h2>${esc(first)}, ${lost?'bad luck on losing this match':champion?'well done on winning the event':'well done on winning this round'}</h2><p>${lost?'Congratulations on getting this far. Your name has been eliminated from future rounds but you can join the event as a spectator.':champion?'Your name is on the leaderboard as the event winner.':`Your name has been put on the leaderboard as progressing to the ${esc(j.lastWin.nextRound)}.`}</p>${button('mpFinishBoard',lost?'Continue as a spectator':'View the leaderboard','primary')}${!lost&&!champion?button('mpNextWelcome','View next round'):''}</section>`));$('mpFinishBoard').onclick=()=>{view.page='leaderboard';render();};if($('mpNextWelcome'))$('mpNextWelcome').onclick=()=>{view.page='nextwelcome';if(j.key&&j.players?.every(Boolean))renderWelcome(s,player,j);else{view.page='scoring';render();}};}
function chartMatch(s,key,m,winner=null,showSquareHistory=false,gradeId=view.grade,heading=`Match No ${m+1}`,tv=false){
 const st=M.matchState(s,key),ids=M.opponents(s,key),scheduled=M.scheduledHoles(s,key),
  win=tv?S.tvGraphWindow(st,scheduled):S.graphWindow(st,scheduled),unit=9;
 const holeLabel=hole=>tv&&hole>scheduled?'Playoff hole '+(hole-scheduled):'Hole '+hole;
 const disputed=!!win.turn&&S.checkpointDisputed(st.rows,win.turn.hole);
 const shown=[...(win.turn?[{...win.turn,carry:true}]:[]),...win.rows];
 const top=Math.max(1,...shown.map(row=>Math.max(0,row.lead))),bottom=Math.max(1,...shown.map(row=>Math.max(0,-row.lead)));
 const axis=top*unit+12,height=(top+bottom)*unit+24,total=win.labels?.length||(win.turn?10:9),width=1000,step=width/total;
 const bars=shown.filter(row=>row.lead!==0||row.carry&&disputed).map(row=>{
  const disputedTurn=row.carry&&disputed;
  const size=disputedTurn?8:Math.abs(row.lead)*unit;
  const column=row.carry?0:row.hole-win.start+(win.turn?1:0);
  const y=disputedTurn?axis-size/2:row.lead>0?axis-size:axis;
  const fill=disputedTurn||!row.carry&&row.issue?'#b52c35':!row.carry&&row.waiting?'#b77a10':row.lead>0?'#16744c':'#236eaa';
  return `<rect x="${column*step+step*.2}" y="${y}" width="${step*.6}" height="${size}" fill="${fill}"><title>${row.carry?'after '+row.hole+' holes':holeLabel(row.hole)}: ${disputedTurn?'TBC — score disagreement':esc(row.text)}${row.issue?' — disagreement':row.waiting?' — awaiting check':''}</title></rect>`;
 }).join('');
 const milestone=win.turn?S.milestoneStyle(win.turn.lead,disputed):null;
 const turnPosition=`left:${50/total}%;top:${axis/height*100}%`;
 const turnSquare=showSquareHistory&&win.turn&&!disputed&&win.turn.lead===0
  ? `<strong class="mpGraphSquare mpGraphSquareHistory mpTVTurnSquare" style="${turnPosition}">A/S<small>after ${win.turn.hole} holes</small></strong>`:'';
 const turnLeader=showSquareHistory&&win.turn&&!disputed&&win.turn.lead!==0
  ? M.getPlayer(s,ids[win.turn.lead>0?0:1])?.name:'';
 const squareHistory=win.rows.filter(row=>row.lead===0).map(row=>{
  const position=(row.hole-win.start+(win.turn?1:0)+.5)/total*100;
  const status=row.issue?' mpGraphSquareDisputed':row.waiting?' mpGraphSquareWaiting':'';
  const label=`${holeLabel(row.hole)}: all square${row.issue?' — score disagreement':row.waiting?' — awaiting check':''}`;
  return `<strong class="mpGraphSquare mpGraphSquareHistory mpGraphHoleSquare${status}" title="${label}" style="left:${position}%;top:${axis/height*100}%">A/S</strong>`;
 }).join('');
 const decidingHole=st.ready&&!st.issues&&st.winnerId&&!s.matches[key].concession&&
   (!s.matches[key].result||s.matches[key].result.type==='played')
   ? win.rows.find(row=>row.hole===st.played&&row.lead!==0) : null;
 const winnerFirstName=winner?M.getPlayer(s,st.winnerId)?.name.trim().split(/\s+/)[0]:'';
 const greatWin=winnerFirstName?`<span class="mpTVGreatWin">Great WIN ${esc(winnerFirstName)}</span>`:'';
 const mascot=winner?matchplayMascots('mpTVMascot',winner.category):'';
 const winMark=decidingHole?graphMarker(decidingHole):'';
 const mascotWithoutBar=winner&&!decidingHole?`<div class="mpWinnerAtResult" data-mascot-result="${esc(gradeId)}">${greatWin}${mascot}</div>`:'';
 function graphMarker(row){
  const column=row.hole-win.start+(win.turn?1:0);
  const barTop=axis-Math.max(0,row.lead)*unit;
  const colour=st.winnerId===ids[0]?'mpGreen':'mpBlue';
  const position=`left:${(column+.5)/total*100}%;top:${barTop/height*100}%`;
  return `<strong class="mpGraphWin ${colour}" style="${position}"><span class="mpGraphWinShort">WIN!</span>${greatWin}</strong>${winner?`<span class="mpWinnerOnBar" data-mascot-result="${esc(gradeId)}" style="${position}">${mascot}</span>`:''}`;
 }
 const winnerPlayer=M.getPlayer(s,st.winnerId);
 const leaderSide=winnerPlayer?ids.indexOf(winnerPlayer.id):st.issues? -1:st.leader==='a'?0:st.leader==='b'?1:-1;
 const leader=M.getPlayer(s,ids[leaderSide]);
 const colour=leaderSide===0?'mpGreen':leaderSide===1?'mpBlue':'';
 const tied=!winnerPlayer&&!st.issues&&leaderSide<0;
 const progress=winnerPlayer?`${winnerPlayer.name} ${st.text}`:tv&&leader?`${leader.name} is ${Math.abs(st.lead)} up`:tv&&tied?'A/s':S.progressLabel(st);
 const resultStatus=winnerPlayer?S.resultConfirmation(M,s,key):'';
 const detail=resultStatus||(tv&&st.played>0&&!winnerPlayer&&!st.issues?`After ${st.played}`:'');
 const confirmed=tv&&st.accepted;
 const besidePlot=tv&&!confirmed&&leaderSide!==0;
 const result=`<b class="mpGraphResult ${colour}${confirmed?' mpGraphConfirmed':besidePlot?' mpGraphResultBeside'+(leaderSide===1?' mpGraphResultBelow':' mpGraphResultOnAxis'):''}"${besidePlot&&leaderSide!==1?` style="--mp-result-axis:${axis/height*100}%"`:''}><span>${esc(progress)}</span>${confirmed?`<span class="mpConfirmedStatus"> – ${esc(detail)}</span>`:detail?`<small>${esc(detail)}</small>`:''}</b>`;
 const labels=win.labels||[...(win.turn?['after '+win.turn.hole+' holes']:[]),...Array.from({length:9},(_,i)=>String(win.start+i))];
 const range=tv?`${labels[0]}–${labels.at(-1)}`:`${win.playoff?'Playoff · ':''}Holes ${win.start}–${win.end}`;
 return `<article class="mpGraphMatch">${mascotWithoutBar}<h3 class="mpGraphMatchNo">${esc(heading)}</h3><div class="mpGraphCaption"><b class="mpGreen">${esc(M.getPlayer(s,ids[0])?.name||'Awaiting opponent')}</b>${besidePlot?'':result}</div><div class="mpGraphCanvas" style="--mp-hole-columns:${total}"><svg role="img" aria-label="Match ${m+1}: ${esc(S.progressLabel(st))}. ${holeLabel(win.start)} to ${holeLabel(win.end)}. Green leads above the line. Blue leads below." viewBox="0 0 ${width} ${height}" style="--graph-height:${height}px;height:${height}px" preserveAspectRatio="none">${win.turn?`<rect x="0" y="0" width="${step}" height="${height}" fill="${milestone.fill}"/>`:""}<line class="mpGraphAxis" x1="0" y1="${axis}" x2="1000" y2="${axis}" stroke="#465c64" stroke-width="2"/>${Array.from({length:total},(_,i)=>`<line x1="${(i+.5)*step}" x2="${(i+.5)*step}" y1="${axis-3}" y2="${axis+3}" stroke="#84939a"/>`).join('')}${bars}</svg>${squareHistory}${turnSquare}${winMark}${besidePlot?result:''}</div><div class="mpGraphHoleLabels" style="grid-template-columns:repeat(${total},1fr)">${labels.map((label,i)=>`<span class="${win.turn&&i===0?`mpMilestoneLabel mpMilestone-${milestone.colour}${turnSquare?' mpTVTurnLabelSquare':''}`:''}">${win.turn&&i===0?`<b>${turnLeader?`<span class="mpTVTurnLeader">${esc(turnLeader)} </span>`:''}${milestone.label}</b>`:''}${label}</span>`).join('')}</div><div class="mpGraphFooter"><b class="mpBlue">${esc(M.getPlayer(s,ids[1])?.name||'Awaiting opponent')}</b><span>${range}</span><button data-mp-overview="${key}" data-grade="${gradeId}" class="soft">Match Overview</button></div></article>`;
}
const sampleTVPhoto='./assets/oatlands-sixth-hole.jpg';
const finalTVPhoto='./assets/oatlands-sixth-hole-tv.jpg';
function tvArtwork(useSample=false){
 const saved=ctx.event.matchplay.tvArtwork;
 return saved||{mode:window.AWAY_REVIEW_BUILD||useSample?'sample':'off',image:''};
}
async function prepareTVArtwork(file,mode){
 if(!['image/jpeg','image/png','image/webp'].includes(file.type)) throw Error('Choose a JPG, PNG or WebP image.');
 const bitmap=await createImageBitmap(file);
 try {
  const scale=Math.min(1,1200/bitmap.width,500/bitmap.height);
  const canvas=document.createElement('canvas');
  canvas.width=Math.max(1,Math.round(bitmap.width*scale));
  canvas.height=Math.max(1,Math.round(bitmap.height*scale));
  const drawing=canvas.getContext('2d');
  drawing.fillStyle='#fff';
  drawing.fillRect(0,0,canvas.width,canvas.height);
  drawing.drawImage(bitmap,0,0,canvas.width,canvas.height);
  const image=canvas.toDataURL('image/jpeg',mode==='sponsor'?.84:.8);
  if(image.length>220000) return canvas.toDataURL('image/jpeg',.65);
  return image;
 } finally { bitmap.close(); }
}
function bindTVArtwork(){
 const dialog=$('mpTVArtworkDialog'),mode=$('mpTVArtworkMode'),file=$('mpTVArtworkFile');
 $('mpTVArtwork').onclick=()=>dialog.showModal();
 mode.onchange=()=>{file.parentElement.hidden=!['photo','sponsor'].includes(mode.value);};
 mode.onchange();
 $('mpCancelTVArtwork').onclick=()=>dialog.close();
 $('mpSaveTVArtwork').onclick=async()=>{
  const status=$('mpTVArtworkStatus'),save=$('mpSaveTVArtwork'),event=ctx.event;
  const previous=event.matchplay.tvArtwork,choice=mode.value;
  save.disabled=true;
  try {
   let image='';
   if(['photo','sponsor'].includes(choice)){
    if(file.files[0]) {
     try { image=await prepareTVArtwork(file.files[0],choice); }
     catch { throw Error('Choose a valid JPG, PNG or WebP image.'); }
    } else if(previous?.mode===choice) image=previous.image;
    if(!image) throw Error('Choose an image to show on the TV.');
   }
   if(ctx.event!==event||!dialog.open) return;
   if(!ctx.saveTVArtwork({mode:choice,image})) throw Error('The TV artwork could not be saved on this device.');
   dialog.close();
   render();
  } catch(error){status.textContent=error.message;}
  finally{save.disabled=false;}
 };
}
function finalCelebration(grades,shownGradeIds,principalOnly){
 if(ctx.event.awardedResults?.finishedAt||ctx.event.pastEventReadOnly) return null;
 const key=M.keyFor(M.ROUNDS.length-1,0);
 const categories=new Set(),headliners=new Set();
 const confirmed=[];
 for(const grade of grades){
  const draw=ctx.event.matchplay.draws[grade.id];
  const category=grade.category||grade.id.split('-')[0];
  const firstInCategory=!categories.has(category);
  categories.add(category);
  const shown=shownGradeIds.includes(grade.id);
  if(shown&&(!principalOnly||firstInCategory)) headliners.add(grade.id);
  const result=M.matchState(draw,key);
  if(!result.accepted||!result.winnerId) continue;
  const winner=M.getPlayer(draw,result.winnerId)?.name;
  if(!winner) continue;
  const division=grade.name||draw.config.division;
  confirmed.push({id:grade.id,winner,division,
   finalName:handicapFinalTitle(draw,grade.id)?.replace(/Final$/,'final')||(firstInCategory&&category==='men'?'men’s final':firstInCategory&&category==='women'?'women’s final':`${division} final`),
   category,number:grade.number||1,
   played:draw.matches[key]?.result?.type==='played',
   score:result.text.replace(/(\d)&(\d)/g,'$1 & $2')});
 }
 const winners=confirmed.filter(result=>headliners.has(result.id));
 if(!winners.length) return null;

 const names=new Intl.ListFormat('en-AU').format(winners.map(result=>result.winner));
 const title=ctx.event.name||'event';
 const message=winners.length===1?`Congratulations to ${names} on winning the ${winners[0].finalName} of the ${title}!`:
  `Congratulations to ${names} on winning their respective finals of the ${title}!`;
 const tvResults=winners.map(({winner,finalName,score,played})=>{
  const finish=played?(/^\d+(?:st|nd|rd|th) hole$/.test(score)?` on the ${score}`:` ${score.replace(/(\d) & (\d)/g,'$1\u00a0&\u00a0$2')}`):'';
  return `Congratulations to ${winner} on winning the ${finalName}${finish}!`;
 });
 return {winners,title,message,tvResults,confirmed};
}
function celebrationPanel({title,message,tvResults}){
 return `<section class="mpFinalCelebration" aria-label="Final results">
   <div class="mpCelebrationSpeech" role="status">
    <span class="mpCelebrationSummary">${esc(message)}</span>
    <div class="mpTVCelebrationText"><h3>${esc(title)}${title.endsWith('!')?'':'!'}</h3>${tvResults.map(result=>`<p>${esc(result)}</p>`).join('')}</div>
   </div>
 </section>`;
}
function divisionResults(title,year,results){
 const heading=year&&!title.includes(year)?title+' '+year:title;
 const groups=['men','women'].map(category=>({
  category,
  entries:results.filter(result=>result.category===category).sort((a,b)=>a.number-b.number)
 })).filter(group=>group.entries.length);
 return `<section class="mpDivisionResults" aria-label="Division results"><h3>${esc(heading)} Division Results</h3>
   <div class="mpDivisionResultGroups${groups.length===2?' mpDivisionResultsCombined':''}">
   ${groups.map(({category,entries})=>`<dl aria-label="${category==='women'?'Women’s results':'Men’s results'}">${entries.map(({number,division,winner,score,played})=>{
    const label=number===1?`Club Champion - ${category==='women'?"Women's":"Men's"}`:division;
    const finish=!played?score:/^\d+(?:st|nd|rd|th) hole$/.test(score)
      ? 'winning on hole '+parseInt(score,10) : 'winning '+score;
    return `<div><dt>${esc(label)}</dt><dd><b>${esc(winner)}</b>${finish?' · '+esc(finish):''}</dd></div>`;
   }).join('')}</dl>`).join('')}
   </div></section>`;
}
const graphDissolveDuration=1_250;
const graphDissolveFrames=Array.from({length:17},(_,frame)=>{
 const columns=72,rows=28;
 let path='';
 for(let y=0;y<rows;y++){
  for(let x=0;x<columns;x++){
   const noise=((Math.imul(x+1,0x45d9f3b)^Math.imul(y+1,0x119de1f3))>>>0)%997/997;
   if(noise*.82+y/(rows-1)*.18>=frame/16)path+=`M${x} ${y}h1v1h-1z`;
  }
 }
 const mask=`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${columns} ${rows}" preserveAspectRatio="none"><path fill="white" d="${path}"/></svg>`;
 return {maskImage:`url("data:image/svg+xml,${encodeURIComponent(mask)}")`,offset:frame/16,easing:'steps(1, end)'};
});
const tvGraphHold=30_000;
const tvWinnerMoveDuration=650;
function finalDisplayPhase(groups,celebration,showSummary,tv=false,hasClosingText=false,scenicFinish=false){
 const scope=(tv?'tv:':'board:')+groups.map(grade=>grade.id).join('|');
 const timings=resultsTiming.get(ctx.event)||new Map();
 resultsTiming.set(ctx.event,timings);
 if(!celebration||(!tv&&!showSummary)){
  timings.delete(scope);
  return {};
 }
 const displayed=celebration.confirmed.filter(result=>groups.some(grade=>grade.id===result.id));
 const complete=displayed.length===groups.length;
 const signature=JSON.stringify(tv?displayed:celebration.confirmed);
 const now=Date.now();
 let timing=timings.get(scope);
 if(timing?.signature!==signature||(tv&&view.replayFinal)){
  timing={signature,startedAt:now};
  timings.set(scope,timing);
 }
 if(tv)view.replayFinal=false;
 const elapsed=now-timing.startedAt;
 if(!complete)return {elapsed};
 if(ctx.event.archivedAt)return {phase:'results',elapsed,closingElapsed:Infinity,moveElapsed:Infinity};
 const reducedMotion=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
 const hold=tv?tvGraphHold:10_000;
 const duration=reducedMotion?0:graphDissolveDuration;
 const dissolveElapsed=elapsed-hold;
 if(dissolveElapsed>=duration){
  const moveElapsed=dissolveElapsed-duration;
  const closingDelay=scenicFinish?tvGraphHold:reducedMotion?0:tvWinnerMoveDuration;
  const closingElapsed=moveElapsed-closingDelay;
  if(tv&&hasClosingText&&closingElapsed<0)resultsTimer=setTimeout(render,-closingElapsed);
  return {phase:'results',elapsed,moveElapsed,closingElapsed};
 }
 resultsTimer=setTimeout(render,dissolveElapsed<0?-dissolveElapsed:duration-dissolveElapsed);
 return {phase:dissolveElapsed<0?'':'dissolve',elapsed,dissolveElapsed};
}
function dissolve(element,elapsed,reverse=false){
 if(!element?.animate||window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)return;
 const frames=window.CSS?.supports('mask-image','url("data:image/svg+xml,")')
  ? graphDissolveFrames:[{opacity:1},{opacity:0}];
 element.animate(frames,{duration:graphDissolveDuration,delay:-elapsed,fill:'forwards',direction:reverse?'reverse':'normal'});
}
function tvMessage(state,key){
 const draft=ctx.event.matchplay.tvMessages?.[key];
 return ctx.connected?state.config.tvMessages?.[key]:draft?.enabled?draft.text?.trim():null;
}
function standardTvMessage(state,key){
 const text=tvMessage(state,key);
 if(text!==S.organiserMessageDefaults[key])return text;
 const grades=ctx.grades.filter(({id})=>ctx.event.matchplay.draws[id]);
 if(key==='opening'){
  const dates=grades.flatMap(({id})=>{
   const draw=ctx.event.matchplay.draws[id];
   return (draw.config.dates||[]).slice(M.firstRound(draw));
  });
  return S.renderOrganiserMessage(key,text,{title:ctx.event.name||state.config.title,dates});
 }
 const principalGrades=['men','women'].flatMap(category=>{
  const grade=grades.filter(grade=>(grade.category||grade.id.split('-')[0])===category)
   .sort((a,b)=>(a.number||1)-(b.number||1))[0];
  return grade?[grade]:[];
 });
 const principalIds=principalGrades.map(({id})=>id);
 const results=finalCelebration(principalGrades,principalIds,false)?.confirmed;
 if(!results||results.length!==principalGrades.length)return null;
 const draw=ctx.event.matchplay.draws[principalIds[0]];
 const club=draw.config.roundSettings?.[M.firstRound(draw)]?.courseName||draw.config.course;
 return S.renderOrganiserMessage(key,text,{club,winners:results.map(({winner})=>winner)});
}
function openingMessagePhase(grades,state){
 const text=standardTvMessage(state,'opening');
 if(!text||ctx.event.archivedAt)return {};
 const starts=grades.map(({id})=>{
  const draw=ctx.event.matchplay.draws[id],round=M.firstRound(draw),config=draw.config;
  const scheduled=config.scoringOpensAt?.[round];
  const tee=Number.isFinite(scheduled)?scheduled+15*60_000:
   Date.parse(config.dates[round]+'T'+config.times[round]+':00');
  return {tee,early:config.openingStartedAt};
 }).filter(start=>Number.isFinite(start.tee));
 if(!starts.length)return {};
 const tee=Math.min(...starts.map(start=>start.tee));
 const start=tee-30*60_000,now=Date.now();
 const end=Math.min(tee,...starts.map(({early})=>early??Infinity));
 if(now<start&&end>start)openingTimer=setTimeout(render,Math.min(start-now,2_147_483_647));
 if(now>=start&&now<end){
  view.showedOpening=true;
  view.openingDismissedAt=null;
  openingTimer=setTimeout(render,end-now);
  return {text};
 }
 if(!view.showedOpening||now<end)return {};
 view.openingDismissedAt??=now;
 const elapsed=now-view.openingDismissedAt;
 const duration=window.matchMedia?.('(prefers-reduced-motion: reduce)').matches?0:graphDissolveDuration;
 if(elapsed>=duration){view.showedOpening=false;return {};}
 openingTimer=setTimeout(render,duration-elapsed);
 return {text,elapsed};
}
function jumpToWinningBars(winners){
 if(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return;
 const celebrated=celebratedEvents.get(ctx.event)||new Set();
 celebratedEvents.set(ctx.event,celebrated);
 for(const winner of winners){
  if(celebrated.has(winner.id)) continue;
  const origin=ctx.host.querySelector(`.mpBoardHeading > .mpTVMascot img[data-mascot-category="${winner.category}"]`);
  const landing=[...ctx.host.querySelectorAll('[data-mascot-result]')].find(el=>el.dataset.mascotResult===winner.id);
  const mascot=landing?.querySelector('.mpTVMascot');
  if(!origin||!mascot?.animate) continue;
  celebrated.add(winner.id);
  const start=origin.getBoundingClientRect(),end=mascot.getBoundingClientRect();
  const x=start.left+start.width/2-end.left-end.width/2,y=start.bottom-end.bottom;
  mascot.animate([
   {transform:`translate(${x}px,${y}px)`},
   {transform:`translate(${x*.55}px,${y*.55-36}px)`,offset:.46},
   {transform:'translate(0,0)'}
  ],{duration:850,easing:'ease-in-out'});
  $('mpBoardDisplay').classList.add('mpCelebrationJump');
 }
}
const finalsDisplayModes={
 all:'All finals',
 rotate:'Rotate men’s and women’s',
 men:'Men’s only',
 women:'Women’s only',
 champions:'Championship only'
};
function tvFinalGrades(grades){
 const mode=view.finalsDisplay||'all';
 if(mode==='all')return grades;
 if(mode==='champions')return grades.filter(grade=>grade.number===1);
 if(mode!=='rotate')return grades.filter(grade=>grade.category===mode);
 const period=(view.finalsMinutes||2)*60_000;
 const now=Date.now();
 view.rotationStartedAt??=now;
 const elapsed=Math.max(0,now-view.rotationStartedAt);
 const category=Math.floor(elapsed/period)%2===0?'men':'women';
 finalsRotationTimer=setTimeout(render,period-elapsed%period);
 return grades.filter(grade=>grade.category===category);
}
function playingDate(timeZone){
 const parts=new Intl.DateTimeFormat('en-AU',{timeZone,year:'numeric',month:'2-digit',day:'2-digit'})
  .formatToParts(Date.now());
 const values=Object.fromEntries(parts.map(({type,value})=>[type,value]));
 return [values.year,values.month,values.day].join('-');
}
function renderBoard(s){
 const graph=view.board==='graph',opening=M.firstRound(s),tv=graph&&!!view.tv;
 let r=Math.max(opening,Number(view.boardRound)||0);
 const plan=ctx.event.matchplay,draws=plan.draws;
 const availableGrades=ctx.grades.filter(grade=>draws[grade.id]);
 const currentGrade=availableGrades.find(grade=>grade.id===view.grade);
 const split=s.config.teeSchedule?.separateCategoryDates===true;
 const today=split&&graph&&!ctx.event.archivedAt&&view.todayBoard!==false;
 const date=today?playingDate(s.config.teeSchedule.timeZone):'';
 const gradesPlaying=round=>availableGrades.filter(({id})=>
  round>=M.firstRound(draws[id])&&draws[id].config.dates[round]===date);
 if(today){
  const rounds=M.ROUNDS.map((_,i)=>i).filter(i=>gradesPlaying(i).length);
  r=rounds.find(i=>gradesPlaying(i).some(({id})=>Object.keys(draws[id].matches).some(key=>
   M.location(key)[0]===i&&!M.matchState(draws[id],key).accepted)))??rounds.at(-1)??opening;
 }
 const combined=plan.format==='scratch'&&plan.categories==='both'&&plan.finalsMode==='together';
 const paired=combined&&(!graph||r===3);
 const scope=today?gradesPlaying(r):plan.format==='scratch'&&!combined&&currentGrade?.category
  ? availableGrades.filter(grade=>grade.category===currentGrade.category):availableGrades;
 const openingMessage=tv&&(!today||scope.every(({id})=>M.firstRound(draws[id])===r))?openingMessagePhase(scope,s):{};
 if(openingMessage.text&&!today){r=opening;view.boardRound=r;}
 const tvFinal=tv&&r===3&&scope.length>0;
 const canSelectFinals=tvFinal&&plan.format==='scratch'&&availableGrades.length>1;
 const finalsScope=canSelectFinals?tvFinalGrades(availableGrades):null;
 const all=tv&&scope.length>1&&(view.tvAll??(ctx.championship&&!combined));
 const groups=(finalsScope||(today||all?scope:paired?scope.filter(grade=>grade.number===currentGrade.number):[currentGrade]))
  .filter(grade=>r>=M.firstRound(draws[grade.id])||!graph)
  .sort((a,b)=>a.number-b.number||(a.category===b.category?0:a.category==='men'?-1:1))
  .map(grade=>({...grade,name:canSelectFinals||today||all||paired?grade.name:'',draw:draws[grade.id]}));
 const tvChoices=paired?scope.filter((grade,index)=>scope.findIndex(other=>other.number===grade.number)===index):
  scope.filter(grade=>r>=M.firstRound(draws[grade.id]));
 const divisionOptions=tvChoices.map(grade=>{
  const label=paired?scope.filter(other=>other.number===grade.number).map(other=>other.name).join(' / '):grade.name;
  const chosen=paired?grade.number===currentGrade.number:grade.id===view.grade;
  return `<option value="${grade.id}" ${!all&&chosen?'selected':''}>${esc(label)}</option>`;
 }).join('');
 const course=s.config.roundSettings?.[r]?.courseName||s.config.course;
 const connectedOatlands=!!ctx.connected&&course==='Oatlands GC';
 const artwork=connectedOatlands?{mode:'sample'}:tvArtwork(tv&&ctx.connected&&r>0);
 const fullHeightPhoto=tvFinal&&['sample','photo'].includes(artwork.mode);
 const image=artwork.mode==='sample'?(tvFinal?finalTVPhoto:sampleTVPhoto):
   ['photo','sponsor'].includes(artwork.mode)&&/^data:image\/jpeg;base64,[\w+/=]+$/.test(artwork.image)?artwork.image:'';
 const scenicFinish=tvFinal&&plan.format==='scratch'&&artwork.mode==='sample'&&course==='Oatlands GC'&&
  groups.some(grade=>grade.number===1)&&!ctx.event.archivedAt&&window.AwayWinnerShot&&
  window.matchMedia?.('(min-width: 950px) and (min-height: 500px)').matches;
 const finalGraph=graph&&r===3;
 const resultScope=canSelectFinals?groups:scope;
 const celebration=finalGraph&&(tv||s.config.format==='scratch')?finalCelebration(resultScope,groups.map(group=>group.id),!tvFinal&&all):null;
 const showSummary=s.config.format==='scratch'&&resultScope.length>1&&celebration?.confirmed.length===resultScope.length;
 const closingText=tvFinal?standardTvMessage(s,'closing'):null;
 const {phase,elapsed,dissolveElapsed,moveElapsed,closingElapsed}=finalGraph
  ? finalDisplayPhase(groups,celebration,showSummary,tvFinal,!!closingText,scenicFinish):{};
 const summary=(showSummary||scenicFinish&&celebration)&&phase==='results'?divisionResults(celebration.title,s.config.dates?.[3]?.slice(0,4),celebration.confirmed):'';
 const graphGone=phase==='results';
 const finalsComplete=tvFinal&&!!celebration&&groups.every(group=>celebration.confirmed.some(result=>result.id===group.id));
 const showClosing=closingText&&graphGone&&closingElapsed>=0;
 const shot=scenicFinish&&finalsComplete&&!graphGone;
 const shotWinners=shot?celebration.winners.filter(winner=>winner.number===1):[];
 const shotScene=shot?window.AwayWinnerShot.markup(shotWinners,celebration.title,true):'';
 const finalSign=tv&&celebration&&!scenicFinish?celebrationPanel(celebration):'';
 const winnersDisplay=summary||finalSign;

 const rows=[];
 if(!graph)for(const {id:gradeId,draw,name} of (paired?groups:[{id:view.grade,draw:s}])){
 for(let round=M.firstRound(draw);round<M.ROUNDS.length;round++){
  const scheduledGroups=M.matchCardGroups(draw,round);
  const teeOrder=scheduledGroups.flat();
  const displayOrder=draw.config.teeSchedule?teeOrder:Array.from({length:8/2**round},(_,match)=>match);
  for(const match of displayOrder){
   const cardNumber=draw.config.teeSchedule?teeOrder.indexOf(match)+1:match+1;
   const groupNumber=scheduledGroups.findIndex(matches=>matches.includes(match))+1;
   const key=M.keyFor(round,match);
   const ids=M.opponents(draw,key);
   if(!ids.some(Boolean)) continue;
   const st=M.matchState(draw,key);
   const names=ids.map((id,side)=>{
    const colour=side?'mpBlue':'mpGreen';
    const resultClass=st.accepted&&st.winnerId&&id
     ? (id===st.winnerId?' mpCardWinner':' mpCardLoser') : '';
    return `<b class="${colour}${resultClass}">${esc(M.getPlayer(draw,id)?.name||'Awaiting opponent')}</b>`;
   });
   rows.push(`<article class="card" data-mp-round="${round}">
    <small>${esc((round===3&&handicapFinalTitle(draw,gradeId))||[name,M.ROUNDS[round]].filter(Boolean).join(' · '))} · Match ${cardNumber} · Group ${groupNumber}</small>
    <div class="mpPlayers${st.winnerId?' mpCardResult':''}">${names[0]}${st.winnerId?`<b class="mpCardMargin">${esc(st.text)}</b>`:''}${names[1]}</div>
    <p>${st.winnerId?esc(S.resultConfirmation(M,draw,key)):`<b>${esc(S.progressLabel(st))}</b>`}</p>
    <footer class="mpMatchCardFooter">
     <button data-mp-overview="${key}" data-grade="${gradeId}" class="soft">Match Overview</button>
     ${draw.config.times?.[round]?`<small class="mpMatchCardTee">Tee time ${esc(M.teeTime(draw,round,match))}${M.scheduledHoles(draw,key)===36&&draw.config.secondTimes?.[round]?`<br>Second 18 ${esc(M.teeTime(draw,round,match,true))}`:''}</small>`:''}
    </footer>
   </article>`);
  }
 }
 }
 const matchesPerGrade=8/2**r,matchCount=groups.length*matchesPerGrade;

 const banner=(tv||connectedOatlands)&&(matchCount<=4||tvFinal)&&image
   ? `<div class="mpTVBanner ${artwork.mode==='sponsor'?'mpTVSponsor':''} ${fullHeightPhoto?'mpTVFinalPhoto':''}"><img src="${esc(image)}" alt="${artwork.mode==='sample'?'The sixth hole at Oatlands Golf Club':artwork.mode==='sponsor'?'Sponsor artwork':'Club photo'}" decoding="async"></div>`
   : '';
 const canEdit=graph&&!tv&&ctx.saveTVArtwork;
 const options={off:'None',...(window.AWAY_REVIEW_BUILD?{sample:'Oatlands sample photo'}:{}),photo:'Club photo',sponsor:'Sponsor artwork'};
 const dialog=canEdit?`<dialog id="mpTVArtworkDialog" class="mpConcedeDialog" aria-labelledby="mpTVArtworkTitle">
   <h2 id="mpTVArtworkTitle">TV artwork</h2>
   <p>Shown when four or fewer matches are on the TV. Artwork saves with this event on this device.</p>
   <label>Show<select id="mpTVArtworkMode">${Object.entries(options).map(([mode,label])=>`<option value="${mode}" ${artwork.mode===mode?'selected':''}>${label}</option>`).join('')}</select></label>
   <label>Image file<input id="mpTVArtworkFile" type="file" accept="image/jpeg,image/png,image/webp"></label>
   <p id="mpTVArtworkStatus" role="status"></p>
   <div class="rowBtns">${button('mpCancelTVArtwork','Cancel')}${button('mpSaveTVArtwork','Save TV artwork','primary')}</div>
 </dialog>`:'';
 const finalPair=!tvFinal&&paired&&r===3&&groups.length===2;
 const graphs=graph?groups.map(({id,draw,name})=>{
  const division=(name||draw.config.division||'').trim();
  const finalTitle=r===3?(handicapFinalTitle(draw,id)||(division&&!/\bfinal$/i.test(division)?`${division} Final`:division||'Final')):undefined;
  const group=`${name&&!finalTitle?`<h3 class="mpTVGradeHeading">${esc(name)}</h3>`:''}${Array.from({length:matchesPerGrade},(_,m)=>
   chartMatch(draw,M.keyFor(r,m),m,tv&&!scenicFinish?celebration?.winners.find(winner=>winner.id===id):null,tvFinal,id,finalTitle,tv)).join('')}`;
  return finalPair||tvFinal&&matchCount>1?`<section class="mpFinalGraphGroup">${group}</section>`:group;
 }).join(''):'';
 const classes=[graph?'mpGraphDisplay':'',tv?'mpTVMode':'',tv&&matchCount>8?'mpTVColumns':'',tv&&r===1&&matchCount===4?'mpTVQuarterfinals':'',tvFinal?'mpTVFinal mpTVFinalStrip':'',tv&&r===2&&matchCount===2?'mpTVSemifinalPair':'',fullHeightPhoto?'mpTVScenicFinal':'',matchCount>1&&tvFinal?'mpTVMultipleFinals':'',matchCount>2&&tvFinal?'mpTVCompactFinals':'',finalPair?'mpCombinedFinalPair':'',tv&&celebration?'mpTVWinnerReveal':'',finalsComplete?'mpTVFinalConfirmed':'',scenicFinish?'mpTVShotFinish':'',shot?'mpTVShotInProgress':''].join(' ');
 const winnerMoveDelay=Math.min(moveElapsed??0,tvWinnerMoveDuration);
 const thankYouFadeDelay=Math.max(0,Math.min(closingElapsed??0,900));
 const scale=matchCount===1?1.85:matchCount===2?1.5:matchCount<=4?1.1:.7;
 const tvMode=view.finalsDisplay||'all';
 const rotating=canSelectFinals&&tvMode==='rotate';
 const boardDivision=rotating?(groups[0]?.category==='women'?'Women’s':'Men’s'):
  today||canSelectFinals||all||paired?null:s.config.division;
 const hasBothCategories=new Set(availableGrades.map(grade=>grade.category)).size===2;
 const finalsOptions=Object.entries(finalsDisplayModes).filter(([mode])=>{
  if(mode==='rotate')return hasBothCategories;
  if(mode==='men'||mode==='women')return availableGrades.some(grade=>grade.category===mode);
  return true;
 });
 shell(s,`<section id="mpBoardDisplay" class="${classes}${tvFinal&&graphGone?' mpTVFinalResults':''}" style="--mp-tv-scale:${scale};--elapsed:${elapsed||0}ms;--mp-winner-move-delay:${-winnerMoveDelay}ms;--mp-thank-you-fade-delay:${-thankYouFadeDelay}ms">
   ${fullHeightPhoto?'<div class="mpTVFinalControls">':''}
   <div class="mpBoardHeading">
     <h2>${esc(finalGraph&&M.handicapped(s)?matchHeading(s,r):S.eventHeading(ctx.event.name||s.config.title,boardDivision,graph?M.ROUNDS[r]:null))}</h2>
     <div class="mpBoardOptions">${button('mpCards','Match cards',graph?'soft':'primary')}${button('mpGraph','Line and bars',graph?'primary':'soft')}${canEdit?button('mpTVArtwork','TV artwork'):''}${graph?button('mpTV',tv?'Exit TV view':'Full screen TV'):''}</div>
     ${tv?matchplayMascots('mpTVMascot',plan.categories,scenicFinish?(shot?shotWinners:[]):summary?[]:celebration?.winners):''}
   </div>
   ${graph?`<div class="mpTVSelectors"><label class="mpGraphRound">Round<select id="mpGraphRound">${split&&!ctx.event.archivedAt?`<option value="today" ${today?'selected':''}>Today’s matches</option>`:''}${M.ROUNDS.map((name,i)=>i<opening?"":`<option value="${i}" ${!today&&i===r?'selected':''}>${name}</option>`).join('')}</select></label>
   ${canSelectFinals?`<label class="mpGraphRound">Finals display<select id="mpTVFinalsMode">${finalsOptions.map(([mode,label])=>`<option value="${mode}" ${mode===tvMode?'selected':''}>${label}</option>`).join('')}</select></label>
   ${rotating?`<label class="mpGraphRound">Minutes per group<input id="mpTVFinalsMinutes" type="number" min="1" max="60" step="1" value="${view.finalsMinutes||2}"></label>`:''}`
   :tv&&!today&&scope.length>1?`<label class="mpGraphRound">TV divisions<select id="mpTVGrades">${divisionOptions}<option value="all" ${all?'selected':''}>All divisions</option></select></label>`:''}</div>
   ${today&&!groups.length?'<p>No matches are scheduled today. Choose a round to see its draw.</p>':''}
   ${graphGone||!groups.length?'':`<p class="mpGraphKey">Green above · Blue below · Each bar shows the lead after that hole</p>${colourKey()}`}
   ${fullHeightPhoto?'</div>':''}${graphGone?'':`<div class="mpGraphList">${graphs}</div>`}
   ${tvFinal?`<div class="mpTVFinalMessages">${winnersDisplay}</div>`:winnersDisplay}${banner}${dialog}${shotScene}
   ${showClosing?`<section class="mpTVClosingMessage"><div class="mpTVMessageText">${esc(closingText)}</div></section>`:''}
   ${openingMessage.text?`<section class="mpTVOpeningMessage"><img src="${finalTVPhoto}" alt=""><div class="mpTVMessageText">${esc(openingMessage.text)}</div></section>`:''}`:`<div class="mpBoard">${rows.join('')}</div>`}
 </section>`);
 if(shot)window.AwayWinnerShot.run(ctx.host.querySelector('.mpWinnerShot'),shotWinners,elapsed);
 if(phase==='dissolve')dissolve(ctx.host.querySelector('.mpGraphList'),dissolveElapsed);
 if(openingMessage.elapsed!=null)dissolve(ctx.host.querySelector('.mpTVOpeningMessage'),openingMessage.elapsed);
 if(tv&&celebration&&!graphGone&&!scenicFinish&&!ctx.event.archivedAt)jumpToWinningBars(celebration.winners);
 const host=ctx.host;
 function exitTV(){
  view.tv=false;view.showedOpening=false;view.openingDismissedAt=null;
  if(document.fullscreenElement===host) document.exitFullscreen().catch(()=>{});
 }
 $('mpCards').onclick=()=>{exitTV();view.board='cards';render();};
 $('mpGraph').onclick=()=>{view.board='graph';render();};
 if(openingMessage.text){
  const screen=ctx.host.querySelector('.mpTVOpeningMessage');
  screen.tabIndex=-1;
  screen.onkeydown=event=>{if(event.key==='Escape'){exitTV();render();}};
  screen.focus({preventScroll:true});
 }
 if(graph){
  $('mpGraphRound').onchange=e=>{
   view.todayBoard=e.target.value==='today';
   if(!view.todayBoard)view.boardRound=Number(e.target.value);
   render();
  };
  if($('mpTVFinalsMode')) $('mpTVFinalsMode').onchange=e=>{
   view.finalsDisplay=e.target.value;
   view.rotationStartedAt=Date.now();
   render();
  };
  if($('mpTVFinalsMinutes')) $('mpTVFinalsMinutes').onchange=e=>{
   view.finalsMinutes=Math.min(60,Math.max(1,Math.round(Number(e.target.value)||2)));
   view.rotationStartedAt=Date.now();
   render();
  };
  if($('mpTVGrades')) $('mpTVGrades').onchange=e=>{
   view.tvAll=e.target.value==='all';
   if(!view.tvAll)view.grade=e.target.value;
   render();
  };
  $('mpTV').onclick=()=>{
   if(view.tv){exitTV();render();return;}
   view.tv=true;
   view.replayFinal=true;
   render();
   host.onfullscreenchange=()=>{
    if(document.fullscreenElement!==host&&view.tv&&ctx.host===host){
     view.tv=false;
     render();
    }
   };
   host.requestFullscreen?.().catch(()=>{/* The TV layout also works outside browser fullscreen. */});
  };
  if(canEdit) bindTVArtwork();
 }
 if(!tv) ctx.host.querySelectorAll('[data-mp-overview]').forEach(b=>b.onclick=()=>{if(b.dataset.grade)view.grade=b.dataset.grade;view.match=b.dataset.mpOverview;view.page='overview';render();});
}
function colourKey(){return '<p class="mpColourKey"><span><i class="mpKeyDot mpKeyGreen" role="img" aria-label="Green"></i><i class="mpKeyDot mpKeyBlue" role="img" aria-label="Blue"></i> Agreed</span><span><i class="mpKeyDot mpKeyRed" role="img" aria-label="Red"></i> Disagreement</span><span><i class="mpKeyDot mpKeyAmber" role="img" aria-label="Amber"></i> Awaiting check</span></p>';}
function renderOverview(s,key){const reviewingResult=view.page==='resultOverview';if(!key){view.page='leaderboard';render();return;}const st=M.matchState(s,key),win=M.overviewWindow(st,view.all),dual=M.showCourseHole(M.scheduledHoles(s,key),st.rows.at(-1)?.hole||1);const position=lead=>`<div class="mpPosition ${lead>0?'mpPositionLeft':lead<0?'mpPositionRight':'mpPositionSquare'}"><span style="--lead:${Math.min(10,Math.abs(lead))}">${lead===0?'AS':Math.abs(lead)+' up'}</span></div>`;const score=(row,side)=>row.concededTo?`<span class="mpConceded">${row.concededTo===side?'Won hole':'Conceded'}</span>`:`<b aria-label="${row[side]==null?'No score':row[side]+' strokes taken'+(row['strokes'+side.toUpperCase()]?' · net '+row['net'+side.toUpperCase()]:'')}">${S.holeScoreLabel(row,side)}</b>`;const content=`${header(s,key)}<section class="mpPhoneBody">${button('mpOverviewBack',reviewingResult?'Back to result confirmation':view.player?'Back to scoring':'Back to leaderboard')}${colourKey()}${button('mpAllHoles',view.all?'Show current holes':'View all holes played')}<table class="mpOverview"><colgroup><col class="mpHoleCol"><col class="mpScoreCol"><col class="mpPositionCol"><col class="mpScoreCol"></colgroup><thead><tr><th>${dual?'HOLE<br><span class="mpFractionTop">MATCH</span><br>COURSE':'HOLE'}</th><th class="mpGreen">${esc(M.getPlayer(s,st.players[0])?.name||'Player')}</th><th>Match position</th><th class="mpBlue">${esc(M.getPlayer(s,st.players[1])?.name||'Opponent')}</th></tr></thead><tbody>${win.turn?`<tr><td></td><td colspan="3" class="mpTurnHeading">Status after ${win.turn.hole} holes · After match hole ${win.turn.hole}</td></tr><tr class="mpTurn"><td></td><td colspan="3"><div class="mpTurnHalves"><div></div><div></div>${S.checkpointDisputed(st.rows,win.turn.hole)?'<b class="mpTurnTbc">TBC</b>':position(win.turn.lead)}</div></td></tr>`:''}${win.rows.map(row=>`<tr class="${row.issue?'mpDisagreed':row.waiting?'mpAwaiting':''}"><td>${dual?`<span class="mpFraction"><span>${row.hole}/${row.course}</span></span>`:row.hole}</td><td class="mpGreen">${score(row,'a')}</td><td>${position(row.lead)}</td><td class="mpBlue">${score(row,'b')}</td></tr>`).join('')}</tbody></table>${!st.rows.length?'<p>No accepted holes yet.</p>':''}</section>`;shell(s,phone(s,content));$('mpOverviewBack').onclick=()=>{view.page=reviewingResult?'confirmation':view.player?'scoring':'leaderboard';view.all=false;render();};$('mpAllHoles').onclick=()=>{view.all=!view.all;render();};}
window.GolfMatchplayView={start,openScorecard,redraw(){if(ctx?.connected)render();},update(state){if(!ctx?.connected)return;ctx.event.matchplay.draws[ctx.grades[0].id]=state;render();}};
})();
