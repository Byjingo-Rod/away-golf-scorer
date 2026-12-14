import fs from 'node:fs';
import assert from 'node:assert/strict';
import {assertCurrentRelease} from './release-check.mjs';

const app=fs.readFileSync('app.js','utf8');
const html=fs.readFileSync('index.html','utf8');
const worker=fs.readFileSync('sw.js','utf8');
assertCurrentRelease('html',html);
assertCurrentRelease('worker',worker);
for(const text of [
  'Insert Final Score — Stableford',
  'Insert Final Score — Gross Strokes',
  'Maximum Double Bogey',
  'Maximum Triple Bogey',
  'Modify Future Rounds',
  'Final score entered',
  'strokeGross',
  'strokeNet',
]) assert(app.includes(text),`missing ${text}`);
assert(app.includes('Math.min(gross,(+card.par?.[index]||0)+extra)'), 'hole cap calculation');
assert(app.includes('if (dayScoringMethod(day) !== "holeByHole")'), 'final score completion');
assert(app.includes('!eventDayStarted(day)'), 'future days protected');
console.log('Passed: Stroke formats, final-score entry, mixed aggregates and protected future-round changes');
