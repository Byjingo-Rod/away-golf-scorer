const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const api=require('../spreadsheet-import.js');
const sample='First Name\tLast Name\tGolfLink\tGA\tCategory\r\nJane\tSmith\t0012345678\t19.7\tWomen\r\nAlex\tBrown\tNo Official Handicap\t\tMen\r\nRoss\tSmith\t0012345679\t-1.1\tMen\r\nRoss\tSmith\t0012345680\t+2.4\tMen\r\n';
const rows=api.parseRoster(sample);assert.equal(rows.length,4);assert.equal(rows[0].golfLink,'0012345678');assert.equal(rows[1].ga,null);assert.equal(rows[1].noOfficialHandicap,true);assert.equal(rows[2].ga,-1.1);assert.equal(rows[3].ga,-2.4);
const real={id:'real',name:'Jane Smith',golfLink:'0012345678',email:'keep@example.invalid',ga:12,gaCategory:'women'},demo={...real,id:'demo',demoBatch:'batch'},before=JSON.stringify([real,demo]);
const plan=api.planRoster(rows,[real,demo]);assert.equal(plan[0].existingId,'real');assert.equal(plan[0].gaCategory,'women');assert.equal(plan[2].existingId,null);assert.equal(JSON.stringify([real,demo]),before);
assert.throws(()=>api.planRoster([rows[0],rows[0]],[real]),/twice/);assert.throws(()=>api.planRoster([{...rows[0],name:'Different Person'}],[real]),/pasted name/);assert.throws(()=>api.planRoster([rows[0]],[real,{...real,id:'second'}]),/more than one/);
assert.throws(()=>api.parseRoster('Jane\tSmith\t2.0118E+09\t19.7'),/GolfLink/);assert.throws(()=>api.parseRoster('Jane\tSmith\t123\t55'),/plus 10/);assert.throws(()=>api.parseRoster('Jane\tSmith\tNo Official Handicap\t12'),/Leave GA blank/);assert.throws(()=>api.parseRoster('Jane\tSmith\t123\t19.75'),/one decimal/);
assert.equal(api.parseRoster('"Smith, Jane",0012345,12.4')[0].name,'Smith, Jane');assert.equal(api.parseRoster('Jane Smith\t0012345\t12.4')[0].ga,12.4);assert.equal(api.parseRoster('Jane\tSmith\t0012345')[0].ga,null);
const people=[real,{id:'b',name:'Alex Brown',golfLink:'',noOfficialHandicap:true}, {id:'ross1',name:'Ross Smith',golfLink:'0012345679',ga:4}, {id:'ross2',name:'Ross Smith',golfLink:'0012345680',ga:5}];
let update=api.planGa('GolfLink\tGA\n0012345680\t-1.1\n0012345678\t19.7\n',people);assert.deepEqual(update.changes.map(r=>r.id),['ross2','real']);assert.equal(update.byOrder,false);
update=api.planGa('19.7\n\n-1.1\n+2.4\n',people);assert.equal(update.byOrder,true);assert.deepEqual(update.changes.map(r=>r.id),['real','ross1','ross2']);assert.equal(update.changes[2].ga,-2.4);
assert.equal(api.planGa('19.7\n\n',people.slice(0,2)).changes.length,1,'Trailing blank GA keeps its player position');
assert.equal(api.planGa('First Name\tLast Name\tGA\nJane\tSmith\t18.5',people).changes[0].id,'real');assert.equal(api.planGa('Ross Smith\t0012345680\t18.5',people).changes[0].id,'ross2');
assert.throws(()=>api.planGa('Ross Smith\t18.5',people),/ambiguous/);assert.throws(()=>api.planGa('Unknown Player\t18.5',people),/No selected/);assert.throws(()=>api.planGa('Alex Brown\t18.5',people),/estimate/);assert.throws(()=>api.planGa('19.7\n20',people),/exactly 4/);assert.throws(()=>api.planGa('0012345678\t18\n0012345678\t19',people),/twice/);
const field=Array.from({length:50},(_,i)=>({id:'p'+i,name:'Player Member'+i,golfLink:String(2011800000+i),gaCategory:i>=40?'women':'men'}));const text=field.map((p,i)=>p.golfLink+'\t'+(i===7?'':(i%50).toFixed(1))).reverse().join('\n');assert.equal(api.planGa(text,field).changes.length,49);assert.equal(api.planRoster(api.parseRoster(field.map((p,i)=>p.name.split(' ')[0]+'\t'+p.name.split(' ')[1]+'\t'+p.golfLink+'\t'+(i%50).toFixed(1)).join('\n')),field).length,50);
const source=fs.readFileSync(process.argv[2]||'app.js','utf8');function fn(name){const a=source.indexOf('  function '+name+'('),z=source.indexOf('\n  function ',a+10);assert(a>=0,name);return source.slice(a,z);}
const c={store:{event:null},eventDays:()=>[1],firstDayScoreEntry:()=>null};vm.createContext(c);for(const f of ['setEventOfficialGa','applySpreadsheetGa','spreadsheetGaCanChange'])vm.runInContext(fn(f),c);
const e={gaHandicaps:{real:12,other:7},dailyHandicaps:{day1:{real:13,other:8}},teeHandicaps:{day1:{middle:{real:13,other:8}}},teeHandicapSources:{day1:{middle:{real:'calculated',other:'manual'}}},gaHandicapSetAt:'old'};c.applySpreadsheetGa(e,[{id:'real',ga:19.7}]);assert.equal(e.gaHandicaps.real,19.7);assert.equal(e.dailyHandicaps.day1.real,undefined);assert.equal(e.teeHandicaps.day1.middle.real,undefined);assert.equal(e.teeHandicaps.day1.middle.other,8);assert.equal(e.gaHandicapSetAt,undefined);c.store.event=e;c.firstDayScoreEntry=()=>({hole:1});assert.equal(c.spreadsheetGaCanChange(e),false);
assert(source.includes('playerListSourceChoice(()=>showEditor(),showManager)'));assert(source.includes('id="pasteGaSpreadsheet"'));assert(source.includes('signature!==spreadsheetProfileSignature()'));
console.log('Spreadsheet imports: Excel/CSV, optional GAs/category, plus signs, blank cells, leading-zero IDs, distinct same-name players, matching safeguards, reversed 50-player updates, order validation, stale handicap invalidation and scoring lock passed.');

