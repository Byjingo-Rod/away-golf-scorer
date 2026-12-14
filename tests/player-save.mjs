import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {playerSavePlan,verifyPlayerSave,rosterSignature,saveNamedPlayerGroup} from '../products/golf-event-scorer-assets/player-save.mjs';
const incoming=Array.from({length:50},(_,i)=>({firstName:'Player',lastName:String(i+1),registration:String(100+i),gaCategory:i%2?'women':'men',noOfficialHandicap:false}));
const saved=incoming.slice(0,26).map((p,i)=>({id:'saved'+i,name:p.firstName+' '+p.lastName,active:true,details:{...p}}));
assert.deepEqual(playerSavePlan(incoming,saved,50),{added:24,total:50});
const mismatched=incoming.map(p=>({...p}));mismatched[0].registration='999';assert.throws(()=>playerSavePlan(mismatched,saved,50),/51 active players.*Player 1 \(entered 999; saved 100\)/);
assert.equal(rosterSignature(incoming),rosterSignature([...incoming].reverse()));assert.notEqual(rosterSignature(incoming),rosterSignature(mismatched));
assert.throws(()=>verifyPlayerSave(incoming,saved),/could not be confirmed for Player 27/);
const all=incoming.map((p,i)=>({id:'p'+i,name:p.firstName+' '+p.lastName,active:true,details:{...p}}));assert.equal(verifyPlayerSave(incoming,all),50);
assert.throws(()=>verifyPlayerSave(incoming,all.map((p,i)=>i? p:{...p,details:{...p.details,gaCategory:'women'}})),/could not be confirmed/);
assert.throws(()=>playerSavePlan(incoming,saved.map((p,i)=>i?p:{...p,active:false}),50),/inactive/);
const guests=[{firstName:'Test',lastName:'Guest',registration:'',noOfficialHandicap:true}];assert.equal(playerSavePlan(guests,[{id:'g',name:'Test Guest',active:true,details:guests[0]}],50).added,0);
// Exercise the actual Save button workflow: a failed preflight never calls import,
// and a successful import is not acknowledged until all 50 are read back online.
const source=fs.readFileSync('products/golf-event-scorer-assets/groups.mjs','utf8');const saveStart=source.indexOf("$('saveNamedPlayersAndContinue').onclick=");
const saveEnd=source.indexOf("\n bindForm('submitSetup'",saveStart);
assert(saveStart>=0&&saveEnd>saveStart);
const line=source.slice(saveStart,saveEnd);
async function run({rows=incoming,online=saved,readback=all,fail=null}={}){
 const elements=new Map(),el=id=>{if(!elements.has(id))elements.set(id,{textContent:'Save Player List',value:'Corporate Day',disabled:false,inert:false});return elements.get(id);};let calls=0,reads=0,drafts=0,refreshed=0,status='',message='',stored,handedOff,continued=false;
 const context={$:el,action:fn=>fn(),current:()=>({id:'group',setup_status:'active',golfer_count:50,setup_revision:1}),eventPlayers:{read:()=>rows},plannerNavigationReady:()=>true,strokeIntake:()=>({rows}),eventPlayerRows:(_rows,profiles)=>profiles,saveNamedPlayerGroup,localStorage:{getItem(){return null;},setItem(_key,value){stored=JSON.parse(value);}},writeStrokeIntake:(_group,_intake,_profiles,list)=>handedOff=list,location:{assign(){continued=true;}},permanentPlayers:[],show(){},setupSnapshot:()=>({players:rows}),setupReviewDirty:false,playerSavePlan,verifyPlayerSave,saveSetupDraft:()=>drafts++,playerSaveStatus:t=>status=t,api:{players:async()=>++reads===1?online:readback,importPlayers:async()=>{calls++;if(fail)throw Error(fail);return {added:24,existing:26};}},setupDrafts:{clear(){},save(){}},refresh:async()=>refreshed++,message:t=>message=t,setupUserId:'user',setupDirty:true,setupScope:{},rosterSaveInProgress:false};vm.runInNewContext(line,context);let error;try{await el('saveNamedPlayersAndContinue').onclick();}catch(e){error=e;}return {calls,reads,drafts,refreshed,status,message,error,context,elements,stored,handedOff,continued};
}
let result=await run({rows:mismatched});assert.equal(result.calls,0);assert.equal(result.error,undefined);assert.match(result.status,/51 active/);assert.equal(result.context.setupDirty,true);
result=await run();assert.equal(result.calls,1);assert.equal(result.reads,2);assert.equal(result.context.permanentPlayers.length,50);assert.equal(result.stored.playerLists[0].name,'Corporate Day');assert.equal(result.handedOff.id,result.stored.playerLists[0].id);assert.equal(result.continued,true);
result=await run({fail:'Network unavailable'});assert.equal(result.refreshed,0);assert.match(result.status,/Network unavailable/);assert.equal(result.elements.get('eventStrokePlayers').inert,false);
result=await run({readback:saved});assert.equal(result.refreshed,0);assert.equal(result.error,undefined);assert.match(result.status,/could not be confirmed/);assert.equal(result.continued,false);
console.log('50-player save: 26+24 verified; changed-ID overflow named; failures retain drafts; online readback required before success.');
const navStart=source.indexOf('function plannerNavigationReady()');
const navEnd=source.indexOf('function current()',navStart);
assert(navStart>=0&&navEnd>navStart);
const nav={rosterSaveInProgress:false,playerSaveStatus:t=>nav.status=t};
vm.runInNewContext(source.slice(navStart,navEnd)+';allowed=plannerNavigationReady()',nav);
assert.equal(nav.allowed,true);
nav.rosterSaveInProgress=true;
vm.runInNewContext('allowed=plannerNavigationReady()',nav);
assert.equal(nav.allowed,false);
assert.match(nav.status,/wait for the player save/);

const withGa=incoming.slice(0,23).map((row,i)=>({...row,ga:i===0?'+1.5':i===1?'0':'16.8'}));
assert.notEqual(rosterSignature(withGa),rosterSignature(withGa.map((row,i)=>i?row:{...row,ga:'+2'})));
