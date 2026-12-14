import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source=fs.readFileSync(process.argv[2]||'app.js','utf8');
const trackStart=source.indexOf('  function holeTrackerWindow(');
const refreshStart=source.indexOf('    const statusPanel = $("#holeScoreStatus");',source.indexOf('  function renderHoleScoring('));
const refreshEnd=source.indexOf('    if ($("#dismissStartingHoleAlert"))',refreshStart);
assert.ok(trackStart>=0 && refreshStart>=0 && refreshEnd>refreshStart);
const tracker=source.slice(trackStart,source.indexOf('  function renderAmbroseScoring(',trackStart));
const refresh=source.slice(refreshStart,refreshEnd);
const mount=(position,initialStates)=>{
  // Play a shotgun round to check that the turn follows playing order.
  const seq=[...Array.from({length:13},(_,i)=>i+6),1,2,3,4,5];
  const buttons=seq.map(h=>({hole:h,hidden:false,setAttribute(key,value){this[key]=value;},
    firstElementChild:{nextElementSibling:{}},click(){this.clicked=true;}}));
  const summary={},message={},jump={};
  const panel={querySelectorAll:()=>buttons,querySelector:selector=>selector==='.holeStatusText'?message:summary};
  let states=initialStates.slice();
  vm.runInNewContext(tracker+refresh,{
    $:selector=>selector==='#holeScoreStatus'?panel:jump,
    statuses:()=>states,seq,pos:position,hole:seq[position],
    holeLabels:{complete:'Agreed',upcoming:'Upcoming',mismatch:'Check hole',waiting:'Waiting for other card',missing:'Missing entry'},
  });
  return {buttons,message,summary,jump,visible:()=>buttons.filter(button=>!button.hidden).map(button=>button.hole),
    setState(index,state){states[index]=state;panel.refresh();}};
};
const first=Array(9).fill('complete'),second=Array(9).fill('upcoming');
let view=mount(0,[...first,...second]);
assert.deepEqual(view.visible(),[6,7,8,9,10,11,12,13,14]);
assert.equal(view.message.textContent,'');
assert.equal(view.summary.hidden,true);
assert.match(view.buttons[0]['aria-label'],/Hole 6, Agreed/);
view=mount(9,[...first,...second]);
assert.deepEqual(view.visible(),[15,16,17,18,1,2,3,4,5]);
assert.equal(view.summary.hidden,true);
view.setState(2,'mismatch');
assert.equal(view.visible().length,18);
assert.equal(view.message.hidden,true);
assert.equal(view.jump.hidden,false);
view.jump.onclick();
assert.equal(view.buttons[2].clicked,true);
view.setState(2,'waiting');
assert.equal(view.visible().length,18);
view.setState(2,'complete');
assert.equal(view.visible().length,9);
view.setState(9,'missing');
assert.equal(view.message.textContent,'Hole 15 · Missing entry');
assert.equal(view.summary.hidden,false);
console.log('Compact tracker hides routine messages, follows shotgun order and restores unresolved front-nine holes on refresh.');
