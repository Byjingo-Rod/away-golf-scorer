import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const source=fs.readFileSync(process.argv[2]||'app.js','utf8');
function fn(name){const start=source.search(new RegExp('^  (?:async )?function '+name+'\\(', 'm'));assert(start>=0,name);const next=source.slice(start+5).search(/\n  (?:async )?function /);return source.slice(start,next<0?source.length:start+5+next);}
const deferred=()=>{let resolve,reject;const promise=new Promise((yes,no)=>{resolve=yes;reject=no;});return {promise,resolve,reject};};
// Same event data must not replace a button between pointerdown and click.
{
 let renders=0,writes=0;
 const ctx={store:{cloud:{eventId:'A',role:'organiser'},event:{},players:[],courses:[]},lastCloudBundleSignature:'',normaliseTwoDaySingleStableford(){},document:{querySelector:()=>null},writeLocalStore:()=>writes++,renderHome:()=>renders++,renderPlayerExperienceAfterCloudRefresh(){}};
 vm.createContext(ctx);ctx.sharedPositionId=id=>String(id);ctx.sharedActualId=id=>String(id);ctx.GolfSharedPositions={members:()=>[],label:(event,id,name)=>name(id)}; if(ctx.player){ctx.eventPlayer=ctx.player;ctx.eventPlayerName=id=>ctx.player(id)?.name || "Player";}ctx.AwayCloud={};ctx.cloudScoreRevisions=new WeakMap();vm.runInContext(fn('safeCloudBundle')+'\n'+fn('shouldApplyOrganiserScore')+'\n'+fn('starterNoticeForPlayer')+'\n'+fn('applyRemoteCloud'),ctx);
 const bundle={event:{event_data:{}},players:[],scores:[]};ctx.applyRemoteCloud(bundle);ctx.applyRemoteCloud(structuredClone(bundle));
 assert.equal(renders,1);assert.equal(writes,1);
 bundle.spectatorCount=1;ctx.applyRemoteCloud(bundle);assert.equal(renders,2);
}
// Cloud refreshes preserve the phone's own card-verification stage.
{
 const ctx={store:{cloud:{eventId:'A',role:'player',playerId:'p'},event:{playerRoundMode:'verify',playerVerificationStage:'marked',returnToMarkedVerification:true},players:[],courses:[]},lastCloudBundleSignature:'',normaliseTwoDaySingleStableford(){},document:{querySelector:()=>null},eventStartingHoleForPlayer:()=>1,consolidateCourseCards(){},enforceAuthoritativeOatlandsCard(){},writeLocalStore(){},renderHome(){},renderPlayerExperienceAfterCloudRefresh(){}};
 vm.createContext(ctx);ctx.sharedPositionId=id=>String(id);ctx.sharedActualId=id=>String(id);ctx.GolfSharedPositions={members:()=>[],label:(event,id,name)=>name(id)}; if(ctx.player){ctx.eventPlayer=ctx.player;ctx.eventPlayerName=id=>ctx.player(id)?.name || "Player";}ctx.AwayCloud={};ctx.cloudScoreRevisions=new WeakMap();vm.runInContext(fn('safeCloudBundle')+'\n'+fn('shouldApplyOrganiserScore')+'\n'+fn('starterNoticeForPlayer')+'\n'+fn('applyRemoteCloud'),ctx);
 ctx.applyRemoteCloud({event:{event_data:{event:{days:2}}},players:[],scores:[]});
 assert.equal(ctx.store.event.playerVerificationStage,'marked');assert.equal(ctx.store.event.returnToMarkedVerification,true);assert.equal(ctx.store.event.playerRoundMode,'verify');
}
// Late cloud reads cannot apply Event A to Event B, or overlap another poll.
{
 const pending=deferred();let reads=0,applied=0;
 const ctx={document:{hidden:false},store:{cloud:{eventId:'A',role:'organiser'}},cloudBusy:false,cloudPollInFlight:false,cloudChannel:null,AwayCloud:{loadEvent:()=>{reads++;return pending.promise;}},cloudTimeout:p=>p,isSpectatorDevice:()=>false,isGuestOrganiser:()=>false,applyRemoteCloud:()=>applied++};
 vm.createContext(ctx);ctx.sharedPositionId=id=>String(id);ctx.sharedActualId=id=>String(id);ctx.GolfSharedPositions={members:()=>[],label:(event,id,name)=>name(id)}; if(ctx.player){ctx.eventPlayer=ctx.player;ctx.eventPlayerName=id=>ctx.player(id)?.name || "Player";}vm.runInContext(fn('pollCloudConnection'),ctx);
 const first=ctx.pollCloudConnection(['organiser']);await ctx.pollCloudConnection(['organiser']);assert.equal(reads,1);
 ctx.store.cloud={eventId:'B',role:'organiser'};pending.resolve({});await first;assert.equal(applied,0);assert.equal(ctx.cloudPollInFlight,false);
 ctx.AwayCloud.pollsEvents=true;ctx.cloudChannel={};await ctx.pollCloudConnection(['organiser']);assert.equal(reads,1);
}
// Explicit deletion removes phone-only copies, while a failed cleanup keeps the event open.
{
 let cleared=0,closed=0,alerts=0;
 const ctx={endScorecardUpdateProtection(){},window:{},store:{event:{name:'Test',scoring:{day1:{p:{'1':{self:{gross:4}}}}}},cloud:{eventId:'A'}},confirm:()=>true,
 clearFinishedEventCopies:id=>{assert.equal(id,'A');cleared++;},rememberedOrganiserEvent:()=>null,
 localStorage:{getItem:()=>null,removeItem(){}},closeCloudConnection:()=>closed++,persistStore(){},applyDeviceRole(){},renderHome(){},renderPlayerExperience(){},renderLeaderboard(){},nav(){},setCloudMessage(){},setQuickJoinStatus(){},$:()=>null,requestAnimationFrame(){},alert:()=>alerts++};
 vm.createContext(ctx);vm.runInContext(fn('leavePlayerEvent'),ctx);ctx.leavePlayerEvent();assert.equal(cleared,1);assert.equal(closed,1);assert.equal(ctx.store.event,null);
 ctx.store.event={name:'Keep'};ctx.store.cloud={eventId:'A'};ctx.clearFinishedEventCopies=()=>{throw Error('storage failure');};ctx.leavePlayerEvent();assert.equal(ctx.store.event.name,'Keep');assert.equal(closed,1);assert.equal(alerts,1);
}
// A queued or rejected score save must not be retried into a different event.
{
 const pending=deferred(),timers=[];let saves=0;
 const ctx={store:{cloud:{eventId:'A'}},cloudRoundTimers:new Map(),cloudRoundChains:new Map(),scorerStore:()=>({'1':{self:{gross:4}}}),puttsExceedStrokes:()=>false,clearTimeout(){},setTimeout:(f)=>{timers.push(f);return timers.length;},setCloudMessage(){},AwayCloud:{saveRound:()=>{saves++;return pending.promise;}}};
 vm.createContext(ctx);ctx.sharedPositionId=id=>String(id);ctx.sharedActualId=id=>String(id);ctx.GolfSharedPositions={members:()=>[],label:(event,id,name)=>name(id)}; if(ctx.player){ctx.eventPlayer=ctx.player;ctx.eventPlayerName=id=>ctx.player(id)?.name || "Player";}vm.runInContext(fn('flushCloudRound'),ctx);
 const task=ctx.flushCloudRound(1,'p');await new Promise(setImmediate);assert.equal(saves,1);
 ctx.store.cloud={eventId:'B'};pending.reject(Error('offline'));assert.equal(await task,false);assert.equal(timers.length,0);
 const prior=deferred();ctx.cloudRoundChains.set('1:p',prior.promise);ctx.store.cloud={eventId:'A'};
 const queued=ctx.flushCloudRound(1,'p');ctx.store.cloud={eventId:'A'};prior.resolve();assert.equal(await queued,false);assert.equal(saves,1);
}
// Returning from the back/forward cache reclaims only this tab's released lease.
{
 let lease=null;const listeners={},ctx={window:{addEventListener:(n,f)=>listeners[n]=f},AWAY_GOLF_WRITER_LEASE_KEY:'lease',appTabId:'tabA',appTabSuperseded:false,localStorage:{getItem:()=>lease,setItem:(_,v)=>lease=v}};
 const a=source.indexOf('  window.addEventListener("pageshow", (event) => {'),b=source.indexOf('  window.addEventListener("storage"',a);
 vm.createContext(ctx);ctx.sharedPositionId=id=>String(id);ctx.sharedActualId=id=>String(id);ctx.GolfSharedPositions={members:()=>[],label:(event,id,name)=>name(id)}; if(ctx.player){ctx.eventPlayer=ctx.player;ctx.eventPlayerName=id=>ctx.player(id)?.name || "Player";}vm.runInContext(source.slice(a,b),ctx);listeners.pageshow({persisted:true});assert.equal(lease,'tabA');lease='tabB';listeners.pageshow({persisted:true});assert.equal(lease,'tabB');lease=null;ctx.appTabSuperseded=true;listeners.pageshow({persisted:true});assert.equal(lease,null);
}
// Explicit planner saves cancel older autosaves and capture their data immediately.
{
 const planner=fs.readFileSync('products/golf-event-scorer-assets/planner.mjs','utf8'),timers=new Map(),saved=[],staged=[];
 const ctx={context:{selectedWorkspaceId:'draft',stage:p=>staged.push(structuredClone(p)),save:async p=>saved.push(structuredClone(p))},saveQueue:Promise.resolve(),autoTimer:null,structuredClone,banner:{classList:{add(){}},textContent:''},clearTimeout:id=>timers.delete(id),setTimeout:f=>{const id=Symbol();timers.set(id,f);return id;}};
 const a=planner.indexOf(' const savePlan=context.save;'),b=planner.indexOf(' context.liveEvent=liveEvent;',a);assert(a>=0&&b>a,'planner save-queue test boundaries');
 vm.createContext(ctx);ctx.sharedPositionId=id=>String(id);ctx.sharedActualId=id=>String(id);ctx.GolfSharedPositions={members:()=>[],label:(event,id,name)=>name(id)}; if(ctx.player){ctx.eventPlayer=ctx.player;ctx.eventPlayerName=id=>ctx.player(id)?.name || "Player";}vm.runInContext(planner.slice(a,b),ctx);
 ctx.context.autoSave({workspaceId:'draft',name:'older'});assert.equal(timers.size,1);assert.equal(staged[0].name,'older');assert.equal(saved.length,0);
 const plan={workspaceId:'draft',name:'newer'},save=ctx.context.save(plan);plan.name='later edit';await save;assert.equal(timers.size,0);assert.equal(saved[0].name,'newer');
}
// Both workers ignore API/POST requests and isolate a complete cached release.
for(const file of ['sw.js','dist/golf-event-scorer/sw.js']){
 const listeners={},removed=[];let network=0;
 const ctx={importScripts(){},self:{location:{origin:'https://golf.test'},addEventListener:(n,f)=>listeners[n]=f},URL,Response,fetch:async()=>{network++;return new Response('new asset');},caches:{open:async()=>({match:async req=>String(req.url||req).includes('app.js')?new Response('installed asset'):null}),keys:async()=>['unrelated-cache','away-golf-old','golf-event-scorer-old'],delete:async k=>removed.push(k)}};
 vm.createContext(ctx);vm.runInContext(fs.readFileSync(file,'utf8'),ctx);
 for(const request of [{method:'POST',url:'https://golf.test/api'},{method:'GET',url:'https://example.supabase.co/api'}])listeners.fetch({request,respondWith:()=>assert.fail('API request intercepted')});
 let response;listeners.fetch({request:{method:'GET',url:'https://golf.test/app.js'},respondWith:p=>response=p});assert.equal(await(await response).text(),'installed asset');assert.equal(network,0);
 listeners.fetch({request:{method:'GET',url:'https://golf.test/missing.html'},respondWith:p=>response=p});assert.equal((await response).status,503);assert.equal(network,0);
 let activation;listeners.activate({waitUntil:p=>activation=p});await activation;assert(!removed.includes('unrelated-cache'));assert.equal(removed.length,1);
}
// The full draw treats names as text, including ampersands and markup characters.
{
 const a=source.indexOf('      completeDraw = `'),b=source.indexOf('\n    const ack',a),expression=source.slice(a,b).replace(/^\s*completeDraw = /,'result = ');
 const ctx={days:1,day:1,setup:{groups:[['p']]},NO_PARTNER_ID:'system-no-partner',player:()=>({name:'<img src=x onerror=alert(1)> & Bill'}),esc:s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;')};
 vm.createContext(ctx);ctx.sharedPositionId=id=>String(id);ctx.sharedActualId=id=>String(id);ctx.GolfSharedPositions={members:()=>[],label:(event,id,name)=>name(id)}; if(ctx.player){ctx.eventPlayer=ctx.player;ctx.eventPlayerName=id=>ctx.player(id)?.name || "Player";}vm.runInContext(expression,ctx);assert(!ctx.result.includes('<img'));assert(ctx.result.includes('&lt;img'));assert(ctx.result.includes('&amp; Bill'));
}
console.log('Passed: unchanged refreshes, stale/overlapping reads, event-bound score retries, back-button writer lease, planner save ordering, both offline workers and escaped draw names.');
