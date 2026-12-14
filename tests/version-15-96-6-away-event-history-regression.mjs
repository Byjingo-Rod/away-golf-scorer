import {assertCurrentRelease} from './release-check.mjs';
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const index = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");

assert.equal(
  (app.match(/AWAY GOLF EVENTS PLAYED/g) || []).length,
  2,
  "the automatic event history must appear in both profile views",
);
assert.ok(
  !app.includes("LAST PLAYED AWAY GOLF EVENT"),
  "the obsolete manual profile field must be removed",
);
assert.match(app, /function recordAwayGolfEventPlayed\(event\)/);
assert.match(app, /\/\^Away Golf\\b\/i\.test\(eventName\)/);
assert.match(app, /australianDate\(date \+ "T12:00:00"\)/);
assert.match(app, /courses: courses\.join\(" · "\)/);
assert.match(app, /const awayGolfHistoryChanged = recordAwayGolfEventPlayed\(event\)/);
assert.match(app, /return awayGolfHistoryChanged;/);
assertCurrentRelease('html', index);
assertCurrentRelease('worker', sw);

console.log("15.96.6 Away Golf player event history regression checks passed");