assert.equal(require('../spreadsheet-import.js').parseRoster('F\tTest\tWoman\t0002')[0].gaCategory,'women');
assert.deepEqual(require('../spreadsheet-import.js').parseRoster('Sex\tFirst Name\tLast Name\tGolfLink No\t\tSex\tFirst Name\tLast Name\tGolfLink No\nM\tTest\tMan\t001\t\tF\tTest\tWoman\t002').map(p=>p.gaCategory),['men','women']);

// Mixed official/nonofficial Excel GA import must preserve estimates and row identity.
const mixed=Array.from({length:50},(_,i)=>({id:'mixed'+i,name:'Test Member'+i,golfLink:'001180'+String(i).padStart(4,'0'),noOfficialHandicap:i===23||i===43,ga:10}));
const mixedBefore=JSON.stringify(mixed);
function gaRows(players){return players.map(p=>(p.noOfficialHandicap?'No Official Handicap':p.golfLink+(p.id==='mixed42'?'.0':''))+'\t'+(p.noOfficialHandicap?'30.5':'19.7')).join('\n');}
const menPlan=api.planGa(gaRows(mixed.slice(0,41)),mixed);assert.equal(menPlan.changes.length,40);assert.equal(menPlan.skipped.length,1);assert.equal(menPlan.skipped[0].line,24);
const womenPlan=api.planGa(gaRows(mixed.slice(41)),mixed);assert.equal(womenPlan.changes.length,8);assert.equal(womenPlan.skipped.length,1);
const mixedPlan=api.planGa('GolfLink No\tG/A\n'+gaRows(mixed),mixed);assert.equal(mixedPlan.changes.length,48);assert.equal(mixedPlan.skipped.length,2);assert.equal(mixedPlan.changes.find(r=>r.id==='mixed42').ga,19.7);
const orderedPlan=api.planGa(mixed.map(()=> '18.5').join('\n'),mixed);assert.equal(orderedPlan.changes.length,48);assert.equal(orderedPlan.changes[23].id,'mixed24');assert.equal(orderedPlan.skipped.length,2);
assert.equal(api.planGa('Test Member23\t30.5\nTest Member24\t18.5',mixed).changes[0].id,'mixed24');
assert.equal(api.planGa('Test Member23\tNo Official Handicap\t30.5\nTest Member24\t'+mixed[24].golfLink+'\t18.5',mixed).skipped.length,1);
assert.equal(api.planGa('0012345678.0\t18.5',people).changes[0].id,'real');
assert.throws(()=>api.planGa('No Official Handicap\t30.5\n9999999999\t18.5',mixed),/No selected/);
assert.throws(()=>api.planGa('No Official Handicap\t30.5\n'+mixed[0].golfLink+'\tbad',mixed),/GA must/);
assert.throws(()=>api.planGa('Different Name\t'+mixed[0].golfLink+'\t18.5',mixed),/different players/);
assert.equal(JSON.stringify(mixed),mixedBefore,'Planning does not alter player profiles or estimates');
console.log('Mixed 50-player GA import: 48 official updates, 2 estimate rows skipped, decimal-suffix IDs, ordered rows and blocking safeguards passed.');

