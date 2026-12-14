import assert from 'node:assert/strict';
import {maintainStorage,retireLocalEvent,releaseVerifiedDrafts} from '../products/golf-event-scorer-assets/storage-maintenance.mjs';
class Storage { map=new Map();get length(){return this.map.size;}key(i){return [...this.map.keys()][i];}getItem(k){return this.map.get(k)??null;}setItem(k,v){this.map.set(k,v);}removeItem(k){this.map.delete(k);}put(k,v){this.setItem(k,JSON.stringify(v));}get(k){return JSON.parse(this.getItem(k));}}
const event={workspaceId:'one',name:'Same title',scoring:{a:[1,2,3]},status:'complete',finalResults:{cloudAcceptedAt:'2026-11-04'}},cloud={eventId:'live',role:'organiser'};
const primary={event:null,eventWorkspace:[{id:'one',event,cloud}],players:[{id:'p'}],courses:[{id:'c'}]};
const s=new Storage();s.put('golfEventScorer13:g',primary);s.put('golfEventScorer13',primary);s.put('golfEventScorerWorkspaceJournalV1:g',{data:{event:null,eventWorkspace:primary.eventWorkspace}});s.put('golfEventScorerBeforeLeavingPlayerEvent',{event,cloud});
s.put('gesSafeDrafts.v1',{old:{base:{},savedAt:1},pending:{base:{},pending:{event},savedAt:1},conflict:{conflictId:'x',savedAt:1},unverified:{base:{}}});
const result=maintainStorage(s,8*86400000);assert(result.freed>0);assert.equal(s.getItem('golfEventScorerWorkspaceJournalV1:g'),null);assert.equal(s.get('golfEventScorer13').eventWorkspace.length,0);assert.equal(s.get('golfEventScorerBeforeLeavingPlayerEvent').eventReference,'one');assert.equal(s.get('golfEventScorer13:g').eventWorkspace.length,1);assert.equal(s.get('gesSafeDrafts.v1').old,undefined);assert(s.get('gesSafeDrafts.v1').pending.pending);assert(s.get('gesSafeDrafts.v1').unverified);
// Different scores, missing richer cards and same-name different identities are unique.
const unique=new Storage();unique.put('golfEventScorer13',primary);unique.put('golfEventScorer13:g',{...primary,eventWorkspace:[{id:'one',event:{...event,scoring:{a:[9]}}}]});unique.put('golfEventScorerWorkspaceJournalV1:g',{data:primary});maintainStorage(unique);assert.equal(unique.get('golfEventScorer13').eventWorkspace.length,1);assert(unique.getItem('golfEventScorerWorkspaceJournalV1:g'));
// The open player connection is never discarded as a legacy duplicate.
unique.put('golfEventScorer13',{...primary,event,cloud});maintainStorage(unique);assert(unique.get('golfEventScorer13').event);
// Authenticated matching baselines can be released, pending/conflict/different cannot.
releaseVerifiedDrafts([{id:'unverified',planning_data:{}},{id:'pending',planning_data:{}}],s);assert.equal(s.get('gesSafeDrafts.v1').unverified,undefined);assert(s.get('gesSafeDrafts.v1').pending);
s.put('golfSafeSaves.v1',{'live:score:1:p':{pending:{score:4}}});assert(retireLocalEvent({workspaceId:'one'},s).protected);assert.equal(s.get('golfEventScorer13:g').eventWorkspace.length,1);
s.put('golfSafeSaves.v1',{});assert(!retireLocalEvent({workspaceId:'one'},s).protected);assert.equal(s.get('golfEventScorer13:g').eventWorkspace.length,0);assert.deepEqual(s.get('golfEventScorer13:g').players,primary.players);assert.deepEqual(s.get('golfEventScorer13:g').courses,primary.courses);
const corrupt=new Storage();corrupt.setItem('golfSafeSaves.v1','bad json');corrupt.put('golfEventScorer13:g',primary);assert(retireLocalEvent({workspaceId:'one',deleted:true},corrupt).protected);assert.equal(corrupt.get('golfEventScorer13:g').eventWorkspace.length,1);
console.log('GES retention: duplicates compacted; distinct scores, open player state, pending/conflict/unverified data protected; verified archive removes event copies and keeps roster/cards.');
// Compaction retains any unique course/player details from an exit backup.
const uniqueDetails=new Storage();uniqueDetails.put('golfEventScorer13:g',primary);uniqueDetails.put('golfEventScorerBeforeLeavingPlayerEvent',{event,cloud,courses:[{id:'unique-card',par:72}],players:[{id:'unique-player'}]});maintainStorage(uniqueDetails);assert.equal(uniqueDetails.get('golfEventScorerBeforeLeavingPlayerEvent').courses[0].id,'unique-card');assert.equal(uniqueDetails.get('golfEventScorerBeforeLeavingPlayerEvent').players[0].id,'unique-player');assert.equal(maintainStorage(uniqueDetails).freed,0);

const legacyScores=new Storage();legacyScores.put('golfEventScorer13:g',{eventWorkspace:[{id:'one',event:{...event,finalResults:null},cloud}]});assert(retireLocalEvent({workspaceId:'one'},legacyScores).protected);assert.equal(legacyScores.get('golfEventScorer13:g').eventWorkspace.length,1);

// A matching server finalisation receipt permits removing obsolete pending copies.
const finishedCopies=new Storage();finishedCopies.put('golfEventScorer13:g',{...primary,eventWorkspace:[{id:'one',event:{...event,finalResults:null},cloud}]});finishedCopies.put('gesSafeDrafts.v1',{draft:{pending:{event}},other:{pending:{event:{name:'Other event'}}}});finishedCopies.put('golfSafeSaves.v1',{'live:score:1:p':{pending:{score:99},conflict:{id:'old'}}});
assert(retireLocalEvent({liveId:'live',draftId:'draft',workspaceId:'one',finishedReceipt:{schema:2,eventId:'different'}},finishedCopies).protected);
assert(!retireLocalEvent({liveId:'live',draftId:'draft',workspaceId:'one',finishedReceipt:{schema:2,eventId:'live'}},finishedCopies).protected);
assert.equal(finishedCopies.get('golfEventScorer13:g').eventWorkspace.length,0);assert.equal(finishedCopies.get('gesSafeDrafts.v1').draft,undefined);assert(finishedCopies.get('gesSafeDrafts.v1').other.pending);assert.deepEqual(finishedCopies.get('golfSafeSaves.v1'),{});
