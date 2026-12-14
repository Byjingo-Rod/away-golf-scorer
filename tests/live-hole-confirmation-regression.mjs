import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const app = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
const safeCloud = fs.readFileSync(new URL("../safe-cloud.js", import.meta.url), "utf8");
const storage = new Map();
const window = {addEventListener() {}};
const localStorage = {
  get length() { return storage.size; },
  key: index => [...storage.keys()][index],
  getItem: key => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
  removeItem: key => storage.delete(key),
};
const score = (playerId, gross, putts) => ({playerId, gross, putts});
const phone = {self: score("David", 5, 2), official: score("Peter", 4, 1)};
const remote = {Peter: {}};
const AwayCloud = {};
const context = vm.createContext({
  window, localStorage, setTimeout, clearTimeout, AwayCloud, cloudScoreRevisions: new WeakMap(),
  store: {cloud: {eventId: "test", role: "player"}, event: {playerRoundMode: "scoring"}},
  scoringDayStore: () => remote,
  organiserCorrectionFor: () => null,
  scoreEntered: value => value != null && value !== "",
  grossScoresAgree: (_day, _id, _hole, left, right) =>
    left === right || (left === "P" && right === 8) || (left === 8 && right === "P"),
});
vm.runInContext(safeCloud, context);
window.GolfSafeCloud.install(AwayCloud);
for (const name of ["starterNoticeForPlayer", "pendingStarterNotice", "findOfficialForPlayer", "puttsExceedStrokes", "compareHoleEntries",
  "scoringHoleStatus", "renderPlayerExperienceAfterCloudRefresh"]) {
  const start = app.indexOf("  function " + name + "(");
  assert.ok(start >= 0, name);
  vm.runInContext(app.slice(start, app.indexOf("\n  }", start) + 4), context);
}
const status = () => context.scoringHoleStatus(1, "David", "Peter", 1, phone, true, true);
const acknowledge = (revision, data = phone) =>
  AwayCloud.safeReconcileAcknowledged("test", "score", {1: data}, revision, 1, "David");

assert.equal(status(), "uploading", "local scores alone never turn a hole green");
acknowledge(12);
assert.equal(status(), "waiting", "upload is separate from having both cards");
remote.Peter[1] = {self: score("Peter", 4, 1), official: score("David", 6, undefined)};
assert.equal(status(), "mismatch", "known strokes differ even when remote putts are missing");
remote.Peter[1].official = score("David", 5, 2);
assert.equal(status(), "complete", "the two uploaded cards agree");

const stale = {1: {self: score("David", 3, 2), official: phone.official}};
const after = AwayCloud.reconcile("test", "score", {1: phone}, stale, 11, 1, "David");
assert.equal(after[1].self.gross, 5);
assert.equal(AwayCloud.roundSaveState("test", 1, "David").revision, 12);
phone.self.gross = 8;
assert.equal(status(), "mismatch");
remote.Peter[1].official.gross = "P";
assert.equal(status(), "uploading");
acknowledge(13);
assert.equal(status(), "equivalent", "matching Stableford points do not earn a green tick");
phone.self.putts = 9;
assert.equal(status(), "invalid");

let patched = 0;
const refreshedTracker = {refresh: () => { patched++; }};
context.document = {
  querySelector(selector) {
    if (selector === "#scorePage.active") return {};
    if (selector === "#holeScoreStatus") return refreshedTracker;
    throw new Error("Refresh tried to replace the current scoring screen");
  },
};
context.renderPlayerExperienceAfterCloudRefresh();
assert.equal(patched, 1);
console.log("Live hole confirmation, out-of-order refresh and in-place scoring updates passed.");

// The organiser read revision 12 while play was in progress and the phones
// finished online afterwards. The latest read proves which values arrived.
phone.self = score("David", 6, 2);
remote.Peter[1].official = score("David", 6, 2);
const observed = {revision: 14, score_data: {1: structuredClone(phone)}};
context.store.cloud.role = "organiser";
context.cloudScoreRevisions = new WeakMap([
  [context.store.cloud, new Map([["1:David", observed]])],
]);
assert.equal(status(), "complete", "a newer cloud read clears false pending on organiser preview");
context.store.cloud.role = "player";
assert.equal(status(), "complete", "a newer cloud read clears false pending for a joined player");
assert.equal(AwayCloud.roundSaveState("test", 1, "David").revision, 13, "display must preserve the merge base");
phone.self.gross = 7;
remote.Peter[1].official.gross = 7;
assert.equal(status(), "uploading", "an unsaved edit cannot be called agreed");
observed.revision = 12;
observed.score_data[1].self.gross = 7;
assert.equal(status(), "uploading", "an older snapshot cannot supersede a newer receipt");

const playerConnection = {role: "player", eventId: "test", playerId: "David", joinCode: "FIRST"};
context.store.cloud = playerConnection;
let stopCount = 0;
const preparedEvents = [];
let receivePoll;
let appliedPolls = 0;
Object.assign(context, {
  cloudChannel: null,
  cloudBusy: false,
  isSpectatorDevice: () => false,
  retirePhoneFromArchivedEvent: () => false,
  applyRemoteCloud: () => { appliedPolls++; },
  setCloudMessage: () => {},
  closeCloudConnection: () => { stopCount++; context.cloudChannel = null; },
  preparePhoneForJoinedEvent: id => preparedEvents.push(id),
});
AwayCloud.subscribe = (_id, onChange) => { receivePoll = onChange; return {}; };
for (const name of ["connectJoinedPlayer", "watchCloudEvent"]) {
  const start = app.indexOf("  function " + name + "(");
  assert.ok(start >= 0, name);
  vm.runInContext(app.slice(start, app.indexOf("\n  }", start) + 4), context);
}
context.watchCloudEvent();
const previousPoll = receivePoll;
context.connectJoinedPlayer("test", "REJOIN", "David");
context.watchCloudEvent();
assert.equal(context.store.cloud, playerConnection, "same-player rejoin keeps in-flight saves attached");
assert.equal(playerConnection.joinCode, "REJOIN");
assert.equal(previousPoll({}), true, "same-player rejoin continues to accept the active poll");
assert.equal(appliedPolls, 1);
assert.equal(stopCount, 0);
context.connectJoinedPlayer("another", "ANOTHER", "Peter");
context.watchCloudEvent();
assert.equal(stopCount, 1, "switching player events releases the old poll");
assert.deepEqual(preparedEvents, ["another"]);
assert.equal(previousPoll({}), false, "a late update from the old event is discarded");
assert.equal(receivePoll({}), true, "the replacement poll applies updates");
assert.equal(appliedPolls, 2);
