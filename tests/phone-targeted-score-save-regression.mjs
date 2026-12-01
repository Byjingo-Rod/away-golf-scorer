import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../safe-cloud.js", import.meta.url), "utf8");
const cloudSource = fs.readFileSync(new URL("../cloud.js", import.meta.url), "utf8");
const appSource = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");

assert.match(
  cloudSource,
  /async function loadRound\([\s\S]*from\("away_round_scores"\)[\s\S]*\.eq\("day", \+day\)[\s\S]*\.eq\("scorer_player_id", String\(playerId\)\)[\s\S]*\.maybeSingle\(\)/,
  "the conflict reader requests one player's one-day scorecard only",
);
assert.match(
  appSource,
  /clearTimeout\(cloudReloadTimer\);[\s\S]*cloudReloadTimer = setTimeout\(syncCloudNow, 450\)/,
  "rapid Realtime notices are combined into one organiser refresh",
);
const storage = new Map();
const localStorage = {
  get length() { return storage.size; },
  key(index) { return [...storage.keys()][index] ?? null; },
  getItem(key) { return storage.has(key) ? storage.get(key) : null; },
  setItem(key, value) { storage.set(key, String(value)); },
  removeItem(key) { storage.delete(key); },
};
const window = { addEventListener() {} };
vm.runInNewContext(source, {
  window,
  localStorage,
  console,
  Date,
  JSON,
  Object,
  Array,
  Set,
  Map,
  String,
  Number,
  Boolean,
  Error,
  Promise,
  setTimeout,
  clearTimeout,
});

let fullLoads = 0;
let roundLoads = 0;
let saveCalls = 0;
const expectedRevisions = [];
const uploadedCards = [];
let conflictOnce = false;
const baseCard = { 1: { official: { gross: 4 } } };
const adapter = {
  async loadEvent(id) {
    fullLoads += 1;
    return {
      event: { event_data: { event: { name: id } }, revision: 7 },
      scores: [{ day: 1, scorer_player_id: "p1", score_data: baseCard, revision: 1 }],
    };
  },
  async loadRound() {
    roundLoads += 1;
    return {
      day: 1,
      scorer_player_id: "p1",
      score_data: {
        1: { official: { gross: 5 } },
        2: { official: { gross: 3 } },
      },
      revision: 3,
    };
  },
  async saveRound(_id, _day, _player, data, options) {
    saveCalls += 1;
    expectedRevisions.push(options.expectedRevision);
    uploadedCards.push(JSON.parse(JSON.stringify(data)));
    if (conflictOnce && saveCalls === 2)
      throw Object.assign(new Error("revision conflict"), { code: "40001" });
    return { revision: options.expectedRevision === 3 ? 4 : 2 };
  },
  async updateEvent() { throw new Error("not used"); },
  async safeControl() { return {}; },
};
window.GolfSafeCloud.install(adapter);

await adapter.loadEvent("event-1");
fullLoads = 0;
await adapter.saveRound(
  "event-1",
  1,
  "p1",
  { ...baseCard, 2: { official: { gross: 3 } } },
  { expectedPlayerId: "p1" },
);
assert.equal(fullLoads, 0, "an ordinary card save must not download the complete event");
assert.equal(roundLoads, 0, "an ordinary card save uses its acknowledged phone revision");
assert.equal(expectedRevisions[0], 1, "the acknowledged card revision is sent with the save");

fullLoads = 0;
conflictOnce = true;
await adapter.saveRound(
  "event-1",
  1,
  "p1",
  {
    ...baseCard,
    2: { official: { gross: 3 } },
    3: { official: { gross: 4 } },
  },
  { expectedPlayerId: "p1" },
);
assert.equal(fullLoads, 0, "a card revision conflict must not download the complete event");
assert.equal(roundLoads, 1, "a card revision conflict downloads only that scorecard");
assert.deepEqual(expectedRevisions.slice(-2), [2, 3], "the retry uses the latest targeted card revision");
assert.equal(uploadedCards.at(-1)[1].official.gross, 5, "the retry retains the newer remote hole");
assert.equal(uploadedCards.at(-1)[3].official.gross, 4, "the retry also retains the phone's new hole");

console.log("phone targeted score-save regression checks passed");

// A reconnect must retry the protected draft, even if the current view
// still contains an older server card.
const pendingCard = {1: {self: {gross: 5, putts: 2}}, 18: {self: {gross: 4, putts: 1}}};
adapter.stageRound("retry-event", 1, "p1", pendingCard);
const pending = adapter.pendingRoundData("retry-event", 1, "p1");
assert.equal(JSON.stringify(pending), JSON.stringify(pendingCard));
pending[18].self.gross = 9;
assert.equal(adapter.pendingRoundData("retry-event", 1, "p1")[18].self.gross, 4);
assert.equal(adapter.pendingRoundData("retry-event", 1, "p2"), null);
assert.match(appSource, /queueCloudRound\(pending.day, pending.playerId, \{ retryPending: true \}\)/);
assert.match(appSource, /snapshot = retryPending\s*\? AwayCloud.pendingRoundData/);

const retryStart = appSource.indexOf("  function queueCloudRound(");
const retryEnd = appSource.indexOf("\n  function ", appSource.indexOf("  async function flushCloudRound("));
const retryRound = {1: {self: {gross: 5, putts: 2}}};
const retryDay = {p1: retryRound};
const uploads = [];
const timers = new Map();
const chains = new Map();
let runRetry;
const retryContext = {
  AwayCloud: {
    pendingRoundData: adapter.pendingRoundData,
    stageRound() { assert.fail("A retry must not replace the protected copy"); },
    async saveRound(_id, _day, _player, card) {
      uploads.push(card);
      return {saved_data: card};
    },
  },
  GolfSafeCloud: window.GolfSafeCloud,
  store: {cloud: {eventId: "retry-event", role: "player", playerId: "p1"}, event: {}},
  navigator: {onLine: true},
  document: {querySelector: () => null},
  scoreEntered: value => value != null && value !== "",
  isSpectatorDevice: () => false,
  scorerStore: (_day, player) => retryDay[player],
  scoringDayStore: () => retryDay,
  cloudRoundTimers: timers,
  cloudRoundChains: chains,
  setCloudMessage() {},
  writeLocalStore() {},
  setTimeout(callback) { runRetry = callback; return 1; },
  clearTimeout() {},
};
vm.createContext(retryContext);
const puttCheckStart = appSource.indexOf("  function puttsExceedStrokes(");
const puttCheckEnd = appSource.indexOf("\n  function ", puttCheckStart + 1);
vm.runInContext(appSource.slice(puttCheckStart, puttCheckEnd), retryContext);

vm.runInContext(appSource.slice(retryStart, retryEnd), retryContext);
retryContext.queueCloudRound(1, "p1", {retryPending: true});
runRetry();
await chains.get("1:p1");
assert.equal(uploads[0][18].self.gross, 4);
assert.equal(retryDay.p1[18].self.gross, 4, "the restored view includes the retried hole");
retryContext.AwayCloud.pendingRoundData = () => null;
await retryContext.flushCloudRound(1, "p1", {retryPending: true});
assert.equal(uploads.length, 1);
assert.equal(chains.size, 0, "an empty retry must not leave the card stuck in the upload queue");

// In the organiser's scoring screen, an acknowledgement must leave the hole
// object connected to the controls so the next tap updates the same card.
retryContext.store.cloud.role = "organiser";
Object.assign(retryContext.store.event, {
  playerRoundMode: "scoring",
  playerPreviewDay: 1,
  playerPreviewId: "p1",
});
const activeHole = retryDay.p1[18];
const activeCard = retryDay.p1;
await retryContext.flushCloudRound(1, "p1");
assert.equal(retryDay.p1, activeCard);
assert.equal(retryDay.p1[18], activeHole);
activeHole.self.putts = 2;
await retryContext.flushCloudRound(1, "p1");
assert.equal(uploads.at(-1)[18].self.gross, 4);
assert.equal(uploads.at(-1)[18].self.putts, 2);
