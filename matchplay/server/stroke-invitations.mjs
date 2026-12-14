import {playerLinkInstructions} from '../invitation-phone.mjs';

import {playerInvitationHtml} from '../invitation-template.mjs';

const formatDate = new Intl.DateTimeFormat('en-AU',{dateStyle:'full',timeZone:'UTC'});
const dayMillis=86400000;

function teeTimeLine(event, day, playerId) {
  const key='day'+day;
  const {groups=[],starts=[]}=event.groupSetup?.[key]||{};
  const position=Object.entries(event.sharedPositions||{}).find(([slot,days])=>
    (slot===String(playerId)||Object.values(days).map(String).includes(String(playerId))) && days[key]);
  if (position && String(position[1][key])!==String(playerId)) return '';
  const index=groups.findIndex(group=>(group||[]).some(id=>String(id)===String(playerId)||
    (position && String(id)===position[0])));
  if (index<0) return '';
  const method=event.startMethods?.[key]||event.startMethod||'single';
  const holes=event.startHoles?.[key]||(method==='two'?event.twoTeeStarts?.[key]||[1,10]:[1]);
  const times=event.startTimes?.[key]?.length?event.startTimes[key]:['07:30','07:30'];
  const intervals=event.teeIntervals?.[key]?.length?event.teeIntervals[key]:[8,8];
  const holeForGroup=i=>Number(starts[i]||(method==='two'?holes[i%2]:0));
  const hole=method==='single'?Number(holes[0]||1):holeForGroup(index);
  const lane=method==='two'&&hole===Number(holes[1])?1:0;
  const groupsAhead=method==='shotgun'?0:method==='two'
    ?groups.slice(0,index).filter((_,i)=>holeForGroup(i)===Number(holes[lane])).length:index;
  const time=/^([01]\d|2[0-3]):([0-5]\d)$/.exec(times[lane]||'');
  const interval=Number(intervals[lane]);
  if(!time||(groupsAhead>0&&(!Number.isFinite(interval)||interval<0))) return '';
  const minutes=(Number(time[1])*60+Number(time[2])+(groupsAhead?groupsAhead*interval:0))%1440;
  const hour=Math.floor(minutes/60);
  const formatted=`${hour%12||12}:${String(minutes%60).padStart(2,'0')} ${hour<12?'am':'pm'}`;
  return `Tee time ${formatted}${hole?` from Hole ${hole}`:''}`;
}

export function strokeInvitationPlan({name,payload,players,playerCode,spectatorCode},recipients,entryUrl,organiser={}) {
  const event=payload.event;
  const courses=new Map((payload.courses||[]).map(course=>[String(course.id),course]));
  const schedule=Array.from({length:Math.max(1,Math.min(7,Math.trunc(+event.days||1)))},(_,index)=>{
    const day=index+1;
    const date=event.dayDates?.['day'+day] || new Date(Date.parse(event.date+'T00:00:00Z')+index*dayMillis);
    return {day,date:new Date(date),course:courses.get(String(event['course'+day]))};
  }).filter(({day})=>!event.cancelledRounds?.['day'+day]);
  if (!schedule.length||schedule.some(({date,course})=>!course?.name||!Number.isFinite(+date)))
    throw Error('Set each playing day’s date and course before preparing invitations.');
  const host=schedule[0].course;
  const url=new URL(entryUrl);
  url.searchParams.set('join',playerCode);
  const subject='Player invitation – '+name;
  const contact=[organiser.name,organiser.phone,organiser.email].filter(Boolean).join(' · ');
  const rows=players.map(({id,name:playerName,firstName,email:profileEmail})=>{
    const {email=profileEmail||'',sent=false}=recipients[id]||{};
    const first=firstName?.trim()||playerName.trim().split(/\s+/)[0];
    const program=schedule.map(({day,date,course})=>{
      const teeTime=teeTimeLine(event,day,id);
      return `Day ${day} – ${formatDate.format(date)} at ${course.name}${teeTime?` · ${teeTime}`:''}`;
    });
    const greeting=`${first}, you’re invited to play in ${name}.`;
    const [joinInstructions, installInstructions]=playerLinkInstructions(url.href);
    const instructions='Enter your code if prompted. Choose or confirm your name to open your scorecard.';
    const spectator=`Share Spectator code ${spectatorCode} with anyone who would like to follow the event.`;
    const contactLine=contact?`Organiser: ${contact}`:'';
    const notes=[installInstructions,spectator,contactLine].filter(Boolean);
    const text=[greeting,program.join('\n'),`Your Player code is ${playerCode}.`,joinInstructions,instructions,...notes].join('\n\n');
    const html=playerInvitationHtml({
      heading:'Stroke Play invitation',title:name,greeting,schedule:program,entryUrl,playerLink:url.href,
      codeLabel:'Player code',code:playerCode,button:'Join Stroke Play',instructions,notes
    });
    return {playerId:id,name:playerName,email,sent,subject,text,html};
  });
  return {host,rows,multipleCourses:new Set(schedule.map(({course})=>String(course.id))).size>1};
}
