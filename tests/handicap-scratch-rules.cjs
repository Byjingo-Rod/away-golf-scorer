const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(process.argv[2]||'app.js','utf8');
function extract(name){const start=source.indexOf('  function '+name+'(');assert(start>=0,name);const end=source.indexOf('\n  function ',start+10);return source.slice(start,end<0?source.length:end);}
const ctx={NO_PARTNER_ID:'system-no-partner',store:{event:{}},leaderSum:a=>a.reduce((n,v)=>n+(v??0),0),player:id=>({name:id}),eventDays:()=>[1,2,3],dayFieldIds:()=>['a','b'],scratchHandicapLimit:()=>10,playerDailyHandicap:()=>5,eventDayComplete:()=>true,eventCourseScorecard:()=>({par:Array(18).fill(4)}),scratchPickupHole:()=>null,scratchGrossScores:(day,id)=>ctx.cards[day][id]};
vm.createContext(ctx);ctx.sharedPositionId=id=>String(id);ctx.sharedActualId=id=>String(id);ctx.GolfSharedPositions={members:()=>[],label:(event,id,name)=>name(id)}; if(ctx.player){ctx.eventPlayer=ctx.player;ctx.eventPlayerName=id=>ctx.player(id)?.name || "Player";}for(const name of ['retainedLegacyScoringRules','stablefordStrokeCount','leaderRow','leaderCountback','rankLeaderRows','calculateLeaderboard'])vm.runInContext(extract(name),ctx);
// Deliberately different primary and secondary priorities.
const indexes=Array.from({length:18},(_,i)=>`${i+1}/${36-i}`);
for(const h of [0,1,18,19,27,36,37,45,54])assert.equal(indexes.reduce((n,x)=>n+ctx.stablefordStrokeCount(x,h),0),h);
assert.equal(ctx.stablefordStrokeCount('1/36',19),1);assert.equal(ctx.stablefordStrokeCount('18/19',19),2);
assert.equal(ctx.stablefordStrokeCount('1/36',37),3);assert.equal(ctx.stablefordStrokeCount('18/19',37),2);
assert(indexes.every(x=>ctx.stablefordStrokeCount(x,54)===3));
for(const h of [-1,-18,-19])assert.equal(indexes.reduce((n,x)=>n+ctx.stablefordStrokeCount(x,h),0),h);
assert.equal(ctx.stablefordStrokeCount('18',54),3);
const card=(front,back)=>[...Array(9).fill(front),...Array(9).fill(back)];
ctx.cards={1:{a:card(4,3),b:card(3,4)},2:{a:card(5,5),b:card(5,5)},3:{a:card(3,4),b:card(4,3)}};
ctx.store.event={scratchFormat:'aggregate'};
let rows=ctx.calculateLeaderboard({type:'scratchaggregate',lower:true,countback:true,days:[1,2,3]});
assert.equal(rows[0].id,'b');assert.equal(rows[0].cb,true);assert.equal(rows[0].total,0);
ctx.store.event.scratchFormat='bestAggregate';rows=ctx.calculateLeaderboard({type:'scratchaggregate',lower:true,countback:true,days:[1,2,3]});assert.equal(rows[0].id,'b');assert.equal(rows[0].grossTotal,126);assert.equal(rows[0].target,36);
// Latest excluded round must not become the countback round.
ctx.cards={1:{a:card(4,3),b:card(3,4)},2:{a:card(3,4),b:card(4,3)},3:{a:card(5,5),b:card(5,5)}};
rows=ctx.calculateLeaderboard({type:'scratchaggregate',lower:true,countback:true,days:[1,2,3]});assert.equal(rows[0].id,'b');
ctx.store.event={scratchFormat:'aggregate',finalResults:{confirmedAt:'2026-10-11'}};
assert.equal(ctx.stablefordStrokeCount('1/36',54),2);rows=ctx.calculateLeaderboard({type:'scratchaggregate',lower:true,countback:true,days:[1,2,3]});assert.equal(rows[0].id,'a');
ctx.store.event.finalResults.scoringRulesVersion=2;assert.equal(ctx.stablefordStrokeCount('1/36',54),3);rows=ctx.calculateLeaderboard({type:'scratchaggregate',lower:true,countback:true,days:[1,2,3]});assert.equal(rows[0].tied,true);
assert(source.includes('scoringRulesVersion: 2,'));console.log('Handicap and Scratch rules passed');
