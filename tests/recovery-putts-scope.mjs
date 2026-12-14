import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';

const source=fs.readFileSync(process.argv[2]||'app.js','utf8');
function extract(name){
  const start=source.indexOf('  function '+name+'(');assert(start>=0,name);
  const open=source.indexOf('{',source.indexOf(') {',start)+2);let depth=0;
  for(let i=open;i<source.length;i++){if(source[i]==='{')depth++;if(source[i]==='}'&&!--depth)return source.slice(start,i+1);}
  throw Error(name);
}

const check=vm.createContext({scoreEntered:value=>value!==''&&value!=null});
vm.runInContext(extract('virtualCardWarnings'),check);
const scores=Array.from({length:18},(_,i)=>({h:i+1,selfGross:'5',officialGross:'4',selfPutts:'',officialPutts:''}));
assert.equal(check.virtualCardWarnings(scores,false).length,0,'A complete Player–Marker recovery without putts is valid when putting is off.');
assert.equal(check.virtualCardWarnings(scores,true).length,36,'Both cards require putts for every hole on a putting competition day.');
scores.forEach(row=>{row.selfPutts='0';row.officialPutts='0';});
assert.equal(check.virtualCardWarnings(scores,true).length,0,'Zero putts remain valid when putting is on.');

const virtual=source.slice(source.indexOf('  function renderVirtualCard('),source.indexOf('  function emergencyRuleText('));
assert.match(virtual,/puttsRequired\s*=\s*competitionIsOn\("teamPutts", day\)/);
assert.match(virtual,/puttsRequired \? `<td><input[^\n]+data-vcard="\$\{h\}\|selfPutts/);
assert.match(virtual,/puttsRequired \? `<td><input[^\n]+data-vcard="\$\{h\}\|officialPutts/);
assert.match(virtual,/const entryCount = puttsRequired \? 72 : 36/);
assert.match(virtual,/virtualCardWarnings\(values, puttsRequired\)/);
assert.match(virtual,/\.\.\.\(puttsRequired \? \{ putts: \+r\.selfPutts \} : \{\}\)/);

const correction=source.slice(source.indexOf('  function renderOfficialHoleCorrection('),source.indexOf('  function renderSelfScoreRecovery('));
assert.match(correction,/\$\{puttsRequired \? `<label>Putts/);
assert.match(correction,/puttsRequired && \(!scoreEntered\(putts\)/);
assert.match(correction,/\.\.\.\(puttsRequired \? \{ putts: \+putts \} : \{\}\)/);

const fullCard=source.slice(source.indexOf('  function renderFullCardPlayerEntry('),source.indexOf('  function renderFinalScoreEntry('));
assert.match(fullCard,/puttsRequired \? `<input data-fullputts/);
assert.match(fullCard,/!puttsRequired \|\|/);
assert.match(fullCard,/\.\.\.\(puttsRequired \? \{ putts: \+saved\.putts \} : \{\}\)/);

const paper = source.slice(source.indexOf('  function renderManualTeamCard('),source.indexOf('  function renderManualNtpEditor('));
assert.match(paper,/fullCardPutting = req\.putting \?/);
assert.match(paper,/confirmed\.has\(id\) \? "readonly" : ""/);

const paperContext=vm.createContext({
  roundFinalisedFor: (_day,id)=>id === 'confirmed' || id === 'partial',
  officialCardProgress: (_day,id)=>({complete:id !== 'partial'}),
  findOfficialForPlayer: (_day,_id,hole)=>({gross:hole === 15 ? 'P' : 5,putts:hole === 15 ? 0 : 2}),
});
for(const name of ['retainManualCardDrafts','prefillManualConfirmedCards','setManualValue'])
  vm.runInContext(extract(name),paperContext);
const draft={status:'draft',players:{missing:{fullGross:{1:'6'}},confirmed:{fullGross:{1:'99'}}}};
const req={ids:['confirmed','missing','partial'],putting:false};
assert.deepEqual([...paperContext.prefillManualConfirmedCards(1,draft,req)],['confirmed']);
assert.equal(draft.fullCardsOpen,true);
assert.equal(draft.players.confirmed.fullGross[1],'5');
assert.equal(draft.players.confirmed.fullGross[15],'P');
assert.equal(draft.players.confirmed.fullPuttsTotal,undefined);
assert.equal(draft.players.missing.fullGross[1],'6');
assert.equal(draft.players.partial,undefined);
paperContext.prefillManualConfirmedCards(1,draft,{...req,putting:true});
assert.equal(draft.players.confirmed.fullPuttsTotal,'34');
const saved={status:'submitted'};
const local={day1:{groups:{0:draft,1:draft}}};
const refreshed=paperContext.retainManualCardDrafts({day1:{groups:{1:saved}}},local);
assert.equal(refreshed.day1.groups[0],draft,'the open draft survives cloud refresh');
assert.equal(refreshed.day1.groups[1],saved,'an online submitted card takes precedence');

const summaryEnd=source.indexOf('  function renderArchivedLeaderboard(');
const summaryCtx=vm.createContext({esc:value=>String(value)});
vm.runInContext(source.slice(source.indexOf('  function summaryRunnerUp('),summaryEnd),summaryCtx);
const label=summaryCtx.summaryRunnerUp({type:'par3team'},[
  {name:'Group 4',rank:1,total:51},
  {name:'Group 11',detail:'James Yellow, Diana Chen, Sam Howe, Ben Mees',rank:2,total:50},
]);
assert.match(label,/Runner-up: James Yellow’s Group · 50 pts/);
console.log('Recovery paths require putts only for putting competitions; team runner-up names use the group leader.');
