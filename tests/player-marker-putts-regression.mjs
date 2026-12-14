import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");
const modal = {};
const nodes = {"#modalContent": modal, "#virtualScorer": {}, "#backEmergency": {},
  ".fastEntryHelp": {}, "#reviewVirtualCard": {}, "#virtualCardCheck": {classList: {add() {}}}};
const cards = {};
let putting = false;
let accepted = 0;
const inputs = () => Array.from(modal.innerHTML.matchAll(/data-vcard="([^"]+)"/g),
  match => ({dataset: {vcard: match[1]}, value: match[1].endsWith("Gross") ? "5" : "0", focus() {}}));
const context = vm.createContext({
  $: key => nodes[key] ?? inputs().find(input => key.includes('"' + input.dataset.vcard + '"')),
  $$: inputs,
  dayFieldIds: () => ["a", "b"], NO_PARTNER_ID: "none", markerTargetFor: () => "b",
  competitionIsOn: (type, day) => type === "teamPutts" && day === 2 && putting,
  store: {event: {}}, course: () => ({name: "Jack's Point"}),
  eventCourseScorecard: () => ({par: Array(18).fill(4)}), scoringDayStore: () => ({}),
  scoreEntered: value => value != null && value !== "", esc: String,
  player: id => ({name: id}), playerSurname: String, emergencyPlayerOptions: () => "",
  openEmergencyRecovery() {}, confirm: () => true,
  scoreRecord: (_day, _player, hole) => cards[hole] ??= {},
  recordOrganiserCorrection() {}, emergencyLog() {}, emergencyFinaliseIfVerified() {},
  writeLocalStore() {}, queueCloudRound() {}, closeEmergencyRecovery() {}, renderHome() {},
  renderLeaderboard() {}, alert: () => { accepted++; },
});
vm.runInContext(source.slice(source.indexOf("  function virtualCardWarnings("),
  source.indexOf("  function emergencyRuleText(")), context);

for (const enabled of [false, true]) {
  putting = enabled;
  context.renderVirtualCard(2, "a");
  assert.equal(inputs().length, enabled ? 72 : 36);
  assert.equal(modal.innerHTML.includes("<br>Putts"), enabled);
  assert.match(modal.innerHTML, enabled ? /of 72 entries/ : /of 36 entries/);
  nodes["#reviewVirtualCard"].onclick();
  assert.equal(cards[18].self.putts, enabled ? 0 : undefined);
  assert.equal(cards[18].official.putts, enabled ? 0 : undefined);
}
const card = [{h: 1, selfGross: "4", officialGross: "P", selfPutts: "", officialPutts: ""}];
assert.equal(context.virtualCardWarnings(card, false).length, 0);
assert.equal(context.virtualCardWarnings(card, true).length, 2);
assert.equal(accepted, 2);
console.log("Player–Marker recovery respects the selected day's putting competition.");
