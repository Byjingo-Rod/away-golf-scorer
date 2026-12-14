import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const source = fs.readFileSync(process.argv[2] || 'app.js','utf8');
function extract(name) {
  const start = source.search(new RegExp('^  (?:async )?function '+name+'\\(', 'm'));
  assert(start >= 0, name);
  const next = source.slice(start + 5).search(/\n  (?:async )?function /);
  return source.slice(start, next < 0 ? source.length : start+5+next);
}
const original = {days:5,locked:true,competitions:['combined','stroke','scratch','capTeams','par3','eclectic','ntp'],stablefordCountingRounds:3,strokeCountingMode:'bestAggregate',scratchFormat:'bestAggregate',par3Mode:'overallPairs',scoring:{day3:{p:{1:{self:{gross:4}}}}}};
const store = {event: structuredClone(original)};
let confirmed = true, localSave = true, nextStatus, showError;
const context = vm.createContext({store,eventDays: e => Array.from({length:(e || store.event).days},(_,i)=>i+1),par3Mode:e=>e.par3Mode,
  dayScoringMethod: ()=>'holeByHole',yellowBallIsOn: () => false,selectedEclecticGroups:()=>[{key:'course',courseName:'Test',days:[3,4,5]}],
  isMatchplay: () => false,scoringOpeningTime:()=>new Date(0),manualDayFinalised:()=>false,dayFieldIds:()=>['p'],
  ambroseIsOn:()=>false,livePlayerStatus:()=>({finalised:false}),NO_PARTNER_ID:'none',
  confirm:()=>confirmed,writeLocalStore:()=>localSave,renderHome(){},renderPlayerExperience(){},renderLeaderboard(){},setCloudMessage:m=>nextStatus=m,
  alert:m=>showError=m});
for (const name of ['deferredStrokeHandicaps','competitionDays','competitionIsOn','countingRounds','leaderboardDefinitions','starterOpeningMode','scoringIsOpen','eventDayComplete','canCancelRound','cancelEventRound']) vm.runInContext(extract(name),context);
assert.equal(context.countingRounds(),3);
confirmed = false;
await context.cancelEventRound(3,{});
assert.equal(store.event.cancelledRounds,undefined);
confirmed = true; localSave = false;
await context.cancelEventRound(3,{});
assert.equal(store.event.cancelledRounds,undefined);
assert.match(showError,/could not be cancelled/);
localSave = true;
await context.cancelEventRound(3,{});
assert.equal(store.event.liveControlDay,4);
assert.match(nextStatus,/Day 4/);
assert.equal(store.event.scoring.day3.p[1].self.gross,4);
assert.equal(context.eventDayComplete(3),true);
assert.equal(context.scoringIsOpen(3),false);
assert.equal(context.scoringIsOpen(4),true);
assert.deepEqual(Array.from(context.competitionDays('ntp')),[1,2,4,5]);
const defs = context.leaderboardDefinitions();
assert.equal(defs.find(def=>def.type==='combined').label,'Single Stableford — Best 2 of 4');
assert.match(defs.find(def=>def.type==='scratchaggregate').label,/Best 3 of 4/);
assert.equal(defs.find(def=>def.type==='strokeAggregateNet').count,3);
assert.deepEqual(Array.from(defs.find(def=>def.type==='eclectic').days),[4,5]);
assert(!defs.some(def=>def.day===3 || def.days?.includes(3)));
store.event.prizesAwarded = {'ntp-d4': true};
assert.equal(context.canCancelRound(4),false);
store.event.prizesAwarded = {};
await context.cancelEventRound(5,{});
assert.match(context.leaderboardDefinitions().find(def=>def.type==='par3aggregate').label,/Day 4 partners/);
assert.equal(context.countingRounds(),1);
store.event.cancelledRounds={day1:true,day2:true,day3:true,day4:true,day5:true};
assert.equal(context.leaderboardDefinitions().length,0);
assert.equal(context.countingRounds(),0);
const published = {id:"event",status:"locked",revision:1,event_data:{event:structuredClone(original),players:[]}};
store.event = structuredClone(original);
store.cloud = {role:"organiser",eventId:"event"};
let writes = 0;
Object.assign(context,{
  cloudTimeout: request => request,
  GolfSafeCloud:{saveHealth:()=>({pendingPlans:0})},
  AwayCloud:{
    loadAcceptedEvent:async()=>({event:structuredClone(published)}),
    async updateEventAtRevision(id,payload,status,revision) {
      assert.equal(id,"event");
      assert.equal(status,"locked");
      assert.equal(revision,published.revision);
      assert.equal(payload.event.cancelledRounds.day3,true);
      published.event_data=structuredClone(payload);
      published.revision++;
      writes++;
    },
  },
  applyRemoteCloud: bundle => {store.event=structuredClone(bundle.event.event_data.event);},
});
await context.cancelEventRound(3,{});
assert.equal(writes,1);
assert.equal(store.event.liveControlDay,4);
assert.equal(store.event.scoring.day3.p[1].self.gross,4);
store.cloud.role="player";
await context.cancelEventRound(4,{});
assert.equal(writes,1);
console.log('Round cancellation preserves the calendar and saved holes, skips the cancelled day, updates awards and advances to the next round.');
