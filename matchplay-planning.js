(function(root,factory){const api=factory();if(typeof module==='object'&&module.exports)module.exports=api;else root.GolfMatchplayPlanning=api;})(typeof globalThis==='object'?globalThis:this,function(){
'use strict';
const order=[1,16,8,9,4,13,5,12,2,15,7,10,3,14,6,11];
const isMatchplay=e=>e?.eventType==='matchplay';
function ensure(e){e.matchplay||={format:'scratch',categories:'men',venue:'single',men:1,women:1,scheduled:18,indexSource:'universal',grades:{}};return e.matchplay;}
const finalsTogether=event=>event.matchplay?.format==='scratch'&&event.matchplay?.categories==='both'&&event.matchplay?.playInGrades!==false&&event.matchplay?.finalsMode==='together';
const fieldSize=(event,category)=>category==='women'&&finalsTogether(event)?8:Number(event.matchplay?.fieldSize)===8?8:16;
const firstRound=(event,category)=>fieldSize(event,category)===8?1:0;
const roundDay=(event,round)=>Math.max(1,Math.min(round-firstRound(event)+1,event.days||1));
function roundSchedule(event,grade,round,date,time,interval){
  const day=roundDay(event,round);
  const sharedFinal=round===3&&finalsTogether(event);
  const womenRound=grade.category==='women'&&finalsTogether(event)&&!sharedFinal;
  const separate=womenRound?event.matchplay.womenRounds?.[Math.max(1,round)]:null;
  const order=sharedFinal?gradeList(event).filter(other=>other.number<grade.number||
    other.number===grade.number&&other.category==='men'&&grade.category==='women').length:0;
  const [hours,minutes]=time.split(':').map(Number);
  const start=hours*60+minutes+order*interval;
  if(start>=1440)throw Error('The final tee times run past midnight. Choose an earlier start.');
  return {day,date:separate?.date||date,time:separate?.time||[Math.floor(start/60),start%60].map(n=>String(n).padStart(2,'0')).join(':'),
    scheduled:sharedFinal&&grade.number===1?36:grade.scheduled};
}
function longGradeCount(plan, category) {
  const count = plan.longGrades?.[category] ?? (Number(plan.scheduled) === 36 ? plan[category] : 0);
  return Math.min(Number(plan[category]), Math.max(0, Number(count)));
}
function applyPlayoffVenue(event) {
  if (!isMatchplay(event) || event.matchplay?.venue !== 'single') return;
  for (let day = 2; day <= event.days; day++) event['course' + day] = event.course1;
}
function setPlayoffVenue(event, venue) {
  const plan = ensure(event);
  if (venue === 'single' && plan.venue !== 'single') {
    plan.separateCourses = {};
    for (let day = 2; day <= event.days; day++) {
      const key = 'course' + day;
      plan.separateCourses[key] = event[key];
    }
  } else if (venue === 'multiple' && plan.venue === 'single') {
    for (let day = 2; day <= event.days; day++) {
      const key = 'course' + day;
      event[key] = plan.separateCourses?.[key] || '';
    }
    delete plan.separateCourses;
  }
  plan.venue = venue;
  applyPlayoffVenue(event);
}
const preferredLieOptions = {
  club: 'One club length',
  cm30: '30 cm',
  clean: 'Lift, Clean and Place only'
};
function preferredLiesPlan(event) {
  const saved = event.matchplay?.preferredLies;
  if (saved) return saved;
  const days = Array.from({length: event.days || 1}, (_, i) => i + 1)
    .filter(day => event.preferredLiesByDay?.['day' + day] ?? event.preferredLies);
  return {mode: days.length ? (days.length === event.days ? 'all' : 'selected') : 'none', days, method: ''};
}
function roundPreferredLie(event, round) {
  const override = event.matchplay?.preferredLiesByRound?.[round];
  if (override !== undefined) return override;
  const plan = preferredLiesPlan(event);
  const day = roundDay(event,round);
  return plan.mode === 'all' || (plan.mode === 'selected' && plan.days.includes(day))
    ? plan.method || 'unspecified' : 'none';
}
function preferredLieText(method) {
  if (method === 'none') return 'No preferred lies. Play the ball as it lies.';
  return preferredLieOptions[method] ? 'Preferred lie — ' + preferredLieOptions[method] : 'Preferred lies are in use.';
}
function roundHasStarted(event, round, model) {
  return gradeList(event).some(grade => {
    const matches = event.matchplay.draws?.[grade.id]?.matches || {};
    return Object.entries(matches).some(([key, match]) =>
      model.location(key)[0] === round && model.hasStarted(match));
  });
}
function replaceablePlayers(draw, model) {
  return draw.seats.map((id, index) => {
    const match = Math.floor(model.seedOrder(draw.seats.length).indexOf(index + 1) / 2);
    return model.hasStarted(draw.matches[model.keyFor(model.firstRound(draw), match)]) ? null : model.getPlayer(draw, id);
  }).filter(player => player?.status === 'accepted');
}
function replaceRoundOf16Player(event, gradeId, playerId, model) {
  const grade = event.matchplay.grades[gradeId];
  const draw = structuredClone(event.matchplay.draws[gradeId]);
  const slot = draw.seats.indexOf(playerId);
  if (!replaceablePlayers(draw, model).some(player => player.id === playerId))
    throw Error('Choose a player whose opening match has not started.');
  const reserve = model.availableReserves(draw)[0];
  if (!reserve) throw Error('There are no available reserves in this grade.');
  // Organiser-created local draws allow replacement until the affected match starts.
  // sampleDivision supplies a fixture deadline unrelated to this event's schedule.
  const deadline = draw.config.replacementDeadline;
  delete draw.config.replacementDeadline;
  model.withdraw(draw, playerId);
  draw.config.replacementDeadline = deadline;
  if (draw.seats[slot] !== reserve.id)
    throw Error('The reserve could not take the withdrawn player’s place.');
  const match = draw.matches[model.keyFor(model.firstRound(draw), Math.floor(model.seedOrder(draw.seats.length).indexOf(slot + 1) / 2))];
  delete match.acknowledgements;
  delete match.rulesAcknowledged;
  delete match.handicap;
  const reserveRecord = grade.players.find(player => player.id === reserve.id);
  if (!reserveRecord) throw Error('The reserve is missing from the qualifying list.');
  grade.players = grade.players.filter(player => player.id !== reserve.id)
    .map(player => player.id === playerId ? {...reserveRecord, seed: String(slot + 1)} : player);
  event.matchplay.draws[gradeId] = draw;
  const replaceId = id => id === playerId ? reserve.id : id;
  event.confirmed = (event.confirmed || []).map(replaceId);
  for (const [day, ids] of Object.entries(event.dayFields || {}))
    event.dayFields[day] = ids.map(replaceId);
  if (event.invitationStatus?.[playerId]) {
    delete event.invitationStatus[playerId];
    event.invitationStatus[reserve.id] = 'accepted';
  }
  return reserve;
}
function gradeList(e){const p=ensure(e),result=[];for(const category of ['men','women'])if(p.categories==='both'||p.categories===category)for(let n=1;n<=(isUngraded(p)?1:p[category]);n++){const id=category+'-'+n;result.push({id,category,number:n,scheduled:n<=longGradeCount(p,category)?36:18,ungraded:isUngraded(p),name:isUngraded(p)?((category==='men'?'Men’s':'Women’s')+(p.format==='handicapped'?' Handicap':' Match Play')):String(p.grades?.[id]?.name||'').trim()||(category==='women'?'Ladies’':'Men’s')+' '+String.fromCharCode(64+n)+' Grade'});}return result;}
const isUngraded=plan=>plan.playInGrades===false;
const ordinaryDraftFields=[
 'days','fieldSize','course1','course2','course3','course4','date','dayDates',
 'startMethod','startMethods','startHoles','startTimes','teeIntervals',
 'teeSelection','teeSelectionByCategory','scorecardsChecked',
 'competitions','competitionDays','benefits','ntpDay1Count','ntpDay2Count',
 'ntpCounts','ntpJackpot','yellowBallDays'
];
function selectType(e,type,competitions){
 if(e.locked||e.publishedAt||e.previewPublishedAt)throw Error('Start a new event to change its event type.');
 if(type==='matchplay'&&!isMatchplay(e)){
  const fields=Object.fromEntries(ordinaryDraftFields.filter(key=>Object.hasOwn(e,key)).map(key=>[key,e[key]]));
  e.normalCompetitionPlan=structuredClone({fields,competitions:[...competitions]});
  e.eventType=type;
  ensure(e);
  e.days=4;
  e.matchplay.fieldSize=16;
  e.fieldSize=16;
  for(const day of [1,2,3,4]){
   const key='day'+day;
   (e.teeSelection||={})[key]='back';
   (e.teeSelectionByCategory||={})[key]={men:'back',women:'back'};
  }
  return enforce(e);
 }
 if(type!=='matchplay'&&isMatchplay(e)){
  const saved=e.normalCompetitionPlan;
  e.eventType='golf';
  if(saved?.fields){
   for(const key of ordinaryDraftFields)delete e[key];
   Object.assign(e,saved.fields);
  }else{
   e.benefits=saved?.benefits||{};
   e.ntpDay1Count=saved?.ntpDay1Count??1;
   e.ntpDay2Count=saved?.ntpDay2Count??1;
  }
  delete e.normalCompetitionPlan;
  e.competitions=[...(saved?.competitions||[])];
  return [...e.competitions];
 }
 return isMatchplay(e)?enforce(e):[...competitions];
}
function enforce(e){e.competitions=['matchplay'];e.benefits={};e.competitionDays={matchplay:Array.from({length:e.days||1},(_,i)=>i+1)};e.ntpDay1Count=0;e.ntpDay2Count=0;e.ntpCounts=Object.fromEntries(e.competitionDays.matchplay.map(d=>['day'+d,0]));e.ntpJackpot=false;e.yellowBallDays=[];return ['matchplay'];}
function parseQualifier({seed,name,registration,handicap:raw,score},handicapped,size=16){
 seed=String(seed??'').trim().toUpperCase();
 name=String(name??'').trim();
 if(!/^R[1-5]$/.test(seed)&&(!/^[1-9]\d*$/.test(seed)||Number(seed)>size))
  throw Error('Use seeds 1–'+size+' and reserves R1–R5.');
 if(!name)throw Error('Every qualifier needs a name.');
 let handicap=null;
 if(handicapped){
  raw=String(raw??'').trim();
  if(!/^[+-]?\d+$/.test(raw))throw Error('Enter the playing handicap for '+name+'.');
  handicap=raw.startsWith('+')?-Number(raw.slice(1)):Number(raw);
  if(!Number.isInteger(handicap)||handicap< -10||handicap>54)throw Error('Handicap out of range for '+name+'.');
 }
 return {seed,name,registration:String(registration??'').trim(),handicap,score:String(score??'').trim()};
}
function sameSavedPlayer(player,qualifier){
 if(qualifier.sourcePlayerId!=null && String(qualifier.sourcePlayerId)===String(player.id))return true;
 const registration=String(qualifier.registration||'').trim();
 if(player.registration && registration)return player.registration===registration;
 if(qualifier.sourcePlayerId!=null)return false;
 const nameKey=name=>String(name||'').trim().replace(/\s+/g,' ').toLowerCase();
 return nameKey(player.name)===nameKey(qualifier.name);
}
function selectQuarterfinalQualifiers(records){
 const ranked=records.filter(person=>!person.seed.startsWith('R'));
 const extra=ranked.filter(person=>Number(person.seed)>8);
 if(!extra.length)return records;
 extra.sort((a,b)=>Number(a.seed)-Number(b.seed));
 const reserves=records.filter(person=>person.seed.startsWith('R'))
  .sort((a,b)=>a.seed.localeCompare(b.seed));
 const selectedReserves=[...extra,...reserves].slice(0,3)
  .map((person,index)=>({...person,seed:'R'+(index+1)}));
 return [...ranked.filter(person=>Number(person.seed)<=8),...selectedReserves];
}
const qualifierHeadings=row=>row.map(value=>value.toLowerCase().replace(/[^a-z0-9]/g,''));
const isQualifierHeader=headings=>headings.some(value=>['seed','player','playername','name'].includes(value));
const qualifierRows=text=>String(text).replace(/^\uFEFF/,'').split(/\r?\n/).filter(line=>line.trim())
 .map(line=>line.split('\t').map(value=>value.trim()));
function parseQualifiers(text,handicapped,mapping={},size=16){
 const rows=qualifierRows(text);
 if(!rows.length)throw Error('Paste the club qualifier list first.');
 const headings=qualifierHeadings(rows[0]);
 const headed=isQualifierHeader(headings);
 const column=(aliases,fallback)=>{const index=headings.findIndex(value=>aliases.includes(value));return index<0?fallback:index;};
 const columns={
  seed:headed?column(['seed','position','rank'],0):0,
  name:headed?column(['player','playername','name','golfer'],1):1,
  handicap:headed?column(['playinghcp','playinghandicap','hcp','handicap'],2):2,
  score:headed?column(['qualifyingscore','stablefordscore','stableford','points','score','total','qualifyingtotal'],-1):handicapped?3:2,
  registration:headed?column(['registrationno','golflink','golfid','registrationnumber'],-1):-1,
  ...mapping
 };
 if(headed)rows.shift();
 const seen=new Set();
 const result=rows.map(row=>{
  const record=Object.fromEntries(Object.entries(columns).map(([key,index])=>[key,row[index]]));
  record.seed=String(record.seed??'').trim().toUpperCase();
  if(!/^R[1-5]$/.test(record.seed)&&(!/^[1-9]\d*$/.test(record.seed)||(size!==8&&Number(record.seed)>size)))
   throw Error(size===8?'Use numbered ranks and reserves R1–R5.':'Use seeds 1–'+size+' and reserves R1–R5.');
  if(seen.has(record.seed))throw Error('Seed '+record.seed+' is repeated.');
  seen.add(record.seed);
  return record;
 });
 if(Array.from({length:size},(_,i)=>String(i+1)).some(seed=>!seen.has(seed)))
  throw Error('Each grade needs all '+size+' seeded qualifiers.');
 const selected=size===8?selectQuarterfinalQualifiers(result):result;
 return selected.map(record=>parseQualifier(record,handicapped,size));
}
function parseClubQualifierList(text,event,currentGrade){
 const grades=gradeList(event);
 const handicapped=event.matchplay.format==='handicapped';
 const rows=qualifierRows(text);
 if(!rows.length)throw Error('Paste the club qualifier list first.');
 const headings=qualifierHeadings(rows[0]);
 const headed=isQualifierHeader(headings);
 const divisionColumn=headed?headings.findIndex(value=>value==='division'||value==='grade'):
  !handicapped&&rows[0].length>=3&&!/^(?:\d+|R\d+)$/i.test(rows[0][0])&&/^(?:\d+|R\d+)$/i.test(rows[0][1])?0:-1;
 if(divisionColumn<0||handicapped)
  return [{grade:currentGrade,players:parseQualifiers(text,handicapped,{},fieldSize(event,currentGrade.category))}];
 const divisionKey=value=>String(value??'').toLowerCase().replace(/[^a-z0-9]/g,'');
 const groups=new Map();
 const header=headed?rows.shift().filter((_,index)=>index!==divisionColumn).join('\t'):null;
 for(const row of rows){
  const label=row[divisionColumn];
  const key=divisionKey(label);
  const matches=grades.filter(grade=>{
   const letter=String.fromCharCode(64+grade.number).toLowerCase();
   const names=[grade.name,grade.id];
   if(!grade.ungraded){
    const categories=grade.category==='men'?['men','mens']:['women','womens','ladies'];
    for(const category of categories)names.push(category+' '+letter,category+' '+letter+' grade',category+' grade '+letter);
    names.push(letter,letter+' grade','grade '+letter);
   }
   return key&&names.some(name=>divisionKey(name)===key);
  });
  if(matches.length!==1)
   throw Error(!label?'Enter a Division on every row.':
    'Division “'+label+'” '+(matches.length?'is ambiguous.':'does not match an event division.')+' Use the division names shown above.');
  const grade=matches[0];
  if(!groups.has(grade))groups.set(grade,header?[header]:[]);
  groups.get(grade).push(row.filter((_,index)=>index!==divisionColumn).join('\t'));
 }
 if(!groups.size)throw Error('Paste the players below the column headings.');
 return [...groups].map(([grade,lines])=>{
  try{return {grade,players:parseQualifiers(lines.join('\n'),false,{},fieldSize(event,grade.category))};}
  catch(error){throw Error(grade.name+': '+error.message);}
 });
}
function seededGroups(records,size=16){
 const at=seed=>records.find(p=>String(p.seed)===String(seed))?.id;
 const seeds=order.filter(seed=>seed<=size);
 const pairs=Array.from({length:size/2},(_,m)=>[at(seeds[m*2]),at(seeds[m*2+1])]);
 if(pairs.flat().some(id=>!id))throw Error('Enter all '+size+' seeds before creating the fixed draw.');
 return Array.from({length:size/4},(_,i)=>[...pairs[i],...pairs[pairs.length-1-i]]);
}
function validate(e){const p=ensure(e);for(const g of gradeList(e)){const size=fieldSize(e,g.category);const records=p.grades[g.id]?.players||[];if(records.some(p=>!/^R/.test(p.seed)&&Number(p.seed)>size))throw Error('Import the qualifier list for the chosen field size.');seededGroups(records,size);if(p.format==='handicapped')for(const person of records)if(person.handicap==null||!Number.isInteger(person.handicap))throw Error('Playing handicap missing for '+person.name+'.');}return true;}
return{isMatchplay,ensure,fieldSize,firstRound,roundDay,roundSchedule,finalsTogether,gradeList,isUngraded,longGradeCount,preferredLieOptions,preferredLiesPlan,roundPreferredLie,preferredLieText,roundHasStarted,replaceablePlayers,replaceRoundOf16Player,applyPlayoffVenue,setPlayoffVenue,selectType,enforce,parseQualifier,parseQualifiers,parseClubQualifierList,sameSavedPlayer,selectQuarterfinalQualifiers,seededGroups,validate,order};
});
