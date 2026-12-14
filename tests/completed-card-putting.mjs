import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const source=fs.readFileSync(process.argv[2]||'app.js','utf8');
const start=source.indexOf('  function renderCompletedScorecard('),end=source.indexOf('  function scorecardVerificationRows(',start);
assert(start>=0&&end>start);
const host={innerHTML:''},nodes=new Map(),card={gross:5,putts:2};
let puttingDays=new Set();
const ctx={store:{event:{days:2,course1:'course',course2:'course'}},
 $:id=>id==='#playerExperience'?host:nodes.get(id)||(nodes.set(id,{}),nodes.get(id)),
 competitionIsOn:(id,day)=>id==='teamPutts'&&puttingDays.has(day),
 roundFinalisedFor:()=>true,eventDays:()=>[1,2],dayFieldIds:()=>['p'],eventDayComplete:()=>true,
 eventPlayer:()=>({name:'Player'}),course:()=>({name:'Course'}),
 eventCourseScorecard:()=>({par:Array(18).fill(4),index:Array.from({length:18},(_,i)=>i+1)}),
 playerDailyHandicap:()=>18,playerGroupContext:()=>({setup:{starts:[1]},groupIndex:0}),
 scoreSequence:()=>Array.from({length:18},(_,i)=>i+1),findOfficialForPlayer:()=>card,
 stablefordStrokeCount:()=>1,stablefordPoints:()=>2,scoreEntered:v=>v!==''&&v!=null,
 formatPlayingHandicap:String,esc:String,recoveredRoundAccepted:()=>false};
vm.createContext(ctx);vm.runInContext(source.slice(start,end),ctx);
const before=JSON.stringify(card);
ctx.renderCompletedScorecard('p',1);
assert.doesNotMatch(host.innerHTML,/\bputts\b/i);assert.match(host.innerHTML,/90 strokes · 36 pts/);assert.match(host.innerHTML,/noPutting/);
puttingDays=new Set([2]);ctx.renderCompletedScorecard('p',1);
assert.doesNotMatch(host.innerHTML,/\bputts\b/i,'a later-day competition must not add putting to this day');
ctx.renderCompletedScorecard('p',2);
assert.match(host.innerHTML,/<span>Putts<\/span>/);assert.match(host.innerHTML,/36 putts/);assert.doesNotMatch(host.innerHTML,/noPutting/);
assert.equal(JSON.stringify(card),before,'display must preserve all recorded values');
console.log('Completed cards hide putting columns and totals when disabled for that day, retain them when enabled, and preserve saved scores.');
