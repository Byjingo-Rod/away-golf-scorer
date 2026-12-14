import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

const hooks=readFileSync('products/golf-event-scorer-planner-hooks.js','utf8');
const handler=hooks.slice(hooks.indexOf('  function saveScorerDraftDailyHandicap('),hooks.indexOf('  function bindScorerDeemedHandicapPreview('));
const store={event:{
  days:1, teeHandicaps:{day1:{white:{a:18},yellow:{b:18,c:18}}},
  teeHandicapSources:{day1:{white:{a:'generic'},yellow:{b:'generic',c:'generic'}}},
  dailyHandicaps:{day1:{a:18,b:18,c:18}}
}};
let saved, plus=false, failure, writable=true;
const scope={
  store, structuredClone, window:{GES_PLANNER_CONTEXT:{autoSave:event=>saved=structuredClone(event)}},
  dailyHandicapLocked:()=>false, $:()=>({checked:plus}), ensureEventGaHandicaps(){},
  teeHandicapsFor:(day,tee,event)=>event.teeHandicaps['day'+day][tee],
  selectedEventTee:(_day,_event,category)=>category==='women'?'yellow':'white',
  eventCourseCategory:(_day,_event,id)=>id==='a'?'men':'women',
  persistStore:()=>writable, captureCurrentEvent(){}, renderTeamsPage(){}, alert:message=>failure=message,
};
vm.runInNewContext(handler,scope);
const edit=(id,value)=>scope.saveScorerDraftDailyHandicap(1,{dataset:{dailyhcp:id},value});
edit('a','12');
assert.equal(saved.teeHandicaps.day1.white.a,12);
assert.equal(saved.dailyHandicaps.day1.a,12);
assert.equal(saved.teeHandicapSources.day1.white.a,'late-stated');
assert.equal(saved.teeHandicapSources.day1.yellow.b,'generic');
edit('b','18');
assert.equal(saved.teeHandicapSources.day1.yellow.b,'late-stated');
plus=true;
edit('b','2');
assert.equal(saved.teeHandicaps.day1.yellow.b,-2);
assert.equal(saved.teeHandicapSources.day1.yellow.c,'generic');
writable=false;
edit('c','4');
assert.equal(store.event.teeHandicaps.day1.yellow.c,18);
assert.match(failure,/could not save/);
console.log('Draft grid saves the selected tee, clears generic status, supports plus handicaps and rolls back a failed save.');

writable=true;
plus=false;
store.event.groupSetup={day1:{groups:[['a','b','c']],saved:false}};
let focused, prevented=false;
const field=id=>({dataset:{dailyhcp:id},value:'18',focus(){focused=id;},select(){}});
const fields=[field('a'),field('b'),field('c')], button={focus(){focused='save';}};
const document={activeElement:fields[0]};
Object.assign(scope,{
 document,
 $:selector=>selector==='#saveGroups'?button:selector.includes('data-dailyhcp')?fields.find(f=>selector.includes('"'+f.dataset.dailyhcp+'"')):{checked:false},
 $$:()=>fields,
 ensureShortTeamSelections(){},
});
scope.bindScorerDraftTeamControls(1);
fields[2].oninput();
fields[2].onkeydown({key:'Enter',preventDefault(){prevented=true;}});
assert.equal(prevented,true);
assert.equal(focused,'save');
assert.equal(saved.teeHandicapSources.day1.yellow.c,'late-stated');
fields[0].value='14';
fields[0].oninput();
fields[0].onkeydown({key:'Enter',preventDefault(){}});
assert.equal(focused,'b');
fields[0].value='15';
fields[0].oninput();
button.onclick();
assert.equal(saved.teeHandicaps.day1.white.a,15);
assert.equal(saved.groupSetup.day1.saved,true);
assert.deepEqual(saved.groupSetup.day1.groups,[['a','b','c']]);
console.log('Return advances through the team and commits a retyped 18. Save Teams captures the active edit and locks the same draw.');
