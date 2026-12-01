import assert from "node:assert/strict";
import fs from "node:fs";

const source = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");

function functionSource(name) {
  const start = source.indexOf(`function ${name}(`);
  assert.notEqual(start, -1, `${name} must exist`);
  const open = source.indexOf("{", source.indexOf(") {", start) + 2);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    if (source[i] === "}" && --depth === 0) return source.slice(start, i + 1);
  }
  throw new Error(`Could not read ${name}`);
}

const refresh = functionSource("renderPlayerExperienceAfterCloudRefresh");
assert.match(refresh, /#scorePage\.active/);
assert.match(refresh, /#playerExperience \.playerRulesPanel/);
assert.match(refresh, /rulesScrollTop/);
assert.match(refresh, /rules\.scrollTop = rulesScrollTop/);
assert.match(refresh, /renderPlayerExperience\(\)/);
assert.match(refresh, /requestAnimationFrame/);
assert.match(
  functionSource("applyRemoteCloud"),
  /renderPlayerExperienceAfterCloudRefresh\(\)/,
  "cloud updates must preserve the phone's reading position",
);

console.log("Rules scroll-position refresh regression checks passed.");

// Background updates must keep the native player picker attached to the DOM.
// Replacing it would dismiss a menu the organiser is using.
const vm = await import("node:vm");
const layout = vm.runInNewContext(
  functionSource("renderPlayerPreviewLayout") + "\nrenderPlayerPreviewLayout",
  {esc: String, dayTabs: (_attribute, day) => day === 1 ? "" : "<div>Day 2</div>"},
);
const players = [{id: "ben", name: "Ben Mees"}, {id: "sam", name: "Sam Howe"}];
const picker = {value: "ben", options: players.map(({id, name}) => ({value: id, text: name}))};
const phone = {classList: {contains: value => value === "phoneShell"}};
const host = {
  firstElementChild: {
    querySelector: selector => selector === "#previewPlayer" ? picker : null,
    nextElementSibling: phone,
  },
};
layout(host, 1, players, "ben", "<div>Updated score</div>");
assert.equal(host.innerHTML, undefined);
assert.equal(host.firstElementChild.querySelector("#previewPlayer"), picker);
assert.equal(phone.outerHTML, "<div>Updated score</div>");
layout(host, 2, players, "ben", "<div>Day 2 score</div>");
assert.match(host.innerHTML, /<div>Day 2<\/div>/);
layout(host, 1, players.slice(0, 1), "ben", "<div>New roster</div>");
assert.doesNotMatch(host.innerHTML, /Sam Howe/);
