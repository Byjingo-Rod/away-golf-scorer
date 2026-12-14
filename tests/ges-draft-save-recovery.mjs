import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {assertPlanIdentity} from '../products/golf-event-scorer-assets/planner-workspace.mjs';
import {stageDraft,draftPayload} from '../products/golf-event-scorer-assets/storage-maintenance.mjs';
const source=fs.readFileSync('products/golf-event-scorer-assets/planner.mjs','utf8');
const start=source.indexOf('save:async plan=>{')+5,end=source.indexOf('\n const intakeKey=',start);
const handler=source.slice(start,end).trim().replace(/\}\};$/,'}');
const safe={window:{},localStorage:{getItem:()=>null,setItem(){}},setTimeout(){}};vm.createContext(safe);vm.runInContext(fs.readFileSync('safe-cloud.js','utf8'),safe);
const plan={workspaceId:'stable-local',name:'Training',date:'2026-11-05',days:1,course1:'c',fieldSize:8,deemedHandicapDraft:{alice:0,bob:-2,charlie:23}};
const courses=[{id:'c',planningReady:true,name:'Course',details:{par:[4]}}],draftState={};stageDraft(draftState,'local:g:stable-local',{},plan,courses);
let creates=0,failLoad=true,revision=1,online={};let gate=null,entered;
const context={event:null,courses,selectedWorkspaceId:plan.workspaceId};
const api={createEvent:async()=>{creates++;return 'online-id';},events:async()=>{if(failLoad){failLoad=false;return [];}return [{id:'online-id',planning_data:structuredClone(online),revision}];},saveEvent:async row=>{if(gate){entered();await gate;}online=structuredClone(row.planning_data);return ++revision;}};
const scope={assertPlanIdentity,events:[],tabletStorage:{draftPayload},context,api,group:{id:'g',golfer_count:16},draftState,activeDraftId:null,structuredClone,Date,URL,location:{href:'https://test/planner.html?new=1'},history:{replaceState(){}},persistDrafts(){},window:{},GolfSafeCloud:safe.window.GolfSafeCloud,draftControl:async()=>{throw Error('Unexpected conflict');},adoptDraftReview:async(id,data)=>data};vm.createContext(scope);vm.runInContext('savePlan=('+handler+');',scope);
await assert.rejects(scope.savePlan(plan),/Draft created online/);assert.equal(creates,1);assert.equal(draftState['local:g:stable-local'].createdEventId,'online-id');
await scope.savePlan(plan);assert.equal(creates,1);assert.equal(online.event.workspaceId,'stable-local');assert.deepEqual(online.event.deemedHandicapDraft,plan.deemedHandicapDraft);assert.equal(draftState['online-id'].pending,undefined);
// A later edit staged during an older upload must survive its acknowledgement.
const older={...plan,name:'Older edit'},latest={...plan,name:'Latest edit'};
stageDraft(draftState,'online-id',online,older,courses);let release;gate=new Promise(r=>release=r);const started=new Promise(r=>entered=r);const saving=scope.savePlan(older);await started;stageDraft(draftState,'online-id',online,latest,courses);release();await saving;gate=null;assert.equal(draftState['online-id'].pending.event.name,'Latest edit');await scope.savePlan(latest);assert.equal(online.event.name,'Latest edit');assert.equal(draftState['online-id'].pending,undefined);assert.equal(creates,1);
// A concurrent writer advances the draft after our read. Both conflict codes
// must reload and combine the independent note with this device's name edit.
const saveWithoutRace=api.saveEvent;
for(const code of ['PT409','40001']){
 let attempts=0;
 api.saveEvent=async row=>{if(!attempts++){online.event.notes='Other device '+code;revision++;throw Object.assign(Error('Draft changed'),{code});}assert.equal(row.revision,revision);return saveWithoutRace(row);};
 const edit={...structuredClone(online.event),name:'Recovered '+code};stageDraft(draftState,'online-id',online,edit,courses);
 await scope.savePlan(edit);assert.equal(attempts,2);assert.equal(online.event.name,edit.name);assert.equal(online.event.notes,'Other device '+code);assert.equal(draftState['online-id'].pending,undefined);
}
api.saveEvent=saveWithoutRace;
const readOnline=api.events,offlineEdit={...structuredClone(online.event),name:'Offline draft'};
stageDraft(draftState,'online-id',online,offlineEdit,courses);api.events=async()=>{throw Error('Offline');};
await assert.rejects(scope.savePlan(offlineEdit),/Offline/);assert.equal(draftState['online-id'].pending.event.name,'Offline draft');
api.events=readOnline;await scope.savePlan(offlineEdit);assert.equal(online.event.name,'Offline draft');assert.equal(draftState['online-id'].pending,undefined);assert.equal(creates,1);
// Reopening a device copy must keep the last acknowledged online baseline.
const publishedPlan={...plan,groupSetup:{},locked:false};
const devicePlan={...publishedPlan,groupSetup:{day1:{groups:[],starts:[],saved:false}}};
const savedEvent={id:'online-id',planning_data:{event:publishedPlan}};
const baselineStart=source.indexOf(' if(event){\n  // Keep the last online baseline');
const baselineEnd=source.indexOf(' const isOwner=',baselineStart);
assert(baselineStart>=0&&baselineEnd>baselineStart);
const reopened={event:structuredClone(savedEvent),localRecord:{event:devicePlan},draftState:{},structuredClone,persistDrafts(){}};
vm.runInNewContext(source.slice(baselineStart,baselineEnd),reopened);
const ready={...devicePlan,groupSetup:{day1:{groups:[['p1','p2','p3','p4']],starts:[1],saved:true}},locked:true};
const merged=safe.window.GolfSafeCloud.merge(reopened.draftState['online-id'].base,{event:ready},savedEvent.planning_data);
assert.equal(merged.conflicts.length,0);
assert(safe.window.GolfSafeCloud.equal(merged.data.event.groupSetup.day1.groups,ready.groupSetup.day1.groups));
assert.equal(merged.data.event.locked,true);
console.log('Draft recovery: one creation, immutable upload acknowledgement, PT409/legacy concurrent edits and offline retry preserve pending work.');
