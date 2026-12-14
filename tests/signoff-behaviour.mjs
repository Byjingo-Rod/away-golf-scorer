import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const src=fs.readFileSync(process.argv[2] || new URL('../app.js',import.meta.url),'utf8');
function extract(name){const start=src.search(new RegExp('  (?:async )?function '+name+'\\('));assert(start>=0,name);const rest=src.slice(start+3),end=rest.search(/\n  (?:async )?function /);return src.slice(start,end<0?src.length:start+3+end);}
// Close intent persists, but complete status and history require the exact receipt.
{
 let durable=false,online=false,calls=0,history=0;const alerts=[];
 const event={days:1,status:'locked',workspaceId:'w'},connection={eventId:'synthetic',role:'organiser'};
 const c={assertPastEventIdentity(){},store:{event,cloud:connection},GolfSafeCloud:{saveHealth:()=>({})},isGuestOrganiser:()=>false,syncCloudNow:async()=>({event:{revision:7,event_data:{event:{days:1,status:'locked'}}},scores:[{day:1,scorer_player_id:'p1',revision:3}]}),
 eventDayComplete:()=>true,leaderboardDefinitions:()=>[],summaryCompetitionResult:()=>({complete:true}),confirm:()=>true,buildFinalPlayerMessages:()=>({}),recordCompletedEventHistory(e,force){if(!e.historyRecordedAt||force){history++;e.historyRecordedAt='recorded';}},
 writeLocalStore:()=>durable,persistStore:()=>durable,cloudPayload:e=>({event:e,players:[],courses:[]}),setCloudMessage(){},renderLeaderboard(){},renderHome(){},alert:m=>alerts.push(m),
 AwayCloud:{confirmEvent:async(id,doc,rev,revisions)=>{calls++;assert.equal(rev,7);assert.deepEqual(JSON.parse(JSON.stringify(revisions)),{'1:p1':3});if(!online)throw Error('offline');return {saved_data:{...doc,event:{...doc.event,finalResults:{...doc.event.finalResults,cloudAcceptedAt:'accepted'}}},revision:8};}},
 };
 vm.createContext(c);vm.runInContext(extract('confirmResultsAndCloseEvent'),c);
 await c.confirmResultsAndCloseEvent();assert.equal(calls,0);assert.equal(event.finalResults,undefined);assert.equal(history,0);
 durable=true;await c.confirmResultsAndCloseEvent();const intent=c.store.pendingEventClose.confirmedAt;assert.equal(calls,1);assert.equal(event.finalResults,undefined);assert.equal(event.status,'locked');assert.equal(history,0);
 online=true;await c.confirmResultsAndCloseEvent();assert.equal(event.finalResults.confirmedAt,intent);assert.equal(event.status,'complete');assert.equal(history,1);assert.equal(c.store.pendingEventClose,undefined);
 assert(!alerts.some(m=>m.includes('messages are now available')));
}
// No eligible winner is completed play and must not create an award.
{
 const c={store:{event:{days:1}},eventDayComplete:()=>true,eventDays:()=>[1],calculateLeaderboard:()=>[{id:'team1',disqualified:true,thru:18,target:18}],yellowBallResultsReady:()=>true};
 vm.createContext(c);for(const n of ['leaderboardComplete','summaryCompetitionResult'])vm.runInContext(extract(n),c);
 for(const type of ['ambrose','scratch','scratchaggregate']){const r=c.summaryCompetitionResult({type,day:1});assert.equal(r.complete,true);assert.equal(r.awardable,false);assert.match(r.text,/No eligible competitor/);}
 c.calculateLeaderboard=()=>[];assert.equal(c.summaryCompetitionResult({type:'scratch',day:1}).complete,true);
}
// Ambrose NTP completion uses the accepted team round, not absent individual cards.
{
 const c={store:{event:{}},eventDayComplete:()=>true,eventDays:()=>[1],ambroseIsOn:()=>true};vm.createContext(c);vm.runInContext(extract('leaderboardComplete'),c);assert.equal(c.leaderboardComplete({type:'ntp',day:1},[]),true);
}
console.log("Sign-off durable intent, offline retry/history and no-winner behaviour passed");
// Accepted cloud publication identity, rather than a reopened workspace ID, deduplicates history.
{
 const e={groupSetup:{day1:{groups:[['a','b','c','d']]}},days:1,competitions:['fourball'],workspaceId:'first',cloudEventId:'live',finalResults:{confirmedAt:'intent'}};
 const c={store:{event:e,cloud:{eventId:'live'},pairHistory:{},partnerHistory:{}},recordAwayGolfEventPlayed:()=>false,isTestEvent:()=>false,NO_PARTNER_ID:'system-no-partner',pairKey:(a,b)=>[a,b].sort().join(':')};
 vm.createContext(c);for (const fn of ['eventDays','competitionDays','competitionIsOn','recordCompletedEventHistory']) vm.runInContext(extract(fn),c);assert.equal(c.recordCompletedEventHistory(e,true),false);assert.equal(Object.keys(c.store.pairHistory).length,0);
 e.finalResults.cloudAcceptedAt='receipt';assert.equal(c.recordCompletedEventHistory(e,true),true);assert.equal(c.store.pairHistory['a:b'],1);e.workspaceId='reopened';delete e.historyRecordedAt;assert.equal(c.recordCompletedEventHistory(e,true),false);assert.equal(c.store.pairHistory['a:b'],1);
 assert.equal(c.store.partnerHistory['a:b'],1);
 const mixed={...e,cloudEventId:'mixed',days:2,competitions:['single','fourball'],competitionDays:{fourball:['2']},
  groupSetup:{day1:{groups:[['a','b','c','d']]},day2:{groups:[['a','c','b','d']]}}};
 assert.equal(c.recordCompletedEventHistory(mixed,true),true);
 assert.equal(c.store.pairHistory['a:b'],3,'singles day still counts as shared group history');
 assert.equal(c.store.partnerHistory['a:b'],1,'singles day adds no partnership');
 assert.equal(c.store.partnerHistory['a:c'],1,'4BBB day adds its actual partnership');
 const singles={...mixed,cloudEventId:'singles',competitions:['single']};
 assert.equal(c.recordCompletedEventHistory(singles,true),true);
 assert.equal(c.store.partnerHistory['a:b'],1);
 assert.equal(c.store.partnerHistory['a:c'],1);
 e.lastFinalResults=e.finalResults;delete e.finalResults;assert.equal(c.recordCompletedEventHistory(e,true),false);
}
// A response lost after acceptance is recovered from the same durable close intent.
{
 const intent='2026-11-02T00:00:00Z',receipt={confirmedAt:intent,cloudAcceptedAt:'accepted'},event={days:1,status:'locked'};let calls=0,history=0;
 const c={store:{event,cloud:{eventId:'live'},pendingEventClose:{eventId:'live',confirmedAt:intent,historyWasRecorded:false}},GolfSafeCloud:{saveHealth:()=>({})},isGuestOrganiser:()=>false,
 syncCloudNow:async()=>({event:{revision:8,event_data:{event:{...event,status:'complete',finalResults:receipt}}},scores:[]}),eventDayComplete:()=>true,leaderboardDefinitions:()=>[],summaryCompetitionResult:()=>({complete:true}),confirm:()=>true,buildFinalPlayerMessages:()=>({}),writeLocalStore:()=>true,persistStore:()=>true,cloudPayload:event=>({event}),recordCompletedEventHistory:()=>history++,AwayCloud:{confirmEvent:()=>calls++},setCloudMessage(){},renderLeaderboard(){},renderHome(){},alert(){}};
 vm.createContext(c);vm.runInContext(extract('confirmResultsAndCloseEvent'),c);await c.confirmResultsAndCloseEvent();assert.equal(calls,0);assert.equal(history,1);assert.equal(c.store.event.finalResults.confirmedAt,intent);assert.equal(c.store.pendingEventClose,undefined);
}
