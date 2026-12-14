import {assertCurrentRelease} from './release-check.mjs';
import assert from "node:assert/strict";
import fs from "node:fs";

const app = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
const cloud = fs.readFileSync(new URL("../cloud.js", import.meta.url), "utf8");
const html = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = fs.readFileSync(new URL("../sw.js", import.meta.url), "utf8");
const sql = fs.readFileSync(
  new URL("../supabase_v15_86_19_spectator_count.sql", import.meta.url),
  "utf8",
);

assertCurrentRelease('html', html);
assertCurrentRelease('worker', sw);
const colours=JSON.parse(app.match(/const TEE_MARKER_COLOURS = (\[[^;]+\])/)[1].replace(/,\s*\]/g,']'));
for(const colour of ['Black','Blue','White','Yellow','Red','Silver','Brown','Gold'])assert(colours.includes(colour));
assert.match(app, /id="\$\{key\}Colour"/);
assert.match(app, /const teeEntryOrder = \[\.\.\.\$\$\('\.teeDetailEntry'\)\]/);
assert.match(app, /eventTeeMarkerColour\(day,store\.event,category\)/);
assert.match(app, /<small>Playing Tee<\/small><b>\$\{previewStage \? esc\(eventTeeMarkerColour\(day,store\.event,eventCourseCategory\(day,store\.event,selected\)\)\)/);
assert.match(app, /<summary>View Complete Draw<\/summary>/);
assert.match(app, /<b>Spectators watching this event<\/b><span>\$\{\+\(store\.cloudSpectatorCount \|\| 0\)\}<\/span>/);
assert.match(cloud, /away_event_spectator_count/);
assert.match(sql, /create table if not exists public\.away_event_spectators/);
assert.match(sql, /last_seen >= now\(\) - interval '30 seconds'/);

console.log("Version 15.86.19 regression checks passed.");
