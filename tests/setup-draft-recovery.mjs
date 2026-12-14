import {australianDateTime} from '../products/golf-event-scorer-assets/date-format.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {SetupDraftStore,importCourseList} from '../products/golf-event-scorer-assets/setup-draft.mjs';
import {qualifierListKey} from '../products/golf-event-scorer-assets/qualifier-import.mjs';
import {allowsGenericHandicap} from '../products/golf-event-scorer-assets/event-player-list.mjs';
import {mountPlayerList} from '../products/golf-event-scorer-assets/player-list.mjs';
class Element{
 constructor(tag='div'){this.tagName=tag.toUpperCase();this.children=[];this.value='';this.textContent='';this.hidden=false;this.checked=false;this.dataset={};this.classList={add(){},remove(){},toggle(){}};}
 append(...items){for(const n of items){n.parentElement=this;this.children.push(n);}}
 prepend(...items){for(const n of items)n.parentElement=this;this.children.unshift(...items);}
 replaceChildren(...items){this.children=[];this.append(...items);}
 remove(){this.parentElement.children=this.parentElement.children.filter(n=>n!==this);}
 setAttribute(k,v){this[k]=v;}removeAttribute(k){delete this[k];}focus(){}scrollIntoView(){}
}
globalThis.document={createElement:tag=>new Element(tag)};
const memory=new Map(),storage={getItem:k=>memory.get(k)||null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
let store=new SetupDraftStore(()=>storage);const nodes=new Map(),node=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);};
const boxes=[{value:'known',checked:true},{value:'other',checked:false}];node('courseOptions').querySelectorAll=()=>boxes;
const roster=Array.from({length:20},(_,i)=>({firstName:'Player',lastName:String(i+1),registration:'000'+(1000+i)}));
const ctx={allowsGenericHandicap,australianDateTime,qualifierListKey,localStorage:storage,show:(id,visible)=>{node(id).hidden=!visible;},setupDrafts:store,setupScope:{user:'a',group:'g',revision:1},setupUserId:'a',setupDirty:true,restoringSetup:false,Date,Set,Number,URLSearchParams,structuredClone,$:node,checked:()=>boxes.filter(b=>b.checked).map(b=>b.value),updateCount(){},setupSubmitState:value=>ctx.awaiting=value,mountPlayerList};
ctx.setupPlayers=mountPlayerList(node('setupPlayers'),roster,{pasteText:'Unadded Person 00123'});node('setupGroupName').value='Our Golf Group';node('golferCount').value='20';node('additionalCourses').value='Missing Course';node('coursePaste').value='Another Course\nThird Course';
vm.createContext(ctx);const source=fs.readFileSync('products/golf-event-scorer-assets/groups.mjs','utf8');
for(const name of ['setupIntakeKey','setupIntake','renderSetupIntake','saveSetupIntake','setupSnapshot','saveSetupDraft','restoreSetupValues','restoreSetupDraft']){const a=source.indexOf('function '+name+'('),b=source.indexOf('\nfunction ',a+10);assert(a>=0,name);vm.runInContext(source.slice(a,b),ctx);}
node('setupEventType').value='golf';storage.setItem(qualifierListKey('a','g'),JSON.stringify({qualifiers:'Name\tSeed\nAnother Player\t1'}));ctx.saveSetupDraft();assert.equal(store.load('a','g').players.length,20);assert.equal(store.load('b','g'),null);assert.equal(store.load('a','other'),null);
// A new store simulates losing the whole document, not just switching focus.
ctx.setupDrafts=new SetupDraftStore(()=>storage);ctx.setupPlayers.dispose();ctx.setupPlayers=mountPlayerList(node('setupPlayers'),[]);for(const key of ['setupGroupName','golferCount','additionalCourses','coursePaste'])node(key).value='';boxes[0].checked=false;
const group={id:'g',setup_revision:1,group_name_pending:true};ctx.restoreSetupDraft(group);
assert.equal(node('setupGroupName').value,'Our Golf Group');assert.equal(node('setupEventType').value,'golf');assert.match(ctx.setupDrafts.load('a','g').qualifierPaste,/Another Player/);assert.equal(node('golferCount').value,'20');assert.equal(ctx.setupPlayers.read(20).length,20);assert.equal(ctx.setupPlayers.read(20)[0].registration,'0001000');assert.equal(ctx.setupPlayers.draft().playerPaste,'Unadded Person 00123');assert.equal(node('coursePaste').value,'Another Course\nThird Course');assert(boxes[0].checked);
// Partial rows are preserved without forcing submission validation.
const partial=mountPlayerList(new Element(),[{firstName:'Unfinished',lastName:'',registration:'',handicapMode:'insert'}]);assert.throws(()=>partial.read(20));assert.equal(partial.draft().players[0].handicapMode,'insert');const recovered=mountPlayerList(new Element(),partial.draft().players);assert.equal(recovered.draft().players[0].firstName,'Unfinished');
// A changed cloud revision never silently receives old local values.
node('setupGroupName').value='Current cloud name';ctx.restoreSetupDraft({...group,setup_revision:2});assert.equal(node('setupGroupName').value,'Current cloud name');assert.equal(node('restoreSetupDraft').hidden,false);node('restoreSetupDraft').onclick();assert.equal(node('setupGroupName').value,'Our Golf Group');assert.equal(JSON.parse(storage.getItem('gesSetupDraft:a:g:previous')).baseRevision,1);
// Actual submit handler: failed requests retain the draft; confirmed success clears it.
let submit;ctx.bindForm=(id,handler)=>submit=handler;ctx.current=()=>({...group,setup_revision:2});ctx.api={submitSetup:async()=>{throw Error('Network unavailable');}};ctx.refresh=async()=>ctx.setupSubmitState(true);ctx.message=()=>{};
const a=source.indexOf(" bindForm('submitSetup',"),b=source.indexOf("\n $('addPastedCourses')",a);vm.runInContext(source.slice(a,b),ctx);await assert.rejects(submit(),/Network unavailable/);assert.equal(ctx.setupDrafts.load('a','g').players.length,20);assert.equal(node('submitSetup').inert,false);ctx.api.submitSetup=async()=>{};await submit();assert.equal(ctx.setupDrafts.load('a','g'),null);assert.equal(ctx.awaiting,true);
const limited=new SetupDraftStore(()=>({getItem:()=>null,setItem:()=>{throw Error('Storage full');}}));assert.equal(limited.save('a','g',1,{players:roster}).persisted,false);assert.equal(limited.load('a','g').players.length,20);
// Paste twenty courses; names outside the catalogue become owner review requests.
const catalogue=[{id:'known',name:'Known Course'},{id:'second',name:'Second Course'}],text=['Course Name\tLocation','Known Course','Second Course',...Array.from({length:18},(_,i)=>'New Course '+(i+1)+'\tNSW')].join('\n');const imported=importCourseList(text,catalogue);assert.deepEqual(imported.matchedIds,['known','second']);assert.equal(imported.added,18);assert.equal(imported.additional.split('\n').length,18);assert.equal(importCourseList('New Course 1\tNSW',catalogue,imported.additional).added,0);assert.equal(importCourseList('Same Name',[{id:'x',name:'Same Name'},{id:'y',name:'Same Name'}]).added,1);assert.throws(()=>importCourseList('Course '+ 'X'.repeat(2001),catalogue),/kept/);
assert(source.includes('function resetPrivate(){saveSetupDraft();'));assert(source.includes('async function loadGroup(){saveSetupDraft();'));assert(source.includes("window.addEventListener('pagehide'"));
assert.match(source,/function renderSetup\(g,activePlayers=\[\]\)/);assert.match(source,/limit:\(\)=>active\?g\.golfer_count/);assert.match(source,/api\.importPlayers\(g\.id,list\)/);assert.match(source,/Player access is managed directly in Group Players and is not part of this group-size or course-access approval/);assert.match(source,/setupSubmitState\(awaiting,active=false,changed=false\).*b\.hidden=active&&!changed/);const setupHtml=fs.readFileSync('products/golf-event-scorer-assets/groups.html','utf8');assert.match(setupHtml,/id="saveSetupPlayers">Save to Permanent Player’s Group/);assert.match(source,/new course access starts only after approval/i);
node('setupEventType').value='';
ctx.renderSetupIntake({...group,setup_status:'active'});
assert(node('chooseMatchPlay').hidden);
assert(!node('setupOpenMatch').hidden);
assert.equal(node('setupOpenMatch').href,'matchplay.html?group=g');
assert.equal(node('chooseStrokePlay').textContent,'Construct a Stroke Play Event');
assert(node('eventStrokePlayers').hidden);
node('setupEventType').value='golf';
ctx.renderSetupIntake({...group,setup_status:'active'});
assert(!node('eventStrokePlayers').hidden);
assert.equal(node('chooseStrokePlay')['aria-expanded'],'true');

console.log('Passed: full setup survives document recreation, all 20 IDs and legacy qualifier backup and player paste buffers, partial rows, account/group isolation, stale-cloud review, failed/successful submissions, storage failure and 20-course spreadsheet import.');

const retired=importCourseList('Oatlands Test Card',[{id:'retired',name:'Oatlands Test Card',details:{available:false}}]);assert.deepEqual(retired.matchedIds,[]);assert.equal(retired.added,1,'inactive names need owner review instead of automatic selection');
