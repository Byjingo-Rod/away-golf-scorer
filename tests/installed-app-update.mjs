import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const source=fs.readFileSync('products/golf-event-scorer-assets/app-update.mjs','utf8').replace(/^export /gm,'');
const tick=()=>new Promise(resolve=>setImmediate(resolve));
function worker(state='installed'){
 const listeners=new Set(),messages=[];
 return {state,messages,addEventListener:(name,fn)=>listeners.add(fn),removeEventListener:(name,fn)=>listeners.delete(fn),postMessage:msg=>messages.push(msg),change(next){this.state=next;for(const fn of [...listeners])fn();}};
}
const context={setTimeout,clearTimeout,Error};vm.createContext(context);vm.runInContext(source,context);
for(const initiallyWaiting of [true,false]){
 const w=worker(initiallyWaiting?'installed':'installing');let updates=0,finished=false;
 const registration={waiting:initiallyWaiting?w:null,installing:initiallyWaiting?null:w,update:async()=>updates++};
 const activation=context.activateInstalledUpdate(registration).then(()=>finished=true);
 await tick();assert.equal(finished,false);
 if(!initiallyWaiting){assert.equal(w.messages.length,0);registration.waiting=w;w.change('installed');await tick();}
 assert.equal(updates,1);assert.equal(w.messages[0].type,'ACTIVATE_UPDATE');assert.equal(finished,false,'wait for activation before page reload');
 w.change('activated');await activation;assert.equal(finished,true);
}
await assert.rejects(context.activateInstalledUpdate({update:async()=>{},waiting:worker('redundant')}),/download did not complete/);
// Exercise the visible update button and its unsaved-score protection.
const nodes=new Map();let reloads=0,blocked=true,updates=0;
const element=()=>({children:[],style:{},setAttribute(){},append(...children){this.children.push(...children);}});
const w=worker();const reg={waiting:w,update:async()=>updates++};
const page={setTimeout,clearTimeout,setInterval(){},Error,AbortSignal,
 document:{hidden:false,querySelector:sel=>sel==='meta[name="app-version"]'?{content:'0.5.47'}:null,getElementById:id=>nodes.get(id)||null,createElement:element,addEventListener(){},body:{prepend:node=>nodes.set(node.id,node)}},
 navigator:{onLine:true,serviceWorker:{getRegistration:async scope=>{assert.equal(scope,'./');return reg;}}},
 fetch:async(url,options)=>{assert.equal(url,'./build-info.json');assert.equal(options.cache,'no-store');return {ok:true,json:async()=>({productVersion:'0.5.49'})};},
 window:{GES_UPDATE_BLOCKED:()=>blocked},location:{reload:()=>reloads++}};
vm.createContext(page);vm.runInContext(source,page);page.startUpdateCheck();await tick();
const panel=nodes.get('gesUpdateNotice');assert(panel);const button=panel.children[1];
await button.onclick();assert.equal(updates,0);assert.equal(reloads,0,'an active editor cannot be reloaded');
blocked=false;const clicked=button.onclick();await tick();assert.equal(reloads,0);assert.equal(w.messages[0].type,'ACTIVATE_UPDATE');w.change('activated');await clicked;assert.equal(reloads,1);
// A join link may switch releases before entry, but never over an active card.
nodes.clear();blocked=true;updates=0;reloads=0;
reg.waiting=w;
assert.equal(await page.startUpdateCheck({beforeJoin:true}),undefined);
assert.equal(updates,0);assert.equal(reloads,0);
nodes.clear();blocked=false;
const inviteWorker=worker();reg.waiting=inviteWorker;
const openingInvite=page.startUpdateCheck({beforeJoin:true});
await tick();assert.equal(reloads,0);assert.equal(inviteWorker.messages[0].type,'ACTIVATE_UPDATE');
inviteWorker.change('activated');assert.equal(await openingInvite,true);assert.equal(reloads,1);
// The offline worker must never cache or block release-discovery metadata.
for(const file of ['sw.js','dist/golf-event-scorer/sw.js']){
 let handler,response,network=0,cached=0;
 const scope={URL,Response,importScripts(){},self:{location:{origin:'https://example.test'},addEventListener:(name,fn)=>{if(name==='fetch')handler=fn;}},
  caches:{open:async()=>({match:async()=>{cached++;return Response.json({productVersion:'0.5.47'});}})},
  fetch:async(req,options)=>{network++;assert.equal(options.cache,'no-store');return Response.json({productVersion:'0.5.49'});}};
 vm.runInNewContext(fs.readFileSync(file,'utf8'),scope);
 handler({request:{method:'GET',url:'https://example.test/build-info.json'},respondWith:promise=>response=promise});
 assert.equal((await (await response).json()).productVersion,'0.5.49');assert.equal(network,1);assert.equal(cached,0);
}
console.log('Installed update: fresh release discovery bypasses old cache; waiting/downloaded workers activate before reload; active edits remain protected.');

// The organiser can manually reload with a durable event plan on this device.
// Player cards, conflicts and active editors keep their stricter protection.
const stored = new Map();
const recovery = vm.createContext({
 window:{},
 localStorage:{getItem:key=>stored.get(key)||null,setItem:(key,value)=>stored.set(key,value)},
});
const saveKey='golfSafeSaves.v1', eventKey='event-one:event::';
const kept={base:{event:{name:'Before'}},pending:{event:{name:'After'}},revision:4,acknowledged:true};
stored.set(saveKey,JSON.stringify({[eventKey]:kept}));
vm.runInContext(fs.readFileSync('safe-cloud.js','utf8'),recovery);
const safer=recovery.window.GolfSafeCloud;
assert.equal(safer.hasDurablePendingPlan('event-one'),true);
assert.equal(safer.hasDurablePendingPlan('other-event'),false);

const app=fs.readFileSync('dist/golf-event-scorer/app.js','utf8');
const gate=app.slice(app.indexOf('  window.GES_UPDATE_BLOCKED='),app.indexOf('  function openAppStorage()'));
const guards=vm.createContext({
 window:{},AwayCloud:{saveHealth:safer.saveHealth},GolfSafeCloud:safer,
 store:{cloud:{eventId:'event-one'},event:{}},scorecardUpdateProtected:false,cloudBusy:false
});
vm.runInContext(gate,guards);
const updateGuard=guards.window.GES_UPDATE_BLOCKED;
assert.match(updateGuard(),/event plan is waiting/);
assert.equal(updateGuard({manual:true}),'');
guards.scorecardUpdateProtected=true;
assert.match(updateGuard({manual:true}),/current save finish/);
guards.scorecardUpdateProtected=false;
guards.AwayCloud.saveHealth=()=>({pendingCards:1,pendingPlans:1});
assert.match(updateGuard({manual:true}),/scorecard is waiting/);
guards.AwayCloud.saveHealth=()=>({conflicts:1,pendingPlans:1});
assert.match(updateGuard({manual:true}),/Review Saved Copies/);
guards.AwayCloud.saveHealth=safer.saveHealth;
stored.set(saveKey,JSON.stringify({[eventKey]:{...kept,pending:{event:{name:'Different window'}}}}));
assert.equal(safer.hasDurablePendingPlan('event-one'),false);
assert.match(updateGuard({manual:true}),/event plan is waiting/);
assert.match(fs.readFileSync('dist/golf-event-scorer/index.html','utf8'),/class="homeUtilityButtons"[^>]*><button[^>]+id="appStorage"/);
console.log('Manual update preserves durable event plans and still blocks unsent scorecards, conflicts and active editors.');
