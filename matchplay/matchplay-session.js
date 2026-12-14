/* Match Play journey and local transaction boundary. Live transport is intentionally separate. */
(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.GolfMatchplaySession=api;})(globalThis,function(){
'use strict';
const copy=x=>structuredClone(x);
const organiserMessageDefaults=Object.freeze({
 opening:'This is the [Event Name] being played over [Playing Days] commencing [First Date] with the final round scheduled for play on [Final Date]. We welcome all players and spectators to attend any or all the play-off days and support the players.',
 closing:'Congratulations [Male Player] and [Female Player] on your win today. You provided excellent entertainment for all the spectators as the match progressed. The Board and Management of [Club] want to take this opportunity to thank the players, the referees, the spectators and the ground staff for their combined contribution into the success of the Event.'
});
function newOrganiserMessages(){
 return Object.fromEntries(Object.entries(organiserMessageDefaults).map(([key,text])=>[key,{enabled:true,text}]));
}
function renderOrganiserMessage(key,text,{title,dates=[],winners=[],club}={}){
 if(text!==organiserMessageDefaults[key])return text;
 if(key==='closing'){
  if(!winners.length)return null;
  const names=new Intl.ListFormat('en-AU').format(winners);
  const fields={'[Male Player] and [Female Player]':names,'[Club]':club||'the host club'};
  return text.replace(/\[Male Player\] and \[Female Player\]|\[Club\]/g,token=>fields[token]);
 }
 const playingDates=[...new Set(dates.filter(date=>/^\d{4}-\d{2}-\d{2}$/.test(date)))].sort();
 if(!playingDates.length)return null;
 const format=new Intl.DateTimeFormat('en-AU',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
 const fields={'[Event Name]':title||'Match Play event',
  '[Playing Days]':playingDates.length+(playingDates.length===1?' day':' days'),
  '[First Date]':format.format(new Date(playingDates[0]+'T00:00:00Z')),
  '[Final Date]':format.format(new Date(playingDates.at(-1)+'T00:00:00Z'))};
 return text.replace(/\[(?:Event Name|Playing Days|First Date|Final Date)\]/g,token=>fields[token]);
}
function prepareRound(M,s,key){const [round]=M.location(key),card=s.config.roundSettings?.[round];if(card){s.config.course=card.courseName;s.config.tee=card.teeLabel||card.tee||'Back Tee';if(s.config.indexSource==='club')s.config.clubIndex=card.clubIndex;}return card;}
function transaction(s,change,persist){const previous=copy(s);try{const value=change();if(persist()===false)throw Error('Not saved. Browser storage is unavailable; please try again.');return value;}catch(error){for(const k of Object.keys(s))delete s[k];Object.assign(s,previous);throw error;}}
function acknowledge(M,s,id,key,persist){const journey=M.playerJourney(s,id);if(journey.key!==key||!journey.canScore)throw Error('This player does not have an open match.');return transaction(s,()=>{prepareRound(M,s,key);s.matches[key].acknowledgements||={};s.matches[key].acknowledgements[id]=new Date().toISOString();s.matches[key].rulesAcknowledged||={};s.matches[key].rulesAcknowledged[id]=2;},persist);}
function enter(M,s,id,key,hole,own,marked,persist,independent=false){if(!s.matches[key]?.acknowledgements?.[id])throw Error('Read the welcome page and press Got it before scoring.');return transaction(s,()=>{prepareRound(M,s,key);return M.recordPlayerScores(s,id,key,hole,own,marked,independent);},persist);}
function confirm(M,s,id,key,persist){const access=M.playerJourney(s,id);if(access.key!==key||access.status!=='confirmation')throw Error('Only the two opponents may confirm this match.');return transaction(s,()=>M.confirmResult(s,key,access.players[0]===id?'a':'b'),persist);}
const USING_APP=[
 'Scoring will open 15 minutes before the first tee time.',
 'Click Got it to open the scoring.',
 'Enter the scores for Player and Marker.',
 'Advance to the next hole by swiping left or pressing Next Hole.',
 'Enter both scores on your device before moving on. If reception drops keep scoring. Saved entries will upload when the connection returns.',
 'If a hole in the strip at the top is Red, tap on the hole to review it. A red flag means there is a disagreement. Check the hole with your opponent and correct the entry before confirming the result.',
 'Scores save automatically. If a connection message appears keep the app open and follow the instruction in the message.',
 'At the end of the match both players must confirm the result. A disagreement must be corrected first.'
];
const STANDING_RULES=[
 'This match is played under the rules of Match Play. Enter total strokes for each hole. Where applicable, the app applies handicap strokes to determine the hole result.',
 'A given putt counts as one more stroke. If you have taken 3 strokes and your next putt is given then enter 4. This completes your score for the hole. It does not concede the hole.',
 'Use Concede Hole only when YOU have decided you can’t win or square the hole and have made the concession. Telling your opponent you concede the hole is the commitment. Your opponent wins the hole and the concession CANNOT be rescinded. The act of you scoring your concession and your opponent confirming the concession simply updates the leaderboard. No hole scores are required.'
];
function standingRules(){return STANDING_RULES.slice();}
function progressLabel(state){
 if(!state.played)return state.text+' · 0 holes played';
 return state.winnerId?state.text:state.text+' after '+state.played;
}
function concessionRole(M,s,id,key){const j=M.playerJourney(s,id);if(j.key!==key||!j.canScore)throw Error('You can only record or confirm a concession in your current match.');if(!s.matches[key].acknowledgements?.[id])throw Error('Read the opening rules and press Got it before scoring.');return j.players[0]===id?'a':'b';}
function requestConcession(M,s,id,key,hole,by,persist){return transaction(s,()=>{const role=concessionRole(M,s,id,key);prepareRound(M,s,key);M.requestHoleConcession(s,key,role,hole,by);},persist);}
function confirmConcession(M,s,id,key,hole,persist){return transaction(s,()=>{const role=concessionRole(M,s,id,key);prepareRound(M,s,key);M.confirmHoleConcession(s,key,role,hole);},persist);}
function isAdvanceSwipe(start,end){if(!start||!end)return false;const dx=end.x-start.x,dy=end.y-start.y;return dx<=-60&&Math.abs(dx)>=Math.abs(dy)*1.4;}
function canConcedeHole(row={},side){const cardA=row.selfA!=null&&row.markerB!=null,cardB=row.selfB!=null&&row.markerA!=null;return !row.concededTo&&!row.pendingConcession&&!(side==='a'?cardA:side==='b'?cardB:cardA||cardB);}
function navigationStatus(M,s,key,hole,own,marked,pending=0){const row=s.matches[key].holes[hole]||{};if(pending)return {ready:false,message:'Saving your scores. The next hole will open automatically.'};if(row.pendingConcession)return {ready:false,message:'Waiting for the concession confirmation. The next hole will open automatically.'};if(row.concededTo)return {ready:true};if(own==null||marked==null)return {ready:false,missing:true,message:'Enter both scores before moving on.'};if(holeCheck(row)==='disagreement')return {ready:false,message:'Scores disagree on this hole. Check the red flag and correct the entries before moving on.'};if(holeCheck(row)!=='agreed'||Number(hole)>=M.matchState(s,key).nextHole)return {ready:false,message:'Waiting for the other player’s entry. The next hole will open automatically.'};return {ready:true};}
function matchHoleLabel(M,s,hole){return hole>18?hole+'/'+M.courseHole(s,hole):String(hole);}
function holeCheck(row={}){
 if(row.concededTo)return 'agreed';
 if((row.selfA!=null&&row.markerA!=null&&row.selfA!==row.markerA)||(row.selfB!=null&&row.markerB!=null&&row.selfB!==row.markerB))return 'disagreement';
 if(!row.pendingConcession&&['selfA','selfB','markerA','markerB'].every(k=>row[k]!=null))return 'agreed';
 return row.pendingConcession||['selfA','selfB','markerA','markerB'].some(k=>row[k]!=null)?'waiting':'unplayed';
}
function nextHole(M,s,key,hole,own,marked){
 const row=s.matches[key].holes[hole],current=M.matchState(s,key);
 if(row?.pendingConcession)throw Error('The other player must confirm the concession record before moving on.');
 if(row?.concededTo)return Number(hole)+1;
 if(own==null||marked==null)throw Error('Enter both your score and your marker entry before moving on.');
 if(holeCheck(row)!=='agreed'||Number(hole)>=current.nextHole)throw Error('Waiting for the other player’s marker entry. Switch player views to enter it.');
 return Number(hole)+1;
}
function findMatch(M,s,id){return M.playerJourney(s,id);}
function welcome(M,s,id,key){prepareRound(M,s,key);const ids=M.opponents(s,key),side=ids.indexOf(id);if(side<0)throw Error('Player is not in this match.');const [round,match]=M.location(key),opponent=M.getPlayer(s,ids[1-side]),player=M.getPlayer(s,id),hcp=M.matchHandicaps(s,key);return {player,opponent,round,roundName:M.ROUNDS[round],time:M.teeTime(s,round,match),date:s.config.dates[round],course:s.config.course,tee:s.config.tee,playing:hcp.playing[side],opponentPlaying:hcp.playing[1-side],allowance:hcp.allowances[side],opponentAllowance:hcp.allowances[1-side],possessive:M.handicapPossessive(opponent)};}
function graphWindow(st,scheduled=18){
 const played=Number(st.played)||0,finished=!!st.winnerId;
 const start=finished?Math.floor(Math.max(0,played-1)/9)*9+1:Math.floor(played/9)*9+1;
 const end=start+8,turn=start>1?st.rows.find(row=>row.hole===start-1)||null:null;
 return {start,end,turn,rows:st.rows.filter(row=>row.hole>=start&&row.hole<=end),playoff:start>Number(scheduled)};
}
function tvGraphWindow(st,scheduled=18){
 const through=Math.max(0,(Number(st.played)||0)-(st.winnerId?1:0));
 const start=Math.max(1,(Math.floor(through/9)-1)*9+1),end=start+17;
 const labels=Array.from({length:18},(_,index)=>{
  const hole=start+index;
  return hole>scheduled?'P'+(hole-scheduled):String(hole);
 });
 return {start,end,turn:null,rows:st.rows.filter(row=>row.hole>=start&&row.hole<=end),labels};
}
function latestSquareMarker(st){const row=st.rows.at(-1);return row&&row.lead===0?{hole:row.hole}:null;}
function checkpointDisputed(rows,hole){return rows.some(row=>row.hole<=hole&&row.issue);}
function eventHeading(title,division,round){
 return [title,[division,round?.toLowerCase()].filter(Boolean).join(' ')].filter(Boolean).join(' - ');
}
function milestoneStyle(lead,disputed=false){
 if(disputed)return {fill:'#fde8ea',label:'TBC',colour:'disputed'};
 return {fill:lead>0?'#dff1e5':lead<0?'#dcecf7':'none',label:lead===0?'A/s':'+'+Math.abs(lead),colour:lead>0?'green':lead<0?'blue':'square'};}
function resultConfirmation(M,s,key){const st=M.matchState(s,key);if(st.accepted)return 'Confirmed';if(!st.winnerId)return '';if(M.refereeMode(s,key))return 'Awaiting referee confirmation';const checks=s.matches[key].checks||{},ids=M.opponents(s,key),names=ids.filter((id,i)=>!checks[i===0?'a':'b']).map(id=>M.getPlayer(s,id)?.name||'Opponent');return 'Awaiting confirmation: '+names.join(' and ');}
function holeScoreLabel(row,side){const value=row[side];if(value==null)return '—';const key=side.toUpperCase();return row['strokes'+key]?value+'/'+row['net'+key]:String(value);}
function holeInfo(M,s,key,hole){const card=prepareRound(M,s,key),allocation=M.holeStrokes(s,key,hole);const distance=Number(card?.metres?.[allocation.course-1]);return {...allocation,hole,dual:M.showCourseHole(M.scheduledHoles?.(s,key)??s.config.scheduled,hole),par:Number(card?.par?.[allocation.course-1])||4,metres:Number.isFinite(distance)&&distance>0?Math.round(distance):null};}
return{organiserMessageDefaults,newOrganiserMessages,renderOrganiserMessage,eventHeading,checkpointDisputed,matchHoleLabel,holeCheck,USING_APP,STANDING_RULES,standingRules,progressLabel,prepareRound,transaction,acknowledge,enter,confirm,nextHole,requestConcession,confirmConcession,findMatch,welcome,holeInfo,graphWindow,tvGraphWindow,holeScoreLabel,milestoneStyle,resultConfirmation,latestSquareMarker,canConcedeHole,navigationStatus,isAdvanceSwipe};
});
