import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const source=fs.readFileSync(process.argv[2]||'app.js','utf8');
const start=source.indexOf('  function exitPlayerView() {'),end=source.indexOf('\n  window.GolfSafeCloud?.setScorecardExitHandler(exitPlayerView);',start);
assert(start>=0&&end>start);
let page='',writes=0,wake=0,renders=0,ended=0,canSave=true,message='';
const context={store:{event:null},nav:id=>page=id,writeLocalStore:()=>{writes++;return canSave;},releaseRoundWakeLock:()=>wake++,renderPlayerExperience:()=>renders++,endScorecardUpdateProtection:()=>ended++,setCloudMessage:m=>message=m};
vm.createContext(context);vm.runInContext(source.slice(start,end),context);
for(const mode of ['preview','completed']){
 context.store.event={playerRoundMode:mode,scoring:{day1:{p:{1:{self:{gross:5}}}}}};
 const before=JSON.stringify(context.store.event);page='scorePage';assert.equal(context.exitPlayerView(),true);assert.equal(page,'home');assert.equal(JSON.stringify(context.store.event),before);
}
for(const mode of ['scoring','verify','fullCardEntry','finalEntry','ambrosePending']){
 context.store.event={playerRoundMode:mode,returnToMarkedVerification:true,scoring:{day1:{p:{1:{self:{gross:5}}}}}};
 const scores=JSON.stringify(context.store.event.scoring);assert.equal(context.exitPlayerView(),true);assert.equal(context.store.event.playerRoundMode,'preview');assert.equal(context.store.event.returnToMarkedVerification,false);assert.equal(JSON.stringify(context.store.event.scoring),scores);
}
assert.equal(writes,5);assert.equal(wake,5);assert.equal(renders,5);assert.equal(ended,5);
context.store.event={playerRoundMode:'scoring',returnToMarkedVerification:true};canSave=false;
assert.equal(context.exitPlayerView(),false);assert.equal(context.store.event.playerRoundMode,'scoring');assert.equal(context.store.event.returnToMarkedVerification,true);assert.match(message,/remains open/);
console.log('Exit: preview/completed return Home; active entry saves and returns to preview; storage failure keeps the card open; scores remain unchanged.');
