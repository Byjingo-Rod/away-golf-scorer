const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const code=fs.readFileSync('safe-cloud.js','utf8');
function device(storage=new Map()) {const window={};vm.runInNewContext(code,{window,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},Error,JSON,Map,Set,Object,Math});return {safe:window.GolfSafeCloud,storage};}
const normal=x=>JSON.parse(JSON.stringify(x));
const {safe}=device();
assert.deepEqual(normal(safe.merge({a:1,b:1},{a:2,b:1},{a:1,b:2})),{data:{a:2,b:2},conflicts:[]});
assert.equal(safe.merge({a:1},{a:2},{a:3}).conflicts.length,1);
assert.equal(safe.merge(null,{a:2},{a:3}).conflicts[0].path[0],'a');
assert.deepEqual(normal(safe.merge({a:1,b:1},{b:1},{a:1,b:2}).data),{b:2});
assert.equal(safe.merge({a:1},{},{a:2}).conflicts.length,1);
assert.deepEqual(normal(safe.merge({groups:[['a','b'],['c','d']]},{groups:[['b','a'],['c','d']]},{groups:[['a','b'],['d','c']]}).data),{groups:[['b','a'],['d','c']]});
assert.equal(safe.merge({groups:[['a','b']]},{groups:[['b','a']]},{groups:[['a','c']]}).conflicts.length,1);
assert.deepEqual(normal(safe.merge({players:[{id:'a',ga:1},{id:'b',ga:1}]},{players:[{id:'a',ga:2},{id:'b',ga:1}]},{players:[{id:'b',ga:2},{id:'a',ga:1}]}).data.players),[{id:'a',ga:2},{id:'b',ga:2}]);
(async()=>{
 let score={'1':{self:{gross:4}},'2':{self:{gross:4}}},revision=1,writes=0,retained=[];
 const adapter=()=>({loadEvent:async()=>({event:{revision:1,event_data:{event:{name:'Test'},players:[],courses:[]}},scores:[{day:1,scorer_player_id:'a',revision,score_data:structuredClone(score)}]}),saveRound:async(id,day,p,data,opts)=>{if(opts.expectedRevision!==revision)throw Object.assign(Error("CAS race"),{code:"40001"});score=structuredClone(data);revision++;writes++;return {revision};},updateEvent:async()=>({revision:2}),safeControl:async(action,args)=>{if(action==='retain'){retained.push(args);return{id:'review'};}if(action==='status')return {resolved:false};return retained;}});
 const first=device(),a=first.safe.install(adapter()),second=device(),b=second.safe.install(adapter());
 await a.loadEvent('event');await b.loadEvent('event');a.reconcile('event','score',score,score,revision,1,'a');b.reconcile('event','score',score,score,revision,1,'a');
 const mine={'1':{self:{gross:5}},'2':{self:{gross:4}}},theirs={'1':{self:{gross:4}},'2':{self:{gross:6}}};
 await a.saveRound('event',1,'a',mine);await b.loadEvent('event'); // polling must not advance acknowledged write base
 const result=await b.saveRound('event',1,'a',theirs);assert.deepEqual(normal(result.saved_data),{'1':{self:{gross:5}},'2':{self:{gross:6}}});
 const third=device(),c=third.safe.install(adapter());await c.loadEvent('event');c.reconcile('event','score',score,score,revision,1,'a');
 score['1'].self.gross=7;revision++;
 await assert.rejects(c.saveRound('event',1,'a',{'1':{self:{gross:8}},'2':{self:{gross:6}}}),e=>e.code==='GOLF_CONFLICT');assert.equal(retained.length,1);assert.equal(score['1'].self.gross,7);
 const reloaded=device(third.storage).safe.install(adapter());await assert.rejects(reloaded.saveRound('event',1,'a',{'1':{self:{gross:8}}}),e=>e.code==='GOLF_CONFLICT');assert.equal(writes,2);
 const offline=device(),off=offline.safe.install({...adapter(),loadEvent:async()=>{throw Error('offline');}});await assert.rejects(off.saveRound('offline',1,'a',mine));assert.ok([...offline.storage.values()].some(v=>v.includes('gross')),'offline card retained before first read');
 let raceRevision=1,races=0;
 const racing=device().safe.install({...adapter(),loadEvent:async()=>({event:{revision:1,event_data:{}},scores:[{day:1,scorer_player_id:'a',revision:raceRevision,score_data:{}}]}),saveRound:async()=>{if(!races++){raceRevision++;throw Object.assign(Error('CAS race'),{code:'40001'});}return {revision:++raceRevision};}});
 await racing.loadEvent('r');await racing.saveRound('r',1,'a',{'1':{self:{gross:4}}});assert.equal(races,2);
 const unknown=device(),upgrade=unknown.safe.install(adapter());await upgrade.loadEvent('event');
 const old=structuredClone(score);old['1'].self.gross=3;
 assert.equal(upgrade.reconcile('event','score',old,score,revision,1,'a')['1'].self.gross,3);assert.equal(upgrade.pendingSafeSaves('event'),1,'unknown legacy baseline must retain both cards');
 const verified={'1':{self:{gross:9}},'2':{self:{gross:6}}};score=structuredClone(verified);revision++;
 const reviewedDevice=device(third.storage),reviewed=reviewedDevice.safe.install({...adapter(),safeControl:async(action)=>action==='status'?{resolved:true,data:verified,revision}:{id:'review'}});
 await reviewed.loadEvent('event');
 const afterReview=reviewed.reconcile('event','score',{'1':{self:{gross:8}},'2':{self:{gross:6}},'3':{self:{gross:4}}},verified,revision,1,'a');
 assert.equal(afterReview['1'].self.gross,9,'organiser decision replaces conflict value');assert.equal(afterReview['3'].self.gross,4,'later unsent hole survives review');
 console.log('Safe cloud: independent scores/plans, same-field conflicts, durable offline/reload retention and CAS retries passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
