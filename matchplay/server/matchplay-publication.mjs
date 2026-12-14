import * as M from '../matchplay-model.mjs';
import {MatchplayError} from './matchplay-service.mjs';

const invalid=message=>{throw new MatchplayError('invalid_draw',message);};
const text=(value,max)=>typeof value==='string'?value.trim().slice(0,max):'';
const roundList=(values,convert)=>Array.from({length:4},(_,i)=>convert(values?.[i]));

export function preparePublishedDraw(input,{allowSameName=false,qualifyingPlayingHandicaps=false}={}){
 const {title,division,scheduled,format,fieldSize,qualifiers}=input||{};
 if(!text(title,120)||!text(division,80)||![8,16].includes(fieldSize)||![18,36].includes(scheduled)||!['scratch','handicapped'].includes(format))
  invalid('Check the event name, grade, match length and field size.');
 if(!Array.isArray(qualifiers)||qualifiers.length!==fieldSize) invalid('Complete the qualifying draw before publishing.');
 const state=M.sampleDivision(scheduled,fieldSize),config=state.config;
 config.title=text(title,120);
 config.division=text(division,80);
 config.format=format;
 const grade=input.grade;
 if(grade&&['men','women'].includes(grade.category)&&Number.isInteger(grade.number)&&grade.number>=1&&grade.number<=5)
  config.grade={category:grade.category,number:grade.number};
 const group=input.championship;
 if(group){
  if(format!=='scratch'||!config.grade||!['together',config.grade.category].includes(group.mode)||
    !Number.isInteger(group.count)||group.count<2||group.count>(group.mode==='together'?10:5)||
    !/^[a-zA-Z0-9_-]{1,100}$/.test(group.sourceId||''))
   invalid('Check the championship finals setup.');
  config.championship={group:group.sourceId,mode:group.mode,count:group.count};
 }
 config.finalMode='players';
 config.course=text(input.course,100);
 config.tee=text(input.tee,80);
 config.dates=roundList(input.dates,v=>text(v,10));
 config.times=roundList(input.times,v=>text(v,5));
 config.intervals=roundList(input.intervals,v=>Number.isInteger(v)&&v>=0&&v<=60?v:0);
 if(input.playoff!==undefined){
  const holes=input.playoff;
  if(!Array.isArray(holes)||!holes.length||new Set(holes).size!==holes.length||
     holes.some(hole=>!Number.isInteger(hole)||hole<1||hole>18))
   invalid('Choose an ordered playoff sequence from holes 1–18.');
  config.playoff=[...holes];
 }
 config.indexSource=input.indexSource==='club'?'club':'universal';
 config.roundSettings=roundList(input.rounds,round=>{
  if(!round||!text(round.courseName,100)) invalid('Set the course for each round before publishing.');
  const par=round.par,metres=round.metres,startHole=round.startHole??1;
  if(!Number.isInteger(startHole)||startHole<1||startHole>18)
   invalid('Choose a starting hole from 1 to 18.');
  if(!Array.isArray(par)||par.length!==18||par.some(v=>!Number.isInteger(v)||v<3||v>6))
   invalid('Set all 18 hole pars before publishing.');
  let clubIndex;
  if(config.indexSource==='club'&&format==='handicapped'){
   try{clubIndex=M.validateIndex(round.clubIndex);}catch(error){invalid(error.message);}
  }
  return {startHole,scheduled:[18,36].includes(round.scheduled)?round.scheduled:scheduled,courseName:text(round.courseName,100),teeLabel:text(round.teeLabel,80),par,clubIndex,
   metres:Array.from({length:18},(_,i)=>Number.isFinite(metres?.[i])&&metres[i]>0?metres[i]:null),
   preferredLie:text(round.preferredLie,120)};
 });
 config.clubIndex=config.roundSettings[M.firstRound(state)].clubIndex;
 if(config.dates.some(v=>!/^\d{4}-\d\d-\d\d$/.test(v))||config.times.some(v=>!/^([01]\d|2[0-3]):[0-5]\d$/.test(v)))
  invalid('Set the date and starting time for every round.');
 const dates=config.dates.slice(M.firstRound(state));
 if(dates.some((date,i)=>{
  const parsed=new Date(date+'T00:00:00Z');
  return !Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date||i>0&&date<dates[i-1];
 }))invalid('Check the playing dates and round order.');
 if(input.tvMessages!==undefined){
  const opening=text(input.tvMessages?.opening,1200),closing=text(input.tvMessages?.closing,1200);
  if(opening||closing)config.tvMessages={opening,closing};
 }
 if(input.timeZone!==undefined||config.tvMessages?.opening){
  let clock;
  try{
   if(typeof input.timeZone!=='string'||!input.timeZone)throw Error();
   clock=new Intl.DateTimeFormat('en-GB',{timeZone:input.timeZone,year:'numeric',month:'2-digit',day:'2-digit',
    hour:'2-digit',minute:'2-digit',hourCycle:'h23'});
  }catch{invalid('Choose a valid course time zone.');}
  const wallTime=instant=>{
   const parts=Object.fromEntries(clock.formatToParts(new Date(instant)).map(({type,value})=>[type,value]));
   return Date.UTC(+parts.year,+parts.month-1,+parts.day,+parts.hour,+parts.minute);
  };
  config.scoringOpensAt=config.dates.map((date,round)=>{
   if(round<M.firstRound(state))return null;
   const target=Date.parse(date+'T'+config.times[round]+':00Z');
   let instant=target;
   for(let attempt=0;attempt<3;attempt++)instant+=target-wallTime(instant);
   if(wallTime(instant)!==target)invalid('Choose a tee time that exists in the course time zone.');
   return instant-15*60000;
  });
 }
 state.players=qualifiers.map((player,i)=>{
  const name=text(player?.name,100),playingHcp=player?.playingHcp;
  if(!name||format==='handicapped'&&(!Number.isSafeInteger(playingHcp)||!qualifyingPlayingHandicaps&&(playingHcp< -10||playingHcp>54)))
   invalid('Check each qualifier’s name and playing handicap.');
  return {id:state.seats[i],name,playingHcp:format==='handicapped'?playingHcp:0,seed:i+1,status:'accepted'};
 });
 const names=state.players.map(player=>player.name.toLocaleLowerCase('en-AU'));
 if(!allowSameName&&new Set(names).size!==names.length)
  invalid('Give same-name qualifiers distinct display names before publishing.');
 state.reserveOrder=[];
 M.freezeQualifyingHandicaps(state);
 state.published=true;
 return state;
}

