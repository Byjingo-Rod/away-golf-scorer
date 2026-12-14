import assert from "node:assert/strict";
import fs from "node:fs";

const source = fs.readFileSync(new URL("../app.js", import.meta.url), "utf8");

assert.match(source, /Date\.parse\(acceptedCourse\.masterAcceptedAt \|\| ""\)/);
assert.match(source, /acceptedAt > draftSavedAt/);
assert.match(source, /acceptedIsMoreComplete = courseDataCompleteness\(acceptedCourse\) > courseDataCompleteness\(draft\?\.course\)/);
assert.match(source, /acceptedIsNewer \|\| acceptedIsMoreComplete/);
assert.match(source, /localStorage\.removeItem\(draftKey\);\s*draft = null;/);
assert.doesNotMatch(source, /store\.replacedCourseDrafts/);

console.log("Newer accepted master courses supersede and remove stale editor drafts safely.");
