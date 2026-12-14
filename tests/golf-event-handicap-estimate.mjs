import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {estimateEventGa} from '../products/golf-event-scorer-assets/handicap-estimate.mjs';
const source=fs.readFileSync(new URL('../app.js',import.meta.url),'utf8');
const functions=source.slice(source.indexOf('  function roundDailyHandicap('),source.indexOf('  function applyCalculatedEventHandicaps('));
const calculate=vm.runInNewContext(functions+';calculateDailyHandicap');
let checks=0;
for(const category of ['men','women'])for(const slope of [55,113,131,155])for(const offset of [-4,0,3])for(const hcp of [-3,0,19,36,54]){
 const rating={valid:true,slope,scratch:72+offset,par:72};
 try{const ga=estimateEventGa(hcp,rating,category,calculate);assert.ok(calculate(ga,rating,category)===hcp);assert.equal(Math.round(ga*10),ga*10);checks++;}catch(e){if(!/cannot be represented/.test(e.message))throw e;}
}
assert.throws(()=>estimateEventGa(19,{valid:false},'men',calculate),/Slope/);
assert.throws(()=>estimateEventGa(19.5,{valid:true},'men',calculate),/whole-number/);
const white={valid:true,slope:131,scratch:71.3,par:71};
const ga=estimateEventGa(19,white,'men',calculate);
assert.equal(calculate(ga,white,'men'),19);
assert.equal(typeof calculate(ga,{valid:true,slope:140,scratch:75,par:72},'men'),'number');
console.log(`${checks} inverse checks passed against the app's actual calculation, including plus handicaps and category factors.`);