export function prepareAwayPublication({publicationId, title, draws, finalsMode}) {
 if(typeof publicationId!=='string'||!/^[A-Za-z0-9_-]{1,100}$/.test(publicationId)||
    typeof title!=='string'||!title.trim()||title.trim().length>120||
    !Array.isArray(draws)||!draws.length||draws.length>10||
    !['together','separate'].includes(finalsMode)) invalid('Save a complete Match Play event before publishing.');
 const prepared={};
 const roster=[];
 for(const input of draws){
  const category=input?.grade?.category,number=input?.grade?.number;
  const id=category+'-'+number;
  if(!['men','women'].includes(category)||!Number.isInteger(number)||number<1||number>5||prepared[id])
   invalid('Choose a distinct grade for every draw.');
  const state=preparePublishedDraw({...input,title,championship:undefined});
  if(!state.config.scoringOpensAt)invalid('Choose the course time zone before publishing.');
  state.config.requireTurnConfirmation=true;
  for(const player of state.players){
   player.id=id+'-seed-'+player.seed;
   player.gender=category==='women'?'female':'male';
   roster.push({id:player.id,name:player.name});
  }
  state.seats=state.players.map(player=>player.id);
  M.freezeQualifyingHandicaps(state);
  prepared[id]=state;
 }
 const entries=Object.entries(prepared).sort(([a],[b])=>a.localeCompare(b));
 const format=entries[0][1].config.format;
 if(entries.some(([,state])=>state.config.format!==format))invalid('Use the same scoring format for all grades.');
 const categories=new Set(entries.map(([,state])=>state.config.grade.category));
 if(finalsMode==='together'&&(categories.size!==2||format!=='scratch'))invalid('Combined finals require men’s and women’s scratch draws.');
 const grades=entries.map(([id,{config}])=>({id,...config.grade,name:config.division,scheduled:config.scheduled}));
 const plan={
  format,categories:categories.size===2?'both':[...categories][0],finalsMode,grades
 };
 const dates=entries.flatMap(([,state])=>state.config.dates.slice(M.firstRound(state))).sort();
 return {
  publicationId,title:title.trim(),draws:Object.fromEntries(entries),roster,
  metadata:{name:title.trim(),eventType:'matchplay',locked:true,status:'locked',date:dates[0],
   days:new Set(dates).size,fieldSize:roster.length,competitions:['matchplay'],matchplay:plan}
 };
}
