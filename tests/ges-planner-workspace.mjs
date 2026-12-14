import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {linkedDraft,workspaceRows,workspaceTarget,assertPlanIdentity,eventManagementTarget,newestDrafts} from '../products/golf-event-scorer-assets/planner-workspace.mjs';
import * as teamImport from '../products/golf-event-scorer-assets/prearranged-teams.mjs';
import * as tabletStorage from '../products/golf-event-scorer-assets/storage-maintenance.mjs';
const clone=structuredClone;
const plan=(workspaceId,name,course1='killara')=>({workspaceId,name,course1,days:1,date:'2026-11-04',fieldSize:17,draftStep:1,competitions:[],startMethods:{day1:'single'}});
const localA={id:'a',event:plan('a','Test - Training Event')},localB={id:'b',event:plan('b','Test - App Training Event')};
const onlineA={id:'online-a',name:localA.event.name,event_date:localA.event.date,field_size:17,status:'draft',revision:1,planning_data:{event:clone(localA.event)}};
assert.equal(linkedDraft(localA,[onlineA]).id,'online-a');
assert.equal(linkedDraft({...localA,id:'other',event:plan('other',localA.event.name)},[onlineA]),null);
assert.equal(linkedDraft({...localA,draftId:'missing'},[onlineA]),null);
assert.equal(workspaceRows([localA,localB],[onlineA]).length,2);
assert.equal(workspaceRows([localA],[onlineA,{...onlineA,id:'other',planning_data:{}}]).length,2);
assert.match(workspaceTarget('g',localA),/workspace=a/);assert(!workspaceTarget('g',localA).includes('new='));
assert.equal(workspaceTarget('g',null,onlineA),'planner.html?group=g&event=online-a');
assert.throws(()=>assertPlanIdentity(localB.event,'a'),/different event/);

// Exercise the real startup hooks with a stale active pointer and two distinct
// named drafts: visiting the library never starts or saves a fresh event.
function boot(extra={}){
 const initial=clone({event:localB.event,eventWorkspace:[localA,localB],activeEventId:'b'});
 const nodes={};const node=q=>nodes[q]||={disabled:false,classList:{add(){},remove(){},contains(){return false;}}};
 const ctx={group:{id:'g',name:'STAGS'},players:[],courses:[],events:[],library:true,workspaceRows,workspaceTarget,...extra};
 const scope={URLSearchParams,location:{search:extra.search||''},window:{GES_PLANNER_CONTEXT:ctx},store:initial,W:{event:{},step:1},document:{body:{classList:{add(){}}}},$:node,sessionStorage:{setItem(){}},uid:()=> 'new-id',structuredClone,Date,alert(){},nav(){},captureCurrentEvent(){if(scope.store.event){let r=scope.store.eventWorkspace.find(r=>r.id===scope.store.event.workspaceId);if(!r)scope.store.eventWorkspace.push(r={id:scope.store.event.workspaceId});r.event=clone(scope.store.event);scope.store.activeEventId=r.id;}},openWizard(){scope.opened=(scope.opened||0)+1;scope.W={event:plan('','', 'federal'),newEvent:true,invites:new Map()};},reopenEventPlan(){scope.reopened=(scope.reopened||0)+1;scope.W={event:clone(scope.store.event),newEvent:false};},gesViewEarlierCopy(row){scope.earlierViewed=row.draft.id;},openMyEvents(){scope.libraryOpened=(scope.libraryOpened||0)+1;},setTimeout:fn=>fn(),renderWizard(){},gesOpenNewEvent(){},writeLocalStore:()=>true,GolfSafeCloud:{merge:(a,b,c)=>({data:clone(c)})}};
 vm.createContext(scope);vm.runInContext(fs.readFileSync('products/golf-event-scorer-workspace.js','utf8').split('  function gesOpenNewEvent()')[0],scope);vm.runInContext(fs.readFileSync('products/golf-event-scorer-planner-hooks.js','utf8'),scope);return scope;
}
let s=boot();assert.equal(s.opened,undefined);assert.equal(s.libraryOpened,1);assert.equal(s.store.eventWorkspace.length,2);assert.equal(s.store.event,null);
const priorPlayer={id:'prior',name:'Prior Player',active:true};
s=boot({library:false,newEvent:true,players:[priorPlayer],eventRoster:[]});
assert.equal(s.opened,1);assert.equal(s.W.event.name,'');assert.equal(s.store.players.length,0);
assert.equal(s.store.eventWorkspace.length,2);assert.equal(s.W.event.workspaceId,'new-id');
s.$('#cancelWizard').onclick();assert.equal(s.libraryOpened,1);assert.equal(s.store.eventWorkspace.length,2);
const pastedPlayer={id:'pasted',name:'Pasted Player',active:true,ga:12};
s=boot({library:false,newEvent:true,players:[priorPlayer],eventRoster:[pastedPlayer]});
assert.deepEqual(s.W.event.eventRoster,[pastedPlayer]);
assert.equal(s.store.players[0].id,'pasted');assert.equal(s.W.invites.get('pasted'),'accepted');
s=boot({library:false,localRecord:clone(localB)});assert.equal(s.reopened,1);assert.equal(s.W.event.name,localB.event.name);assert.equal(s.W.event.course1,'killara');assert.equal(s.W.event.fieldSize,17);assert.equal(s.W.event.date,'2026-11-04');
s=boot({library:false,event:clone(onlineA)});assert.equal(s.W.event.name,localA.event.name);assert.equal(s.store.activeEventId,'a');assert.equal(s.store.eventWorkspace.find(r=>r.id==='a').draftId,'online-a');

