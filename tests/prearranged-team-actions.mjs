import assert from 'node:assert/strict';import fs from 'node:fs';import vm from 'node:vm';
import * as teamImport from '../products/golf-event-scorer-assets/prearranged-teams.mjs';
const source=fs.readFileSync('app.js','utf8');
const reviewActions=source.slice(source.indexOf('  function drawReviewActions('),source.indexOf('  function openProvidedDraw('));
const start=source.indexOf('  function customerTeamsForDay('),end=source.indexOf('  function renderTeamsPage()',start);
function context(){
 const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,{value:'',innerHTML:'',textContent:'',classList:{add(){},remove(){}},disabled:false});return nodes.get(id)};
 const roster=Array.from({length:8},(_,i)=>({id:String(i),name:'Player '+i,golfLink:'100'+i}));
 const store={event:{days:2,activeGroupDay:1,drawMode:'ga',confirmed:roster.map(p=>p.id),groupSetup:{day1:{groups:[['0','2','4','6'],['1','3','5','7']],starts:[1,10],saved:false},day2:{groups:[['0','1','2','3'],['4','5','6','7']],saved:true}}}};
 const scope={window:{GES_TEAM_IMPORT:teamImport},store,NO_PARTNER_ID:'system-no-partner',$:node,dayFieldIds:()=>store.event.confirmed,sharedActualId:id=>id,eventPlayer:id=>roster.find(p=>p.id===id),eventPlayerName:id=>roster.find(p=>p.id===id)?.name,esc:x=>String(x).replaceAll('<','&lt;'),ambroseIsOn:()=>false,competitionIsOn:()=>false,firstDayScoreEntry:()=>scope.scored,defaultStarts:g=>g.map(()=>1),startMethodFor:()=> 'single',ensureShortTeamSelections(){},confirm:()=>true,writeLocalStore:()=>{scope.writes++;return !scope.failWrite},renderTeamsPage:()=>scope.rendered++,writes:0,rendered:0};
 vm.createContext(scope);vm.runInContext(reviewActions+source.slice(start,end),scope);return {scope,node,roster};
}
let {scope,node,roster}=context();
const day2=JSON.stringify(scope.store.event.groupSetup.day2);
scope.openArrangedTeamImport(1);
assert.match(node('#modalContent').innerHTML,/class="primary" id="previewArrangedTeams">Review Draw<\/button><span>then click<\/span><button[^>]+class="soft" id="applyArrangedTeams" disabled/);
assert.doesNotMatch(node('#modalContent').innerHTML,/For 4BBB/);
node('#arrangedTeamList').value=roster.toReversed().map(p=>p.name).join('\n');
node('#previewArrangedTeams').onclick();
assert.equal(node('#previewArrangedTeams').className,'soft');
assert.equal(node('#applyArrangedTeams').className,'primary');
assert.equal(node('#applyArrangedTeams').disabled,false);
assert.match(node('#arrangedTeamPreview').innerHTML,/Player 7 · Player 6 · Player 5 · Player 4/);
node('#applyArrangedTeams').onclick();
assert.deepEqual(JSON.parse(JSON.stringify(scope.store.event.groupSetup.day1.groups)),[['7','6','5','4'],['3','2','1','0']]);assert.equal(scope.store.event.drawMode,'manual');assert.equal(scope.store.event.groupSetup.day1.saved,false);assert.equal(JSON.stringify(scope.store.event.groupSetup.day2),day2);assert.equal(scope.writes,1);assert.equal(scope.rendered,1);
({scope,node,roster}=context());const original=JSON.stringify(scope.store.event);scope.openArrangedTeamImport(1);node('#arrangedTeamList').value=roster.map(p=>p.name).join('\n');node('#previewArrangedTeams').onclick();scope.failWrite=true;node('#applyArrangedTeams').onclick();assert.equal(JSON.stringify(scope.store.event),original);assert.match(node('#arrangedTeamError').textContent,/previous teams have been restored/);
for(const guard of ['saved','locked','scored']){({scope,node}=context());if(guard==='saved')scope.store.event.groupSetup.day1.saved=true;else if(guard==='locked')scope.store.event.locked=true;else scope.scored={hole:1};scope.openArrangedTeamImport(1);assert.equal(node('#modalContent').innerHTML,'');assert.equal(scope.writes,0);}
({scope,node,roster}=context());scope.openArrangedTeamImport(1);node('#arrangedTeamList').value=roster.map(p=>p.name).join('\n');node('#previewArrangedTeams').onclick();node('#arrangedTeamList').value='Unknown';node('#arrangedTeamList').oninput();assert.equal(node('#applyArrangedTeams').disabled,true);assert.equal(node('#previewArrangedTeams').className,'primary');assert.equal(node('#applyArrangedTeams').className,'soft');node('#applyArrangedTeams').onclick();assert.equal(scope.writes,0);
({scope,node,roster}=context());scope.openArrangedTeamImport(1);node('#arrangedTeamList').value=roster.map(p=>p.name).join('\n');node('#previewArrangedTeams').onclick();scope.store.event.groupSetup.day1={groups:[],saved:false};node('#applyArrangedTeams').onclick();assert.equal(scope.writes,0);assert.match(node('#arrangedTeamError').textContent,/teams changed/);
console.log('Real team-import actions: preview/apply order, selected-day isolation, locked/saved/scored protection, stale-preview checks, and rollback passed.');

({scope,node,roster}=context());
scope.store.event.eventRoster=roster.toReversed().map(p=>({...p,details:{teamNumber:Number(p.id)<4?' Team 1 ':'2'}}));
scope.openArrangedTeamImport(1,true);
node('#previewArrangedTeams').onclick();
assert.equal(node('#applyArrangedTeams').disabled,false);
node('#applyArrangedTeams').onclick();
assert.deepEqual(JSON.parse(JSON.stringify(scope.store.event.groupSetup.day1.groups)),[['3','2','1','0'],['7','6','5','4']]);
scope.store.event.eventRoster[0].details.teamNumber='Team 2A';
assert.throws(()=>scope.customerTeamsForDay(scope.store.event,1),/needs a valid Team Number/);

const headingStart=source.indexOf('    if ($("#teamsPageHeading")) $("#teamsPageHeading").textContent = `Groups and Teams');
const headingEnd=source.indexOf('    host.innerHTML = `<div class="teamsTop">',headingStart);
assert(headingStart>=0&&headingEnd>headingStart);
const headingCode=source.slice(headingStart,headingEnd);
const labels={'#teamsPageHeading':{},'#teamsPageInstructions':{}};
const headingContext={$:id=>labels[id],store:{event:{days:1}},day:1,cname:'Mollymook GC',ids:Array(143),method:'shotgun',locked:false,competitionIsOn:()=>false};
vm.runInNewContext('{'+headingCode+'}',headingContext);
assert.equal(labels['#teamsPageHeading'].textContent,'Groups and Teams Mollymook GC · 143 positions · Shotgun');
assert.equal(labels['#teamsPageInstructions'].textContent,'Set the playing groups and starting positions.');
headingContext.store.event.days=2;
headingContext.competitionIsOn=id=>id==='fourball';
vm.runInNewContext('{'+headingCode+'}',headingContext);
assert.match(labels['#teamsPageHeading'].textContent,/Day 1/);
assert.match(labels['#teamsPageInstructions'].textContent,/4BBB partners/);
