const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("app.js", "utf8");
const match = source.match(/function ntpScoreSupportsClaim\(day, record\) \{[\s\S]*?\n  \}/);
assert(match, "NTP score validation must exist so the YES button can complete.");

let puttsCompetition = false;
const context = vm.createContext({
  competitionIsOn: (id) => id === "teamPutts" && puttsCompetition,
  scoreEntered: (value) => value !== "" && value != null,
});
vm.runInContext(match[0], context);

assert.equal(context.ntpScoreSupportsClaim(1, {}), true, "NTP works when putts are not part of the event.");
puttsCompetition = true;
assert.equal(context.ntpScoreSupportsClaim(1, {}), false, "Tracked putts must be entered first.");
assert.equal(context.ntpScoreSupportsClaim(1, { official: { gross: "P", putts: 0 } }), false, "A pickup cannot validate an NTP claim.");
assert.equal(context.ntpScoreSupportsClaim(1, { official: { gross: 4, putts: 2 } }), false, "Putts must equal strokes minus one.");
assert.equal(context.ntpScoreSupportsClaim(1, { official: { gross: 4, putts: 3 } }), true, "A tee shot reaching the green validates the claim.");

console.log("NTP confirmation checks passed.");
