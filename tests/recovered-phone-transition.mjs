import fs from 'node:fs';
import vm from 'node:vm';
import assert from 'node:assert/strict';
const src = fs.readFileSync(process.argv[2] || 'app.js', 'utf8');
function extract(name) {
  const start = src.indexOf('  function ' + name + '(');
  assert(start >= 0, name);
  const open = src.indexOf('{', src.indexOf(') {', start) + 2);
  let depth = 0;
  for (let i = open; i < src.length; i++) {
    if (src[i] === '{') depth++;
    if (src[i] === '}' && !--depth) return src.slice(start, i + 1);
  }
  throw Error(name);
}
let accepted = true, complete = true, finalised = true, route, saves = 0;
const nodes = new Map();
const host = {innerHTML: ''};
const ctx = {document: {getElementById: () => host}, store: {event: {}, cloud: {role: 'player', playerId: 'Dom'}},
  $: id => id === '#playerExperience' ? host : nodes.get(id) || (nodes.set(id, {}), nodes.get(id)),
  explicitlyRecoveredPlayer: () => accepted, roundFinalisedFor: () => finalised,
  officialCardProgress: () => ({complete}), releaseRoundWakeLock() {},
  writeLocalStore() {saves++}, persistStore() {}, save() {}, initialiseGroups() {},
  manualDayFinalised: () => false, dayFieldIds: () => ['Dom', 'David'],
  eventDays: () => [1,2,3,4,5], eventDayComplete: day => day < 5,
  scheduleScoringOpening() {}, scoringIsOpen: () => true, isPlayerDevice: () => true,
  ambroseIsOn: () => false, renderHoleScoring: () => {route = 'scoring'},
  renderRoundVerification: () => {route = 'verify'},
  renderCompletedScorecard: () => {route = 'completed'}, NO_PARTNER_ID: 'none'};
vm.createContext(ctx);
if (src.includes('  function gesRenderPlayerExperience() {')) vm.runInContext(extract('gesRenderPlayerExperience'), ctx);
for (const name of ['recoveredRoundAccepted', 'syncRecoveredPlayerRound', 'renderPlayerExperience']) vm.runInContext(extract(name), ctx);
function reset(mode = 'scoring', playerId = 'Dom') {
  ctx.store.cloud.playerId = playerId;
  ctx.store.event = {days: 5, playerPreviewDay: 4, playerPreviewId: playerId,
    playerRoundMode: mode, playerHolePos: 10, playerVerificationStage: 'marked',
    returnToMarkedVerification: true, scoring: {day4: {Dom: {'10': {self: {gross: 5}}}}}};
}
// Both a failed phone and its marker leave their saved scoring/checking route.
for (const [id, mode] of [['Dom', 'scoring'], ['David', 'verify']]) {
  reset(mode, id); const scores = JSON.stringify(ctx.store.event.scoring);
  ctx.renderPlayerExperience(); assert.equal(route, 'completed');
  assert.equal(ctx.store.event.playerVerificationStage, 'mine');
  assert.equal(ctx.store.event.returnToMarkedVerification, false);
  assert.equal(JSON.stringify(ctx.store.event.scoring), scores);
}
// An unfinished ordinary round resumes at the same hole; incomplete/unaccepted
// recovery never bypasses checking. Preview remains available after completion.
accepted = false; reset(); ctx.renderPlayerExperience(); assert.equal(route, 'scoring');
assert.equal(ctx.store.event.playerHolePos, 10);
reset('verify'); ctx.renderPlayerExperience(); assert.equal(route, 'verify');
accepted = true; complete = false; reset(); ctx.renderPlayerExperience(); assert.equal(route, 'scoring');
complete = true; finalised = false; reset('verify'); ctx.renderPlayerExperience(); assert.equal(route, 'verify');
finalised = true; reset('preview'); assert.equal(ctx.syncRecoveredPlayerRound(4, 'Dom'), false);
// Exercise the actual read-only card's next-day button, without writing scores.
Object.assign(ctx, {player: () => ({name: 'Dom'}), eventPlayer: () => ({name: 'Dom'}), course: () => ({name: 'Laguna'}),
  eventCourseScorecard: () => ({par: Array(18).fill(4), index: Array.from({length: 18}, (_,i) => i+1)}),
  playerDailyHandicap: () => 12, playerGroupContext: () => ({groupIndex: 0, setup: {starts: [1]}}),
  scoreSequence: () => Array.from({length: 18}, (_,i) => i+1), playerHoleEntry: () => ({putts: 1}), findOfficialForPlayer: () => ({gross: 5, putts: 2}),
  stablefordStrokeCount: () => 1, stablefordPoints: () => 2, scoreEntered: v => v != null && v !== '',
  formatPlayingHandicap: String, playerFirstName: () => 'Dom', esc: String});
