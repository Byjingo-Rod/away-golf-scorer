import {assertCurrentRelease} from './release-check.mjs';
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");

assertCurrentRelease('html', html);
assertCurrentRelease('worker', sw);
assert.match(app, /function openPublishedGaHandicapUpdate/);
assert.match(app, /id="updateGaHandicaps"/);
assert.match(app, /Update Hcps/);
assert.match(app, /GA Handicaps cannot be changed because scoring has begun/);
assert.match(app, /firstDayScoreEntry\(index \+ 1\)/);
assert.match(app, /gaUpdateOnly: true/);
assert.match(app, /handicapUpdatePendingAt = new Date\(\)\.toISOString\(\)/);
assert.match(app, /delete store\.event\.finalUpdateCloudSentAt/);
assert.match(
  app,
  /Press Send All Set — Final Update to send them to the players' phones/,
);
assertCurrentRelease('backup', app);

console.log("Version 15.93.2 last-minute GA update checks passed.");
