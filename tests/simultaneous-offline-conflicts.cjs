const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const file=process.argv[2]||'safe-cloud.js',copy=v=>JSON.parse(JSON.stringify(v));
function device(storage=new Map()){
 const window={};vm.runInNewContext(fs.readFileSync(file,'utf8'),{window,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},Error,JSON,Map,Set,Object,Math,Date});return {safe:window.GolfSafeCloud,storage};
}
(async()=>{
 let remote={1:{self:{gross:4}},2:{self:{gross:5}}},revision=1,online=true,arrivals=0,release;
 const gate=new Promise(r=>release=r),reviews=[];
 const adapter=()=>({loadRound:async()=>{if(!online)throw Error('Offline');return {score_data:copy(remote),revision};},
  saveRound:async(id,day,p,data,opts)=>{if(!online)throw Error('Offline');if(++arrivals<=2){if(arrivals===2)release();await gate;}if(opts.expectedRevision!==revision)throw Object.assign(Error('Scores changed'),{code:'PT409'});remote=copy(data);return {revision:++revision,saved_data:copy(remote)};},
  safeControl:async(action,args)=>{reviews.push(copy(args));return {id:'review'};}});
 const first=device(),second=device(),a=first.safe.install(adapter()),b=second.safe.install(adapter());
 a.safeReconcileAcknowledged('event','score',remote,revision,1,'p');b.safeReconcileAcknowledged('event','score',remote,revision,1,'p');
 await Promise.all([a.saveRound('event',1,'p',{1:{self:{gross:6}},2:{self:{gross:5}}}),b.saveRound('event',1,'p',{1:{self:{gross:4}},2:{self:{gross:7}}})]);
 assert.equal(remote[1].self.gross,6);assert.equal(remote[2].self.gross,7);assert.equal(reviews.length,0);
 const offline=device(),off=offline.safe.install(adapter());off.safeReconcileAcknowledged('event','score',remote,revision,1,'p');
 online=false;const pending={...copy(remote),3:{self:{gross:3}}};
 await assert.rejects(off.saveRound('event',1,'p',pending),/Offline/);assert.equal(off.saveHealth('event').pending,1);
 const restarted=device(offline.storage),resumed=restarted.safe.install(adapter());online=true;
 remote[4]={self:{gross:4}};revision++;
 await resumed.saveRound('event',1,'p',pending);assert.equal(remote[3].self.gross,3);assert.equal(remote[4].self.gross,4);assert.equal(resumed.saveHealth('event').pending,0);
 // A later conflicting edit must retain the incoming and accepted values.
 const mine=copy(remote);mine[1].self.gross=8;remote[1].self.gross=9;revision++;
 await assert.rejects(resumed.saveRound('event',1,'p',mine),e=>e.code==='GOLF_CONFLICT');
 assert.equal(remote[1].self.gross,9);assert.equal(reviews.at(-1).local[1].self.gross,8);assert.equal(reviews.at(-1).remote.data,undefined);assert.equal(reviews.at(-1).remote[1].self.gross,9);
 console.log('Concurrent cards merge independent holes; offline edits survive restart and newer remote edits; conflicting scores are retained without overwrite.');
})().catch(e=>{console.error(e);process.exitCode=1;});
