import {assertCurrentRelease} from './release-check.mjs';
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");

assertCurrentRelease('html', html);
assertCurrentRelease('worker', sw);
assert.match(
  app,
  /TEE_MARKER_COLOURS = \[[\s\S]*?"Yellow",[\s\S]*?"Green",[\s\S]*?"Red"/,
  "Green must be available in course tee-colour dropdowns",
);
assert.match(
  app,
  /const valid = saved\.filter\(tee => available\.includes\(tee\)\)\.slice\(0, 3\)/,
  "category tee selection must retain approved canonical tee IDs",
);
assert.match(
  app,
  /enabledEventTeesForCategory\(W\.event,\s*day,\s*category\)/,
  "planning must read each category tee set",
);
assert.match(app, /function saveEventGaToPlayerProfiles/);
assert.match(app, /p\.ga = \+ga/);
assert.match(app, /p\.gaCategory = eventGaCategory\(id, event\)/);
assert.match(
  app,
  /saveEventGaToPlayerProfiles\(allIds, W\.event\)/,
  "saving or calculating must retain the latest GA for the next event",
);
assertCurrentRelease('backup', app);

console.log("Version 15.93.2 three-tee and Green marker checks passed.");
