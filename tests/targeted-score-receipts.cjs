const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const storage=new Map(),window={};vm.runInNewContext(fs.readFileSync('safe-cloud.js','utf8'),{window,localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)},Error,JSON,Map,Set,Object,Math,Date});
(async()=>{
 let release,reads=0,writes=0,revision=null,remote={},lost=false;
 const raw={loadEvent:async()=>{throw Error('Full event reads forbidden')},loadRound:async()=>{reads++;return revision===null?null:{score_data:structuredClone(remote),revision}},saveRound:async(id,day,p,data,opts)=>{writes++;if(opts.expectedRevision!==revision)throw Object.assign(Error('CAS'),{code:'40001'});if(release===undefined)await new Promise(r=>release=r);remote=structuredClone(data);revision=(revision||0)+1;if(lost){lost=false;throw Error('lost response')}return {revision,saved_data:structuredClone(remote)};}};
 const a=window.GolfSafeCloud.install(raw),first={1:{self:{gross:4}}},second={...first,2:{self:{gross:5}}};
 const saving=a.saveRound('e',7,'p',first);while(!release)await new Promise(r=>setImmediate(r));a.stageRound('e',7,'p',second);release();const receipt=await saving;
 assert.equal(receipt.saved_data[2],undefined);assert.equal(a.saveHealth('e').pending,1,'a newer local edit remains pending after old upload');assert.equal(reads,1);
 await a.saveRound('e',7,'p',second);assert.equal(a.saveHealth('e').pending,0);assert.equal(reads,1,'acknowledged card saves avoid full-event reads');
 lost=true;const third={...second,3:{self:{gross:6}}};await assert.rejects(a.saveRound('e',7,'p',third),/lost response/);assert.equal(a.saveHealth('e').pending,1);await a.saveRound('e',7,'p',third);assert.equal(a.saveHealth('e').pending,0);assert.equal(reads,2,'lost response reloads only the target row');assert.equal(remote[3].self.gross,6);assert(writes>=4);
 console.log('Targeted receipts: new edits survive in-flight saves; lost-response CAS recovery retains the exact card.');
})().catch(e=>{console.error(e);process.exitCode=1});
