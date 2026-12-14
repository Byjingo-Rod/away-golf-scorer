import assert from 'node:assert/strict';
import {isPurgeTestName,purgeDeletedTestEvent,purgeMissingTestCopies} from '../products/golf-event-scorer-assets/storage-maintenance.mjs';
class Storage{map=new Map;get length(){return this.map.size}key(i){return [...this.map.keys()][i]}getItem(k){return this.map.get(k)??null}setItem(k,v){this.map.set(k,String(v))}removeItem(k){this.map.delete(k)}}
for(const name of ['TEST – Connection Check','test Round','  TEST'])assert(isPurgeTestName(name));
for(const name of ['TESTING','Club TEST','DEMO'])assert(!isPurgeTestName(name));
const storage=new Storage,put=(k,v)=>storage.setItem(k,JSON.stringify(v)),get=k=>JSON.parse(storage.getItem(k));
const event={id:'workspace-test',name:'TEST – Connection Check',cloudEventId:'live-test',scoring:{1:{gross:5}}},other={id:'workspace-real',name:'Club championship',cloudEventId:'live-real'};
put('golfEventScorer13',{event,cloud:{eventId:'live-test'},players:[{id:'player',name:'Shared golfer'}],courses:[{id:'course'}],closedEventRecoveries:{'live-test':{scores:1},'live-real':{scores:2}},eventWorkspace:[{id:event.id,event,cloud:{eventId:'live-test'}},{id:other.id,event:other,cloud:{eventId:'live-real'}}]});
put('golfSafeSaves.v1',{'live-test:event':{pending:{event},conflictId:'review'},'live-real:event':{pending:{event:other}}});
put('gesSafeDrafts.v1',{'draft-test':{pending:{event}},'draft-real':{pending:{event:other}}});
put('gesLiveConnections',{'live-test':'token','live-real':'other-token'});
put('golfEventScorerRecentPublishedV1',[{eventId:'live-test'},{eventId:'live-real'}]);
put('golfEventScorerPreImportBackup',{event,players:[{id:'player'}],courses:[{id:'course'}]});
assert(!purgeDeletedTestEvent({name:event.name,draftId:'draft-test',liveId:'live-test'},storage).protected);
const workspace=get('golfEventScorer13');assert.equal(workspace.event,null);assert.equal(workspace.players.length,1);assert.equal(workspace.courses.length,1);assert.deepEqual(workspace.eventWorkspace.map(x=>x.id),['workspace-real']);
for(const key of [...storage.map.keys()])assert(!storage.getItem(key).includes('live-test'),key);
assert(get('golfSafeSaves.v1')['live-real:event']);assert(get('gesSafeDrafts.v1')['draft-real']);assert.equal(get('golfEventScorerPreImportBackup').players.length,1);
assert(purgeMissingTestCopies('live-real',storage).protected);
console.log('Full local TEST purge removes pending copies, history, connections and snapshots while keeping shared records and unrelated events.');
