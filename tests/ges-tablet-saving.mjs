import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import {compactWorkspace,restoreWorkspace,stageDraft} from '../products/golf-event-scorer-assets/storage-maintenance.mjs';
const event={workspaceId:'draft-1',name:'Training',scoring:{day1:{p:{1:{gross:4}}}}};
const store={event:structuredClone(event),activeEventId:'draft-1',eventWorkspace:[{id:'draft-1',event:structuredClone(event)},{id:'separate',event:{name:'Training',workspaceId:'separate'}}],players:[{id:'p'}],courses:[{id:'c'}]};
const compact=compactWorkspace(store);assert.equal(compact.event,null);assert.deepEqual(compactWorkspace(compact),compact);assert.equal(compact.eventWorkspace.length,2);assert.deepEqual(restoreWorkspace(JSON.parse(JSON.stringify(compact))),store);assert.deepEqual(store.event,event);
// A freshly read cloud score must remain if the workspace copy is still older.
store.event.scoring.day1.p[1].gross=5;assert.equal(compactWorkspace(store).event.scoring.day1.p[1].gross,5);
// Closing before the upload timer fires still leaves the exact latest plan.
const records={},plan={workspaceId:'draft-1',name:'Training',days:1,course1:'c',competitions:['single']},courses=[{id:'c',planningReady:true,name:'Used',details:{par:[4]}},{id:'unused',planningReady:true,details:{par:[5]}}];
stageDraft(records,'online-draft',{revision:2},plan,courses);plan.name='After staging';assert.equal(records['online-draft'].pending.event.name,'Training');assert.equal(records['online-draft'].pending.courseSnapshots.length,1);assert.equal(records['online-draft'].base.revision,2);
stageDraft(records,'online-draft',{revision:2},{...plan,name:'Latest'},courses);assert.equal(Object.keys(records).length,1);assert.equal(records['online-draft'].pending.event.name,'Latest');
// Exercise the real generated writer: one primary atomic write, no new journal,
// and a stale tab cannot overwrite the compact record.
const app=fs.readFileSync('dist/golf-event-scorer/app.js','utf8');function fn(name){const a=app.indexOf('  function '+name+'('),b=app.indexOf('\n  function ',a+5);return app.slice(a,b);}
let lease='current',writes=0,superseded=0;const memory=new Map();
const ctx={store,appTabId:'current',AWAY_GOLF_WRITER_LEASE_KEY:'lease',AWAY_GOLF_WORKSPACE_JOURNAL_KEY:'journal',workspaceShrinkAuthorised:false,restoreWorkspaceFromJournalIfShrunk(){},readWorkspaceJournal:()=>null,markSupersededTab:()=>superseded++,localStorage:{getItem:k=>k==='lease'?lease:memory.get(k),removeItem:k=>memory.delete(k)},GolfSafeCloud:{storageWrite:(k,v)=>{writes++;memory.set(k,v);}},window:{GES_STORAGE:{compactWorkspace}}};vm.createContext(ctx);vm.runInContext(fn('writeWorkspaceJournal')+fn('writeLocalStore').split('  window.addEventListener')[0],ctx);assert(ctx.writeLocalStore());assert.equal(writes,1);assert(!memory.has('journal'));lease='other';assert.equal(ctx.writeLocalStore(),false);assert.equal(writes,1);assert.equal(superseded,1);
console.log('Tablet saving passed: compact round-trip, separate draft identities, immediate recovery before upload and stale-tab rejection.');
