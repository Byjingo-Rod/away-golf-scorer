const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const source=fs.readFileSync('app.js','utf8');
const people=['missing','suppliedZero','suppliedPlus','official','deemed','late','manual18','guest'];
const state={strokeIntakeMode:'mixed',days:1,course1:'course',gaHandicaps:{official:12},
  proposedHandicaps:{deemed:{day:1,courseId:'course',tee:'middle',category:'men',handicap:22}},
  strokeSuppliedHandicaps:{suppliedZero:0,suppliedPlus:-2},
  teeHandicaps:{day1:{middle:{late:27,manual18:18},front:{}}},
  teeHandicapSources:{day1:{middle:{late:'late-stated',manual18:'manual'},front:{}}}
};
const context=vm.createContext({
  NO_PARTNER_ID:'noPartner', wizardPlanningPlayers:()=>people, ensureEventTeePlanning(){}, ensureEventGaHandicaps(){},
  eventPlayerCategories:()=>['men','women'],eventGaCategory:id=>id==='guest'?'women':'men',
  enabledEventTeesForCategory:(_e,_day,cat)=>cat==='women'?['front']:['middle'],
  selectedEventTee:(_day,_e,cat)=>cat==='women'?'front':'middle',
  teeHandicapsFor:(_day,tee,event)=>event.teeHandicaps.day1[tee],
  eventGaHandicap:(id,event)=>event.gaHandicaps[id]??'', player:id=>({name:id}),
  teeRatingForDailyHandicap:()=>({valid:true}), calculateDailyHandicap:ga=>ga-1,
  deferredStrokeHandicaps:()=>true,selectEventTee(){},
});
vm.runInContext(source.slice(source.indexOf('  function setGenericHandicapChoice('),source.indexOf('  function selectEventTee(')),context);
context.applyCalculatedEventHandicaps(state);
assert.equal(state.teeHandicaps.day1.middle.missing,undefined);
assert.equal(state.teeHandicaps.day1.front.guest,undefined);
context.setGenericHandicapChoice(state,true);
const {middle,front}=state.teeHandicaps.day1;
assert.deepEqual(middle,{late:27,manual18:18,missing:18,suppliedZero:0,suppliedPlus:-2,official:11,deemed:22});
assert.equal(front.guest,18);
assert.equal(state.teeHandicapSources.day1.middle.missing,'generic');
assert(!Object.hasOwn(state.gaHandicaps,'missing'));
state.gaHandicaps.missing=15;
context.applyCalculatedEventHandicaps(state);
assert.equal(middle.missing,14);
assert.equal(state.teeHandicapSources.day1.middle.missing,'calculated');
context.setGenericHandicapChoice(state,false);
assert.equal(front.guest,undefined);
assert.equal(middle.manual18,18);
assert.equal(middle.missing,14);
console.log('Generic 18 is opt-in, works for both tee categories, preserves supplied handicaps and yields to an official GA.');
