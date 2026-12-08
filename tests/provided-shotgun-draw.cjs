const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');
const parser=require(process.cwd()+'/spreadsheet-import.js');
const source=fs.readFileSync('app.js','utf8');
const roster=Array.from({length:143},(_,i)=>({id:String(i+1),name:'Golfer '+(i+1),golfLink:String(1000+i)}));
const rows=Array.from({length:36},(_,i)=>[
 Math.floor(i/2)+1+(i%2?'B':'A'),'Team '+(i+1),i<13?'Handicap':'Non Handicap',
 ...roster.slice(i*4,i*4+4).map(p=>p.name)
].join('\t'));
const paste='Hole\tTeam\tDivision\tPlayer 1\tPlayer 2\tPlayer 3\tPlayer 4\n'+rows.toReversed().join('\n');
const draw=parser.parseProvidedDraw(paste,roster);
assert.equal(draw.length,36);
assert.deepEqual(draw.slice(0,3).map(r=>r.slot),['1A','1B','2A']);
assert.deepEqual(draw.at(-1),{slot:'18B',hole:18,name:'Team 36',division:'Non Handicap',ids:['141','142','143']});
assert.throws(()=>parser.parseProvidedDraw(paste+'\n'+rows[0],roster),/appears twice/);
assert.throws(()=>parser.parseProvidedDraw(paste.replace('Golfer 143','Golfer 1'),roster),/already assigned/);
assert.throws(()=>parser.parseProvidedDraw(paste.replace('Golfer 143','Nobody'),roster),/does not match/);
assert.throws(()=>parser.parseProvidedDraw(rows.slice(0,-1).join('\n'),roster),/missing from the list/);
assert.throws(()=>parser.parseProvidedDraw(paste,[...roster,{id:'new',name:'Golfer 1'}]),/matches multiple players/);
assert.deepEqual(parser.parseProvidedDraw(paste.replace(/Golfer 1(?=\t|\n|$)/,'Golfer 1 [1000]'),roster)[0].ids,['1','2','3','4']);
const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',textContent:'',classList:{add(){},remove(){}}});return nodes.get(id)};
const original={groups:[['1','2','3','4']],starts:[3],saved:false};
const event={days:2,activeGroupDay:1,groupSetup:{day1:original,day2:{saved:true}}};
const scope={$:node,store:{event},NO_PARTNER_ID:'no-partner',GolfSpreadsheetImport:parser,startMethodFor:()=>'shotgun',
 firstDayScoreEntry:()=>scope.scored,dayFieldIds:()=>roster.map(p=>p.id),eventPlayer:id=>roster[Number(id)-1],
 eventPlayerName:id=>roster[Number(id)-1].name,esc:String,confirm:()=>true,ensureShortTeamSelections(s){s.groups.at(-1).push('no-partner')},
 writeLocalStore:()=>!scope.failSave,renderTeamsPage(){}};
vm.createContext(scope);
vm.runInContext(source.slice(source.indexOf('  function openProvidedDraw('),source.indexOf('  function drawPrintModel(')),scope);
scope.openProvidedDraw(1);
node('#providedDrawList').value=paste;
node('#previewProvidedDraw').onclick();
assert.equal(node('#applyProvidedDraw').disabled,false);
assert.match(node('#providedDrawPreview').innerHTML,/18B.*Team 36/);
scope.failSave=true;
node('#applyProvidedDraw').onclick();
assert.equal(event.groupSetup.day1,original);
scope.scored=true;
node('#applyProvidedDraw').onclick();
assert.equal(event.groupSetup.day1,original);
scope.scored=false;scope.failSave=false;
node('#applyProvidedDraw').onclick();
assert.equal(event.groupSetup.day1.groups.at(-1).at(-1),'no-partner');
assert.equal(event.groupSetup.day1.starts.at(-1),18);
assert.equal(scope.providedSlotLabel(event.groupSetup.day1,35),'18B');
assert.equal(event.groupSetup.day2.saved,true);
console.log('Full 143-player shotgun draw, strict matching, starting slots, preview/apply guards, rollback and day isolation passed.');