const tradeDay=Array.from({length:143},(_,i)=>({id:String(i+1),name:'Trade Player '+(i+1),eligible:true}));
const supplied=tradeDay.filter((_,i)=>i%3===0||i===1||i===2||i===4||i===5);
assert.equal(supplied.length,52);
const sparsePaste=tradeDay.toReversed().map(p=>p.name+'\t'+(supplied.includes(p)?p.id==='1'?'0':p.id==='2'?'-1':p.id==='3'?'+2':'15':'')).join('\n');
const deemed=api.planDeemedHandicaps('Full Name\tHandicap\n'+sparsePaste,tradeDay);
assert.equal(deemed.errors.length,0);
assert.equal(deemed.changes.length,52);
assert.equal(deemed.changes.find(p=>p.id==='1').value,0);
assert.equal(deemed.changes.find(p=>p.id==='2').value,-1);
assert.equal(deemed.changes.find(p=>p.id==='3').value,-2);
assert.deepEqual(new Set(deemed.changes.map(p=>p.id)),new Set(supplied.map(p=>p.id)));
const rejected=api.planDeemedHandicaps('Trade Player 1\t12\nTrade  Player 1\t18\nOther Name\t10\nTrade Player 2\t1.5\nTrade Player 3\t13\nTrade Player 4\t0',[
  ...tradeDay.map(p=>p.id==='3'?{...p,eligible:false}:p),
  {id:'duplicate',name:'Trade Player 4',eligible:true}
]);
assert.equal(rejected.changes.length,0);
assert.equal(rejected.errors.length,5);
console.log('Deemed Hcp: 52 out-of-order values matched into a 143-player roster. Zero, plus, blanks, duplicates and ambiguous names checked.');

const lateRoster=tradeDay.map(p=>({...p,noOfficialHandicap:true}));
const lateRows=lateRoster.filter((_,i)=>i%4===0).slice(0,35).toReversed();
const late=api.planGa('Full Name\tGA\n'+lateRows.map((p,i)=>p.name+'\t'+(i===0?'0':i===1?'+2.3':'18.2')).join('\n'),lateRoster,{allowNewOfficialGa:true});
assert.equal(late.changes.length,35);
assert.equal(late.changes[0].ga,0);
assert.equal(late.changes[1].ga,-2.3);
assert.deepEqual(late.changes.map(p=>p.id),lateRows.map(p=>p.id));
const replacing={gaHandicaps:{[lateRows[0].id]:0},proposedHandicaps:{[lateRows[0].id]:{handicap:4}},deemedHandicapDraft:{[lateRows[0].id]:5}};
c.applySpreadsheetGa(replacing,late.changes);
assert.equal(Object.keys(replacing.gaHandicaps).length,35);
assert.equal(replacing.proposedHandicaps[lateRows[0].id],undefined);
assert.equal(replacing.deemedHandicapDraft[lateRows[0].id],undefined);
console.log('Thirty-five late GAs matched by name and replaced legacy deemed entries, including an equal-valued estimate.');