vm.runInContext(extract('renderCompletedScorecard'), ctx);
reset('completed'); ctx.renderCompletedScorecard('Dom', 4);
assert(host.innerHTML.includes('VIEW DAY 5'));
assert.match(host.innerHTML, /90 strokes · 36 pts · 36 putts/);
assert(host.innerHTML.includes('organiser accepted this round'));
const before = JSON.stringify(ctx.store.event.scoring);
ctx.renderPlayerExperience = () => {route = 'preview'};
ctx.$('#nextFromCompletedCard').onclick();
assert.equal(ctx.store.event.playerPreviewDay, 5);
assert.equal(ctx.store.event.playerRoundMode, 'preview');
assert.equal(ctx.store.event.playerHolePos, 0);
assert.equal(JSON.stringify(ctx.store.event.scoring), before);
assert(saves > 0);
console.log('Passed: accepted recovery releases scoring and verification; next-day navigation preserves scores; unfinished reconnect, incomplete/unaccepted recovery and preview retain normal behaviour.');

// A marker can finish after the organiser accepted the other player's
// official card, even if that player's checking copy never synced.
Object.assign(ctx, {
  markerTargetFor: id => id === 'David' ? 'Stephen' : 'David',
  competitionIsOn: () => false,
  scorerStore: (day, id) => ctx.store.event.scoring['day' + day][id],
  grossScoresAgree: (_day, _id, _hole, official, checked) => official === checked,
  roundFinalisedFor: (day, id) => Boolean(ctx.scorerStore(day, id)?._meta?.finalisedAt),
  officialCardProgress: (day, id) => ({complete: Boolean(ctx.scorerStore(day, id)?.complete)}),
  explicitlyRecoveredPlayer: () => false,
});
vm.runInContext(extract('markedScorecardVerification'), ctx);
const david = {complete: true};
const stephen = {complete: true, _meta: {finalisedAt: '2026-11-30T09:00:00Z', emergencyFinalised: true}};
for (let hole = 1; hole <= 18; hole++) {
  david[hole] = {official: {playerId: 'Stephen', gross: 5}};
}
ctx.store.event.scoring = {day1: {David: david, Stephen: stephen}};
const beforeRecoveryCheck = JSON.stringify(ctx.store.event.scoring);
assert(ctx.recoveredRoundAccepted(1, 'Stephen'));
assert(ctx.markedScorecardVerification(1, 'David').recoveryAccepted);
assert.equal(ctx.markedScorecardVerification(1, 'David').mismatches.length, 0);
assert.equal(JSON.stringify(ctx.store.event.scoring), beforeRecoveryCheck);
for (const field of ['emergencyFinalised', 'finalisedAt']) {
  const value = stephen._meta[field];
  delete stephen._meta[field];
  assert.equal(ctx.markedScorecardVerification(1, 'David').mismatches.length, 18);
  stephen._meta[field] = value;
}
stephen.complete = false;
assert.equal(ctx.markedScorecardVerification(1, 'David').mismatches.length, 18);
console.log('Passed: a complete organiser-accepted card does not require a missing checking copy; incomplete or unaccepted cards still require verification.');

Object.assign(ctx, {
  dayFieldIds: () => ['David', 'Stephen'],
  scoringDayStore: day => ctx.store.event.scoring['day' + day],
  verificationIssueCount: () => 0,
  ambroseIsOn: () => false,
  submittedManualCard: () => null,
});
ctx.store.cloud = {role: 'organiser', eventId: 'test'};
ctx.store.event.locked = true;
ctx.officialCardProgress = (day, id) => {
  const complete = Boolean(ctx.scorerStore(day, id)?.complete);
  return {complete, entered: complete ? 18 : 0};
};
for (const name of ['livePlayerStatus', 'canFinaliseAgreedCard']) vm.runInContext(extract(name), ctx);
stephen.complete = true;
assert.equal(ctx.livePlayerStatus(1, 'Stephen').state, 'finalised');
assert.equal(ctx.livePlayerStatus(1, 'David').state, 'ready');
assert(ctx.canFinaliseAgreedCard(1, 'David'));
ctx.verificationIssueCount = () => 1;
assert.equal(ctx.livePlayerStatus(1, 'David').state, 'attention');
assert(!ctx.canFinaliseAgreedCard(1, 'David'));
console.log('Passed: Day 1 Progress recognises the recovered player and offers organiser finalisation only when the marker’s own scores agree.');

// Killara had an 18-hole official gross card with a missing official putt.
ctx.officialCardProgress = () => ({entered: 18, puttsEntered: 17, complete: false});
ctx.competitionIsOn = () => true;
const missingPutt = ctx.livePlayerStatus(1, 'David');
assert.equal(missingPutt.state, 'attention');
assert.equal(missingPutt.detail, 'Official putts missing on 1 hole');
assert(!ctx.canFinaliseAgreedCard(1, 'David'));
console.log('Passed: a complete set of gross scores with a missing required putt still needs attention.');
