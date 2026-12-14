import {assertCurrentRelease} from './release-check.mjs';
import assert from "node:assert/strict";
import fs from "node:fs";

const index = fs.readFileSync(new URL("../index.html", import.meta.url), "utf8");
const app = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
const css = fs.readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const sw = fs.readFileSync(new URL("../sw.js", import.meta.url), "utf8");

assertCurrentRelease('html', index);
assertCurrentRelease('backup', app);
assertCurrentRelease('worker', sw);

// Saved teams still survive another pass through the event wizard.
assert.match(app, /groupSetup: oldGroups \|\| \{\}/);
assert.doesNotMatch(app, /store\.event\.groupSetup = \{\}/);
assert.match(app, /id="unlockGroups"/);

// Special Rules use real list items so wrapped lines retain a hanging indent.
assert.match(app, /<ul id="specialRules"[\s\S]*?contenteditable="true"/);
assert.match(app, /function specialRulesEditorHtml\(text\)/);
assert.match(css, /\.specialRulesEditor li \+ li/);

// Final Check shows the first tee holes and retains official-card confirmation.
assert.match(app, /Starting Tee:/);
assert.doesNotMatch(app, /Scorecard: Valid · OUT/);
assert.match(app, /Official Course Scorecards:/);

// Phone leaderboard removes redundant Single tables and adds useful context.
assert.doesNotMatch(app, /showOnDay2: true/);
assert.match(app, /d\.scope === "overall"/);
assert.match(app, /Points Gained/);
assert.match(app, /Total Par 3 Holes/);

console.log("Version 15.86.8 regression checks passed.");