// Run the actual account planner module against a deterministic in-memory API.
// No customers, invitations or live records are changed by these tests.
const source=fs.readFileSync('products/golf-event-scorer-assets/planner.mjs','utf8').replace(/^import .*;\n/gm,'').replace("await import('./app.js');",'');
async function accountPlanner(search,records=[localA,localB],online=[onlineA],published=[]){
 const state=new Map([['golfEventScorer13:g',JSON.stringify({eventWorkspace:clone(records)})]]),rows=clone(online),writes=[];let creates=0;
 const api={publicationForDraft:async(group,draftId)=>{assert.equal(group,'g');return published.find(row=>row.draft_id===draftId)||null;},groups:async()=>[{id:'g',name:'STAGS',enabled:true,setup_status:'active',golfer_count:18}],players:async()=>[],courses:async()=>[{id:'killara',name:'Killara',planningReady:true},{id:'federal',name:'Federal',planningReady:true}],events:async()=>clone(rows),courseRequests:async()=>[],isOwner:async()=>false,createEvent:async(group,name,date,size)=>{creates++;const id='created-'+creates;rows.push({id,name,event_date:date,field_size:size,status:'draft',revision:1,planning_data:{}});return id;},saveEvent:async row=>{writes.push(clone(row));const i=rows.findIndex(x=>x.id===row.id);rows[i]={...clone(row),revision:row.revision+1};return rows[i].revision;}};
 const el=()=>({classList:{add(){}},append(){},replaceChildren(){},hidden:false});const banner=el();
 const scope={teamImport,startUpdateCheck(){},maintainStorage(){},retireLocalEvent(){},tabletStorage,linkedDraft,workspaceRows,workspaceTarget,assertPlanIdentity,eventManagementTarget,newestDrafts,createGroupApi:()=>api,validateAccountConfig:()=>({url:'test',key:'test'}),requestedCourseRows:(_,courses)=>courses,URL,URLSearchParams,structuredClone,JSON,Date,setTimeout:()=>1,clearTimeout(){},setInterval(){},confirm:()=>false,localStorage:{getItem:k=>state.get(k)??null,setItem:(k,v)=>state.set(k,v)},strokeIntakeKey:(user,group)=>user+':'+group,sessionStorage:{getItem:key=>key==='gesSelectedGroup'?'g':null,removeItem(){}},location:{search,href:'https://example.test/planner.html'+search},history:{replaceState(){}},document:{hidden:false,getElementById:()=>banner,createElement:el,createTextNode:s=>s,querySelectorAll:()=>[],addEventListener(){}}};
 scope.window={GES_ACCOUNT_CONFIG:{},supabase:{createClient:()=>({auth:{getUser:async()=>({data:{user:{id:'user'}}})}})},AwayCloud:{loadRecentOwnedEvents:async()=>published,loadPastOwnedEvents:async()=>[],organiserRoleCodes:async id=>{assert.equal(id,'live-a');return {playerCode:'P12345',spectatorCode:'ABC123'};}}};
 vm.createContext(scope);vm.runInContext(fs.readFileSync('safe-cloud.js','utf8'),scope);scope.GolfSafeCloud={...scope.window.GolfSafeCloud,storageWrite:(k,v)=>state.set(k,v),reportStatus(){}};
 await vm.runInContext('(async()=>{'+source+'})()',scope);
 if(search.includes('intake=1')&&!scope.window.GES_PLANNER_CONTEXT)return {error:banner.textContent};
 assert.ok(scope.window.GES_PLANNER_CONTEXT,banner.textContent);return {ctx:scope.window.GES_PLANNER_CONTEXT,rows,writes,creates:()=>creates,state};
}
assert.match((await accountPlanner('?group=g&new=1&intake=1')).error,/event player list is missing/);
let test=await accountPlanner('?group=g');assert.equal(test.ctx.library,true);assert.equal(test.creates(),0);assert.equal(test.ctx.events.length,1);
// Opening a locally saved draft with no cloud row and renaming it saves one
// cloud draft. Repeated explicit/autosaves never create a second identity.
test=await accountPlanner('?group=g&workspace=b');assert.equal(test.ctx.event,null);assert.equal(test.ctx.selectedWorkspaceId,'b');
await test.ctx.save({...localB.event,name:'Renamed App Training'});await test.ctx.save({...localB.event,name:'Renamed Again'});assert.equal(test.creates(),1);assert.equal(test.rows.length,2);assert.equal(test.rows[0].name,localA.event.name);assert.equal(test.rows[1].name,'Renamed Again');assert.equal(test.rows[1].planning_data.event.workspaceId,'b');
assert.throws(()=>test.ctx.save(localA.event),/different event/);assert.equal(test.rows[0].name,localA.event.name);
// Open an online-linked local record: save the same online ID, preserve another
// event and merge an independent edit made on a second organiser device.
const changed=clone(onlineA);changed.planning_data.event.specialRules='New online rule';
test=await accountPlanner('?group=g&workspace=a',[localA,localB],[changed]);await test.ctx.save({...localA.event,name:'Edited existing event'});assert.equal(test.creates(),0);assert.equal(test.rows.length,1);assert.equal(test.rows[0].id,'online-a');assert.equal(test.rows[0].planning_data.event.specialRules,'New online rule');assert.equal(test.rows[0].name,'Edited existing event');
console.log('Planner route and save isolation passed: library/new/cancel, stale active pointer, restored name/date/course/field, local-to-online binding, repeated saves, separate drafts and independent remote edits.');

