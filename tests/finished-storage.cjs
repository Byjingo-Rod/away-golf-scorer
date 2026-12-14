const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
(async()=>{for(const file of ['safe-cloud.js','dist/golf-event-scorer/safe-cloud.js']){
 const records={'done:event::':{pending:{event:{name:'Federal'}},conflict:{event_id:'done',id:'old'}},'done:score:1:ben':{blocked:true,pending:{a:1}},'other:score:1:rod':{pending:{b:2}}};
 const saved={'golfSafeSaves.v1':JSON.stringify(records)},ctx={window:{},localStorage:{getItem:k=>saved[k]||null,setItem:(k,v)=>saved[k]=v}};
 vm.runInNewContext(fs.readFileSync(file,'utf8'),ctx);const safe=ctx.window.GolfSafeCloud;
 let uploads=0;const cloud=safe.install({loadEvent:async()=>({event:{event_data:{event:{awardedResults:{finishedAt:'confirmed'}}}},scores:[]}),saveRound:async()=>{uploads++;throw Error('Should not upload');},safeControl:async()=>{throw Error('Should not retain');}});
 await cloud.loadEvent('done');assert.equal(safe.storageRecords().filter(r=>r.eventId==='done').length,0);assert.equal(safe.storageRecords().filter(r=>r.eventId==='other').length,1);
 assert.deepEqual(JSON.parse(JSON.stringify(cloud.reconcile('done','score',{a:99},{a:36},1,1,'ben'))),{a:36});cloud.stageRound('done',1,'ben',{a:99});
 await assert.rejects(()=>cloud.saveRound('done',1,'ben',{a:99}),/final/);assert.equal(uploads,0);assert.equal(safe.storageRecords().filter(r=>r.eventId==='done').length,0);
 const outcome=await cloud.retainClosedEventCopies('done',[{day:1,playerId:'ben',data:{a:99}}]);assert.equal(outcome.retained,0);
}
const orphanData={'golfSafeSaves.v1':JSON.stringify({'gone:score:1:ann':{acknowledged:true,virgin:true,base:{score:36}},'unsent:score:1:ann':{pending:{score:37}},'current:score:1:ann':{base:{score:38}}})};
const orphanContext={window:{},localStorage:{getItem:k=>orphanData[k]||null,setItem:(k,v)=>orphanData[k]=v}};
vm.runInNewContext(fs.readFileSync('safe-cloud.js','utf8'),orphanContext);const orphanSafe=orphanContext.window.GolfSafeCloud;
assert.equal(orphanSafe.discardDeletedEventCopies('gone','current'),1);assert.equal(orphanSafe.discardDeletedEventCopies('unsent','current'),0);assert.equal(orphanSafe.discardDeletedEventCopies('current','current'),0);
const legacyData={'golfSafeSaves.v1':JSON.stringify({'old:score:1:ann':{pending:{score:99},conflict:{id:'old-review'}}})};
const legacyContext={window:{},localStorage:{getItem:k=>legacyData[k]||null,setItem:(k,v)=>legacyData[k]=v}};
vm.runInNewContext(fs.readFileSync('safe-cloud.js','utf8'),legacyContext);
const original={confirmedAt:'2026-09-12T23:39:37.441Z',outcomes:{ann:['4BBB']}};
const legacyCloud=legacyContext.window.GolfSafeCloud.install({loadEvent:async()=>({event:{status:'archived',event_data:{event:{finalResults:original}}},scores:[]})});
await legacyCloud.loadEvent('old');assert.equal(legacyContext.window.GolfSafeCloud.storageRecords().filter(r=>r.kind==='score'&&r.eventId==='old').length,1);assert.equal(original.outcomes.ann[0],'4BBB');
console.log('Returning phones discard finished-event conflicts and unsent cards, never recreate them or upload them, and preserve unrelated events.');})().catch(e=>{console.error(e);process.exit(1)});
