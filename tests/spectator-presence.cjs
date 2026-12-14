const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
(async()=>{
 for(const path of ['products/golf-event-scorer-assets/live-cloud.js','dist/golf-event-scorer/cloud.js']){
  const calls=[],saved={},document={hidden:false};let tick;const bundle={event:{revision:1},players:[],scores:[],spectatorCount:1};
  const client={rpc:async(name,args)=>{calls.push({name,args});return {data:name==='ges_spectator_presence'?null:args.p_action==='spectate'?{event_id:'event',token:'viewer'}:bundle,error:null};}};
  const ctx={window:{GES_ACCOUNT_CONFIG:{},supabase:{createClient:()=>client}},document,localStorage:{getItem:k=>saved[k],setItem:(k,v)=>saved[k]=v},setInterval:fn=>(tick=fn,1),clearInterval(){}};
  vm.runInNewContext(fs.readFileSync(path,'utf8'),ctx);const api=ctx.window.AwayCloud;
  await api.spectateEvent('CODE');assert(calls.some(c=>c.name==='ges_spectator_presence'&&c.args.p_token==='viewer'));
  calls.length=0;await api.loadEvent('event');assert(!calls.some(c=>c.name==='ges_spectator_presence'));
  const sub=api.subscribe('event',()=>true,{spectator:true});await tick();assert(calls.some(c=>c.name==='ges_spectator_presence'&&c.args.p_active));
  calls.length=0;document.hidden=true;await tick();assert.equal(calls.length,0);document.hidden=false;
  await sub.unsubscribe();assert(calls.some(c=>c.name==='ges_spectator_presence'&&!c.args.p_active));
 }
 console.log('Spectator presence: event token, active heartbeat, organiser exclusion, hidden-tab expiry and departure passed.');
})().catch(e=>{console.error(e);process.exit(1)});