// Viewing a historical online copy cannot replace the current device plan or save over it.
const previous=clone(onlineA);previous.id='older-online';previous.updated_at='2026-11-04T01:00:00Z';
const newest=clone(onlineA);newest.updated_at='2026-11-05T01:00:00Z';
test=await accountPlanner('?group=g&event=older-online',[localA,localB],[previous,newest]);
assert.equal(test.ctx.historicalCopy,true);assert.equal(test.ctx.library,true);assert.throws(()=>test.ctx.save(localA.event),/Earlier saved copies/);
s=boot({library:true,historicalCopy:true,event:previous});assert.equal(s.earlierViewed,'older-online');assert.equal(s.store.event,null);assert.equal(s.store.eventWorkspace.find(r=>r.id==='b').event.name,localB.event.name);

// Reopening a published event restores both roles from the organiser lookup.
const publishedDraft=clone(onlineA);
publishedDraft.planning_data.event.joiningProtocol='role-codes';
const liveRow={id:'live-a',draft_id:publishedDraft.id,status:'locked',join_code:'ABC123'};
const publishedTest=await accountPlanner('?group=g&event=online-a',[],[publishedDraft],[liveRow]);
const reopenedPublished=boot({...publishedTest.ctx,library:false});
assert.equal(reopenedPublished.store.cloud.joinCode,'P12345');
assert.equal(reopenedPublished.store.cloud.spectatorCode,'ABC123');
