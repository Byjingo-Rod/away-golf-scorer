import assert from "node:assert/strict";
import fs from "node:fs";

const app = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
const css = fs.readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = fs.readFileSync(new URL("../sw.js", import.meta.url), "utf8");

const start = app.indexOf("function safeCloudBundle");
const end = app.indexOf("async function reviewSafeCloudConflicts", start);
assert.ok(start > 0 && end > start);
const safeBundle = app.slice(start, end);

// Passive organiser displays must accept the player phone's verified online
// card instead of comparing it with an older score previously rendered on the
// organiser PC or tablet.
assert.match(safeBundle, /for\(const row of clone\.scores\|\|\[\]\)\s*\{/);
assert.match(safeBundle, /if\(store\.cloud\?\.role==="organiser"\)continue;/);
assert.ok(
  safeBundle.indexOf('if(store.cloud?.role==="organiser")continue;') <
    safeBundle.indexOf('AwayCloud.reconcile(id,"score"'),
);

assert.match(css, /\.courseTransferActions > \.backupImportLabel\s*\{[\s\S]*?font-size:\s*13\.3333px/);

console.log("15.96.46 organiser score authority regression passed");

// An organiser's hole entry must survive the previous online row arriving
// between tapping the score and tapping the putts.
const vm = await import("node:vm");
const timers = new Map();
const chains = new Map();
let state = {};
const markerCard = {18: {self: {gross: "P"}}};
const store = {
  cloud: {eventId: "killara", role: "organiser"},
  event: {scoring: {day1: {mees: markerCard}}},
};
const startGuard = app.indexOf("  function shouldApplyOrganiserScore(");
const endGuard = app.indexOf("  function applyRemoteCloud(", startGuard);
const shouldApply = vm.runInNewContext(
  app.slice(startGuard, endGuard) + "\nshouldApplyOrganiserScore",
  {
    store,
    cloudRoundTimers: timers,
    cloudRoundChains: chains,
    AwayCloud: {roundSaveState: (_event, _day, player) => player === "mees" ? state : {}},
  },
);
const old = {day: 1, scorer_player_id: "mees", revision: 85, score_data: {18: {self: {}}}};
const refresh = row => {
  if (shouldApply(row)) store.event.scoring.day1[row.scorer_player_id] = row.score_data;
};
assert.match(app, /store\.cloud\?\.role !== "organiser" \|\| shouldApplyOrganiserScore\(row\)/);
timers.set("1:mees", 1);
refresh(old);
assert.equal(store.event.scoring.day1.mees[18].self.gross, "P");
timers.clear();
chains.set("1:mees", Promise.resolve());
refresh(old);
assert.equal(store.event.scoring.day1.mees[18].self.gross, "P");
chains.clear();
state = {pending: true};
refresh(old);
assert.equal(store.event.scoring.day1.mees[18].self.gross, "P");
assert(shouldApply({...old, scorer_player_id: "bowyer"}));
state = {savedAt: 1, revision: 86};
refresh(old);
assert.equal(store.event.scoring.day1.mees[18].self.gross, "P");
assert(shouldApply({...old, revision: 87}));
