const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const api=require('../spreadsheet-import.js');
const sample='First Name\tLast Name\tGolfLink\tGA\tCategory\r\nJane\tSmith\t0012345678\t19.7\tWomen\r\nAlex\tBrown\tNo Official Handicap\t\tMen\r\nRoss\tSmith\t0012345679\t-1.1\tMen\r\nRoss\tSmith\t0012345680\t+2.4\tMen\r\n';
const rows=api.parseRoster(sample);assert.equal(rows.length,4);assert.equal(rows[0].golfLink,'0012345678');assert.equal(rows[1].ga,null);assert.equal(rows[1].noOfficialHandicap,true);assert.equal(rows[2].ga,-1.1);assert.equal(rows[3].ga,-2.4);
const real={id:'real',name:'Jane Smith',golfLink:'0012345678',email:'keep@example.invalid',ga:12,gaCategory:'women'},demo={...real,id:'demo',demoBatch:'batch'},before=JSON.stringify([real,demo]);
const plan=api.planRoster(rows,[real,demo]);assert.equal(plan[0].existingId,'real');assert.equal(plan[0].gaCategory,'women');assert.equal(plan[2].existingId,null);assert.equal(JSON.stringify([real,demo]),before);
assert.throws(()=>api.planRoster([rows[0],rows[0]],[real]),/twice/);assert.throws(()=>api.planRoster([{...rows[0],name:'Different Person'}],[real]),/pasted name/);assert.throws(()=>api.planRoster([rows[0]],[real,{...real,id:'second'}]),/more than one/);
assert.throws(()=>api.parseRoster('Jane\tSmith\t2.0118E+09\t19.7'),/GolfLink/);assert.throws(()=>api.parseRoster('Jane\tSmith\t123\t55'),/plus 10/);assert.throws(()=>api.parseRoster('Jane\tSmith\tNo Official Handicap\t12'),/Leave GA blank/);assert.throws(()=>api.parseRoster('Jane\tSmith\t123\t19.75'),/one decimal/);
assert.equal(api.parseRoster('"Smith, Jane",0012345,12.4')[0].name,'Smith, Jane');assert.equal(api.parseRoster('Jane Smith\t0012345\t12.4')[0].ga,12.4);assert.equal(api.parseRoster('Jane\tSmith\t0012345')[0].ga,null);
const namesOnly=api.parseRoster('Full Name\nJane Smith\nNew Golfer');
const namesPlan=api.planRoster(namesOnly,[real]);
assert.equal(namesPlan[0].existingId,'real');
assert.equal(namesPlan[0].golfLink,'0012345678');
assert.equal(namesPlan[1].golfLink,'');
assert.equal(namesPlan[1].noOfficialHandicap,false);
assert.throws(()=>api.planRoster(namesOnly,[real,{...real,id:'same-name',golfLink:'002'}]),/more than one saved player/);
assert.throws(()=>api.planRoster(api.parseRoster('Full Name\nJane Smith\nJane Smith'),[]),/same player appears twice/);
const people=[real,{id:'b',name:'Alex Brown',golfLink:'',noOfficialHandicap:true}, {id:'ross1',name:'Ross Smith',golfLink:'0012345679',ga:4}, {id:'ross2',name:'Ross Smith',golfLink:'0012345680',ga:5}];
let update=api.planGa('GolfLink\tGA\n0012345680\t-1.1\n0012345678\t19.7\n',people);assert.deepEqual(update.changes.map(r=>r.id),['ross2','real']);assert.equal(update.byOrder,false);
update=api.planGa('19.7\n\n-1.1\n+2.4\n',people);assert.equal(update.byOrder,true);assert.deepEqual(update.changes.map(r=>r.id),['real','ross1','ross2']);assert.equal(update.changes[2].ga,-2.4);
assert.equal(api.planGa('19.7\n\n',people.slice(0,2)).changes.length,1,'Trailing blank GA keeps its player position');
assert.equal(api.planGa('First Name\tLast Name\tGA\nJane\tSmith\t18.5',people).changes[0].id,'real');assert.equal(api.planGa('Ross Smith\t0012345680\t18.5',people).changes[0].id,'ross2');
assert.throws(()=>api.planGa('Ross Smith\t18.5',people),/ambiguous/);assert.throws(()=>api.planGa('Unknown Player\t18.5',people),/No selected/);assert.throws(()=>api.planGa('Alex Brown\t18.5',people),/estimate/);assert.throws(()=>api.planGa('19.7\n20',people),/exactly 4/);assert.throws(()=>api.planGa('0012345678\t18\n0012345678\t19',people),/twice/);
const field=Array.from({length:50},(_,i)=>({id:'p'+i,name:'Player Member'+i,golfLink:String(2011800000+i),gaCategory:i>=40?'women':'men'}));const text=field.map((p,i)=>p.golfLink+'\t'+(i===7?'':(i%50).toFixed(1))).reverse().join('\n');assert.equal(api.planGa(text,field).changes.length,49);assert.equal(api.planRoster(api.parseRoster(field.map((p,i)=>p.name.split(' ')[0]+'\t'+p.name.split(' ')[1]+'\t'+p.golfLink+'\t'+(i%50).toFixed(1)).join('\n')),field).length,50);
const source=fs.readFileSync(process.argv[2]||'app.js','utf8');function fn(name){const a=source.indexOf('  function '+name+'('),z=source.indexOf('\n  function ',a+10);assert(a>=0,name);return source.slice(a,z);}
const c={store:{event:null},eventDays:()=>[1],firstDayScoreEntry:()=>null};vm.createContext(c);for(const f of ['applySpreadsheetGa','spreadsheetGaCanChange'])vm.runInContext(fn(f),c);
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
