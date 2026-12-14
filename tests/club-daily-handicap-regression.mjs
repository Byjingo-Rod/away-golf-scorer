import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
const event = {
  workspaceId: "trip-workspace", locked: true, status: "locked", days: 3, course3: "queenstown", confirmed: ["luke", "alan"],
  gaHandicaps: {luke: 14.3, alan: 11.1},
  teeSelectionByCategory: {day3: {men: "front"}},
  teeHandicaps: {day2: {front: {luke: 15}}, day3: {front: {luke: 15, alan: 12}, middle: {luke: 17}}},
  dailyHandicaps: {day2: {luke: 15}, day3: {luke: 15, alan: 12}},
  scoring: {day2: {luke: {1: {self: {gross: 4}}}}, day3: {luke: {1: {self: {}}}}},
};
const connection = {role: "organiser", eventId: "trip"};
const fields = [{value: "18"}, {value: ""}];
const nodes = new Map();
const getNode = id => {
  if (!nodes.has(id)) nodes.set(id, {classList: {add() {}, remove() {}}});
  return nodes.get(id);
};
let online = structuredClone(event), writes = 0, loaded;
let onlineScores = [];
const context = vm.createContext({
  structuredClone, store: {event, cloud: connection},
  $: getNode, $$: () => fields, esc: String, course: () => ({name: "Queenstown"}),
  dayFieldIds: (_day,event) => event?.confirmed || ["luke", "alan"], NO_PARTNER_ID: "missing", eventCourseCategory: () => "men",
  selectedEventTee: () => "front", eventGaHandicap: id => event.gaHandicaps[id], sharedActualId: id => id,
  playerDailyHandicap: id => event.dailyHandicaps.day3[id], eventPlayerName: String,
  formatGaHandicap: String, formatPlayingHandicap: String, teeMarkerColour: () => "Blue",
  eventDays: () => [1,2,3], renderHome() {}, renderTeamsPage() {}, renderPlayerExperience() {}, renderLeaderboard() {}, writeLocalStore:()=>true,
  enabledEventTeesForCategory: (_event,_day,category)=>[category==="women"?"red":"front"],
  teeRatingForDailyHandicap:()=>({valid:true,slope:113,scratch:72,par:72}),
  calculateDailyHandicap: (ga,_rating,category)=>Math.round(ga*(category==="women"?1.05:0.93)),
  scoreEntered: value => value !== "" && value != null,
  GolfSafeCloud: {saveHealth: () => ({})}, cloudTimeout: p => p,
  AwayCloud: {
    loadAcceptedEvent: async () => ({event: {status: "locked", revision: 32, event_data: {event: online}}, scores: onlineScores}),
    updateEventAtRevision: async (id, payload, status, revision) => {
      assert.deepEqual([id, status, revision], ["trip", "locked", 32]);
      online = payload.event;
      writes++;
      return {revision: 33};
    },
    safeReconcileAcknowledged() {},
  },
  applyRemoteCloud: bundle => { loaded = bundle.event.event_data.event; }, setCloudMessage() {},
});
for (const name of ["firstDayScoreEntry", "dailyHandicapLocked", "checkEventHandicapRow", "clubHandicapReviewApplies", "clubHandicapPlan",
  "eventHandicapRows", "eventHandicapTitle", "starterHandicap", "missingHandicapPlan", "courseHandicapReviewItems",
  "saveEventHandicapChanges", "openDailyHandicapOverride"]) {
  const declaration=name==="saveEventHandicapChanges"?"  async function ":"  function ";
  const start = source.indexOf(declaration + name + "(");
  vm.runInContext(source.slice(start, source.indexOf("\n  }", start) + 4), context);
}

assert.equal(context.dailyHandicapLocked(2, event), true);
assert.equal(context.dailyHandicapLocked(3, event), false, "opening a blank scorecard is not scoring");
assert.equal(context.dailyHandicapLocked(3, event, {alan: {_finalScore: {confirmedAt: "today"}}}), true);
context.openDailyHandicapOverride(3);
assert.match(getNode("#modalContent").innerHTML, /Day 3 Daily Handicaps/);
assert.match(getNode("#modalContent").innerHTML, /14.3/);
await getNode("#saveClubHandicap").onclick();
assert.equal(writes, 1);
assert.equal(loaded.dailyHandicaps.day3.luke, 18);
assert.equal(loaded.teeHandicaps.day3.front.luke, 18);
assert.equal(loaded.teeHandicaps.day3.middle.luke, 17);
assert.equal(loaded.dailyHandicaps.day2.luke, 15);
assert.equal(loaded.dailyHandicaps.day3.alan, 12);
assert.equal(loaded.gaHandicaps.luke, 14.3);
assert.equal(loaded.teeHandicapSources.day3.front.luke, "club-confirmed");
assert.equal(context.store.courseHandicapReviews.queenstown.tees["men|front"],true);
assert.equal(context.courseHandicapReviewItems(event).length,0);
assert.equal(context.courseHandicapReviewItems({...event,workspaceId:"future"}).length,1);
assert.equal(context.eventHandicapTitle({...event,days:1},1,"Daily Handicaps"),"Daily Handicaps");
assert.equal(context.eventHandicapTitle(event,3,"Daily Handicaps"),"Day 3 Daily Handicaps");

const deferred={...structuredClone(event),strokeIntakeMode:"unknown",gaHandicaps:{},teeHandicaps:{day3:{front:{luke:15}}},dailyHandicaps:{day3:{luke:15}}};
const added=context.missingHandicapPlan(deferred,3,"queenstown",[
  {id:"luke",category:"men",tee:"front",previous:15,value:20,kind:"ga"},
  {id:"alan",category:"men",tee:"front",previous:"",value:0,playing:0,kind:"stated"},
]);
assert.equal(added.gaHandicaps.luke,20);
assert.equal(added.dailyHandicaps.day3.luke,19);
assert.equal(added.dailyHandicaps.day3.alan,0);
assert.equal(added.dailyHandicaps.day2,undefined);
assert.equal(added.teeHandicapSources.day3.front.alan,"late-stated");
assert.equal(added.courseHandicapReviewSignals,undefined);
const deemed={...event,teeHandicapSources:{day3:{front:{luke:"deemed"}}}};
const corrected=context.clubHandicapPlan(deemed,3,"queenstown",[{id:"luke",category:"men",tee:"front",previous:15,ga:"",value:17}]);
assert.equal(corrected.dailyHandicaps.day3.luke,17);
assert.equal(corrected.courseHandicapReviewSignals,undefined);

context.openDailyHandicapOverride(3);
onlineScores = [{day: 3, scorer_player_id: "alan", score_data: {1: {self: {gross: 4}}}}];
await getNode("#saveClubHandicap").onclick();
assert.equal(writes, 1);
assert.match(getNode("#clubHandicapStatus").textContent, /scoring has started/);
assert.throws(() => context.clubHandicapPlan(event, 3, "queenstown",
  [{id: "luke", category: "men", tee: "middle", previous: 17, value: 18}]), /tee/);
console.log("Daily handicap overrides update the selected day and tee and stay locked after scoring.");
