import fs from "node:fs";
import assert from "node:assert/strict";

const app = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");

assert.match(app, /Scoring to be completed using the App while playing/);
assert.match(app, /planAlternativeScoring/);
assert.match(app, /After round — final Gross Strokes only/);
assert.match(app, /After round — final Stableford points only/);
assert.match(app, /competitionNeedsEverySelectedDay/);
assert.match(app, /finalScoreCompetitionAllowed/);
assert.match(app, /name="strokeDailyResults"/, "Daily Stroke prizes must have an independent control");
assert.match(app, /name="strokeAggregateEnabled"/, "Overall Stroke prizes must have an independent control");
const definitions = app.slice(app.indexOf("  function leaderboardDefinitions("), app.indexOf("  function calculateLeaderboard("));
assert.match(definitions, /event\.strokeDailyResults/, "Daily Stroke leaderboards must use the independent daily setting");
assert.match(definitions, /event\.strokeAggregateEnabled/, "Aggregate Stroke leaderboards must use the independent overall setting");

console.log("Version 15.96.2 score-entry and combined Stroke prize checks passed");
