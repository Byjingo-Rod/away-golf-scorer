const assert=require('node:assert/strict');
const fs=require('node:fs');
const vm=require('node:vm');

const window={},storage=new Map();
vm.runInNewContext(fs.readFileSync('build/safe-cloud.js','utf8'),{
  window,localStorage:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)},
});
const safe=window.GolfSafeCloud;
const online={event:{name:'Test',locked:true},players:Array.from({length:142},(_,id)=>({id:String(id),name:'Player '+id,ga:null}))};
const incoming={...online,players:online.players.map(player=>({...player,ga:'',identityLabel:player.name}))};
let revision=1,retained=0;
const adapter=safe.install({
  createEvent:async()=>({event_id:'test'}),
  loadEvent:async()=>({event:{revision,event_data:online},scores:[]}),
  updateEvent:async(id,data,status,expected)=>{
    assert.equal(id,'test');
    assert.equal(status,'locked');
    assert.equal(expected,revision);
    assert(safe.equivalentEventCopies(data,online));
    return {revision:++revision,saved_data:online};
  },
  safeControl:async(action)=>{assert.equal(action,'retain');retained++;return{id:'review'};},
});
(async()=>{
  await adapter.createEvent();
  await adapter.updateEvent('test',incoming,'locked');
  await adapter.loadEvent('test');
  adapter.reconcile('test','event',incoming,online,revision);
  assert.equal(retained,0);
  assert.equal(safe.saveHealth('test').pendingPlans,0);
  assert(safe.equivalentEventCopies(incoming,online));
  const changed=structuredClone(incoming);
  changed.players[0].ga=0;
  assert(!safe.equivalentEventCopies(changed,online));
  const other=structuredClone(online);
  other.players[0].ga=1;
  adapter.reconcile('test','event',changed,other,revision+1);
  assert.equal(retained,1);
  console.log('Publication accepts the server roster representation across create, save and reload. Real GA conflicts still require review.');
})().catch(error=>{console.error(error);process.exitCode=1;});
