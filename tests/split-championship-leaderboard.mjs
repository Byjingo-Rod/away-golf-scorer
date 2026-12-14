import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';

let now=Date.parse('2026-12-09T22:00:00Z');
class TestDate extends Date {
  static now(){return now;}
}
const context=vm.createContext({Date:TestDate,structuredClone,setTimeout:()=>0,clearTimeout(){}});
context.window=context;
for(const file of ['matchplay-core.js','matchplay-session.js','matchplay-view.js'])
  vm.runInContext(readFileSync(new URL('../matchplay/'+file,import.meta.url),'utf8'),context);

const model=context.GolfMatchplay;
const grades=['men','women'].flatMap(category=>Array.from({length:category==='men'?4:3},(_,index)=>({
  id:category+'-'+(index+1),name:category+' grade '+(index+1),category,number:index+1
})));
const draws=Object.fromEntries(grades.map(grade=>{
  const state=model.sampleDivision(18,grade.category==='men'?16:8);
  state.config.division=grade.name;
  state.config.grade=grade;
  state.config.dates=grade.category==='men'
    ? ['2026-12-05','2026-12-12','2026-12-19','2026-12-26']
    : ['2026-12-10','2026-12-10','2026-12-17','2026-12-26'];
  state.config.teeSchedule={separateCategoryDates:true,timeZone:'Australia/Sydney'};
  return [grade.id,state];
}));
const nodes=new Map();
const host={
  set innerHTML(html){this.html=html;nodes.clear();},
  querySelector(selector){
    if(!selector.startsWith('#')||!this.html.includes('id="'+selector.slice(1)+'"'))return null;
    if(!nodes.has(selector))nodes.set(selector,{});
    return nodes.get(selector);
  },
  querySelectorAll(){return [];}
};
const view=context.GolfMatchplayView;
view.start({host,grades,connected:{role:'spectator'},liveAway:true,leaderboard:true,championship:true,
  event:{name:'Club Championship',matchplay:{draws,categories:'both',format:'scratch',finalsMode:'together'}}});
host.querySelector('#mpTV').onclick();
const drawn=()=>Array.from(host.html.matchAll(/data-grade="((?:men|women)-\d+)"/g),match=>match[1]);
assert.equal(drawn().length,12);
assert.equal(drawn().every(id=>id.startsWith('women-')),true);
assert.match(host.html,/value="today" selected/);

now=Date.parse('2026-12-11T22:00:00Z');
view.redraw();
assert.equal(drawn().length,16);
assert.equal(drawn().every(id=>id.startsWith('men-')),true);

now=Date.parse('2026-12-25T22:00:00Z');
view.redraw();
assert.deepEqual(drawn(),['men-1','women-1','men-2','women-2','men-3','women-3','men-4']);
assert.match(host.html,/All finals/);

now=Date.parse('2026-12-27T22:00:00Z');
view.redraw();
assert.deepEqual(drawn(),[]);
assert.match(host.html,/No matches are scheduled today/);
host.querySelector('#mpGraphRound').onchange({target:{value:'3'}});
assert.equal(drawn().length,7);
console.log('The split championship TV board shows the scheduled category in Sydney and combines all seven finals.');