const how = {
  strokeIntakeMode:'unknown', course1:'Oatlands', days:1,
  gaHandicaps:{real:24.5}, gaCategories:{real:'men',other:'men'},
  proposedHandicaps:{real:{ga:24.5,handicap:20,day:1,tee:'middle',courseId:'Oatlands',category:'men'}},
  confirmed:['real','other'], teeHandicaps:{day1:{middle:{real:20,other:31}}},
  dailyHandicaps:{day1:{real:20,other:31}},
  teeHandicapSources:{day1:{middle:{real:'calculated',other:'manual'}}},
};
Object.assign(c,{
  ensureEventGaHandicaps(){},ensureEventTeePlanning(){},player:id=>({id,noOfficialHandicap:true}),
  wizardPlanningPlayers:()=>how.confirmed, NO_PARTNER_ID:'np', eventPlayerCategories:()=>['men'],
  enabledEventTeesForCategory:()=>['middle'], teeHandicapsFor:()=>how.teeHandicaps.day1.middle,
  selectedEventTee:()=> 'middle', eventGaCategory:()=> 'men',
  selectEventTee:()=>Object.assign(how.dailyHandicaps.day1,how.teeHandicaps.day1.middle),
  teeRatingForDailyHandicap:()=>({slope:113,scratch:70,par:72,valid:true}),
});
for(const f of ['deferredStrokeHandicaps','eventGaHandicap','roundDailyHandicap','calculateDailyHandicap','applyCalculatedEventHandicaps'])vm.runInContext(fn(f),c);
assert.equal(c.eventGaHandicap('real',how),'');
c.applyCalculatedEventHandicaps(how);
assert.equal(how.teeHandicaps.day1.middle.real,20);
assert.equal(how.teeHandicapSources.day1.middle.real,'deemed');
c.applySpreadsheetGa(how,[{id:'real',ga:18.2}]);
c.applyCalculatedEventHandicaps(how,null,new Set(['real']));
assert.equal(c.eventGaHandicap('real',how),18.2);
assert.equal(how.teeHandicaps.day1.middle.real,15);
assert.equal(how.dailyHandicaps.day1.real,15);
assert.equal(how.teeHandicapSources.day1.middle.real,'calculated');
assert.equal(how.teeHandicaps.day1.middle.other,31);
console.log('Existing deemed handicaps survive without a GA, and a later official GA recalculates only the matched player.');

const importControls={
  '#deemedSpreadsheetPaste':{value:'Trade Player 3\t-2\nTrade Player 1\t0\nWrong Name\t12'},
  '#deemedPastePreview':{},'#previewDeemedPaste':{},'#applyDeemedPaste':{},
  '#deemedStatus':{},'#saveDeemedDraft':{focus(){}},
};
const plusControl={checked:false};
const shownInput={dataset:{deemedId:'3'},value:'',closest:()=>({querySelector:()=>plusControl})};
const importStart=source.indexOf('    if($("#deemedSpreadsheetPaste"))');
const importFinish=source.indexOf('    $$("[data-wizard-sex]")',importStart);
assert(importStart>=0&&importFinish>importStart);
const importContext={
  W:{event:{}},$:selector=>importControls[selector],allIds:tradeDay.map(p=>p.id),
  player:id=>tradeDay.find(p=>p.id===id),deemedHandicapEligible:()=>true,GolfSpreadsheetImport:api,
  invalidDeemedInput:()=>null,deemedInputs:[shownInput],handicapMagnitude:Math.abs,esc:String,
};
vm.runInNewContext(source.slice(importStart,importFinish),importContext);
importControls['#applyDeemedPaste'].onclick();
assert.equal(importContext.W.event.deemedHandicapDraft['1'],0);
assert.equal(importContext.W.event.deemedHandicapDraft['3'],-2);
assert.equal(shownInput.value,2);
assert.equal(plusControl.checked,true);
assert.match(importControls['#deemedPastePreview'].innerHTML,/2 deemed handicaps filled/);
assert.match(importControls['#deemedPastePreview'].innerHTML,/No player matches.*Wrong Name/);
importControls['#deemedSpreadsheetPaste'].value='';
importControls['#deemedSpreadsheetPaste'].oninput();
importControls['#applyDeemedPaste'].onclick();
assert.match(importControls['#deemedPastePreview'].textContent,/Paste the player name and handicap columns first/);
console.log('Fill matched handicaps works directly after paste and reports skipped names beside the button.');
