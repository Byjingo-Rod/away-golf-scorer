import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const source = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const stylesheet = readFileSync(new URL("../styles.css", import.meta.url), "utf8");
const helper = source.match(/function enableHoleSwipe\(host\) \{[\s\S]*?\n  \}/)?.[0];
assert.ok(helper, "Scorer has the hole-swipe handler");
assert.equal((source.match(/enableHoleSwipe\(\$\("\.scoringPhone"\)\)/g) || []).length, 2,
  "ordinary and Ambrose scorecards both enable swiping");
assert.match(stylesheet, /\.scoringPhone\s*\{[^}]*touch-action:\s*pan-y/s,
  "vertical scrolling remains available while horizontal swipes are handled");

const handlers = {};
const clicks = [];
const buttons = {
  "#nextHole": {click: () => clicks.push("next")},
  "#prevHole": {click: () => clicks.push("previous")},
};
const host = {addEventListener: (name, handler, options) => { handlers[name] = {handler, options}; }};
const enableHoleSwipe = vm.runInNewContext(`(${helper})`, {$: selector => buttons[selector]});
enableHoleSwipe(null);
enableHoleSwipe(host);
assert.equal(handlers.touchstart.options.passive, true);
assert.equal(handlers.touchend.options.passive, true);

const start = (x, y, control = false, fingers = 1) => handlers.touchstart.handler({
  touches: Array.from({length: fingers}, () => ({clientX: x, clientY: y})),
  target: {closest: () => control},
});
const end = (x, y) => handlers.touchend.handler({changedTouches: [{clientX: x, clientY: y}]});

start(240, 100); end(150, 108);
assert.deepEqual(clicks, ["next"], "right-to-left swipe advances to the next hole");
start(150, 100); end(240, 108);
assert.deepEqual(clicks, ["next", "previous"], "left-to-right swipe returns to the previous hole");
start(240, 100); end(230, 190);
start(240, 100); end(160, 160);
start(240, 100); end(181, 100);
assert.deepEqual(clicks, ["next", "previous"], "vertical, diagonal and short gestures do not navigate");
start(240, 100, true); end(150, 100);
assert.deepEqual(clicks, ["next", "previous"], "gestures beginning on controls do not trigger navigation");

console.log("Passed: Scorer scorecards advance on left swipes, return on right swipes, and leave controls and vertical scrolling usable.");
