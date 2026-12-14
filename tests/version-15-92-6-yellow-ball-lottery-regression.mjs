import {assertCurrentRelease} from './release-check.mjs';
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const app = readFileSync(new URL("../app.js", import.meta.url), "utf8");
const html = readFileSync(new URL("../index.html", import.meta.url), "utf8");
const sw = readFileSync(new URL("../sw.js", import.meta.url), "utf8");

assertCurrentRelease('html', html);
assertCurrentRelease('worker', sw);
assert.match(app, /\["best3of4", "yellowBall"\]\.includes\(id\)/);
assert.match(app, /id === "yellowBall" \? \[5, 10, 15, 20\]/);
assert.match(app, /id === "yellowBall" \? \[1, 2, 3\]/);
assert.match(app, /id === "yellowBall" \? "Balls \/ Prize"/);
assertCurrentRelease('backup', app);

console.log("Version 15.92.6 Yellow Ball lottery prize checks passed.");
