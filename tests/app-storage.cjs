const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
(async()=>{for(const file of ['safe-cloud.js','dist/golf-event-scorer/safe-cloud.js']){
 const records={'old:event::':{base:{event:{name:'Old trip'}},acknowledged:true,savedAt:Date.now()},'active:event::':{base:{event:{name:'Current'}},acknowledged:true,savedAt:Date.now()},'active:score:2:jerry':{base:{},pending:{1:{self:{gross:5}}},acknowledged:true,savedAt:Date.now()},'old:score:1:bill':{base:{},conflict:{},acknowledged:true,savedAt:Date.now()}};
 const data={'golfSafeSaves.v1':JSON.stringify(records)},ctx={window:{},localStorage:{getItem:k=>data[k]||null,setItem:(k,v)=>data[k]=v}};
 vm.runInNewContext(fs.readFileSync(file,'utf8'),ctx);const api=ctx.window.GolfSafeCloud;api.reportStatus('','active');
 const list=api.storageRecords();assert(list.find(r=>r.record==='old:event::').removable);assert(!list.find(r=>r.record==='active:event::').removable);assert(!list.find(r=>r.conflict||r.record==='old:score:1:bill').removable);
 assert.throws(()=>api.removeStorageRecord('active:score:2:jerry'));api.removeStorageRecord('old:event::');assert(!JSON.parse(data['golfSafeSaves.v1'])['old:event::']);
 let saved;api.install({loadEvent:async()=>({event:{event_data:{event:{name:'Current'}},revision:1},scores:[]}),saveRound:async(id,day,player,card)=>{saved={id,day,player,card};return {revision:2}},safeControl:async()=>({})});
 await api.retryStorageRecord('active:score:2:jerry');assert.equal(saved.day,2);assert.equal(saved.player,'jerry');assert.equal(saved.card[1].self.gross,5);assert(!api.storageRecords().find(r=>r.record==='active:score:2:jerry').pending);
 assert.throws(()=>api.removeStorageRecord('old:score:1:bill'));
 data['golfSafeSaves.v1']=JSON.stringify({...JSON.parse(data['golfSafeSaves.v1']),extra:{}});assert.throws(()=>api.removeStorageRecord('old:event::'));
}
console.log('App Storage: active/unsent/conflict protection, verified local-copy removal and exact pending-card retry passed.');})().catch(error=>{console.error(error);process.exit(1)});
