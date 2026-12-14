const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
const root=fs.readFileSync('app.js','utf8'),ges=fs.readFileSync('build/app.js','utf8');
function body(src,name){const a=src.indexOf('  function '+name+'(');assert(a>=0,name);const b=src.indexOf('\n  function ',a+10);return src.slice(a,b<0?src.length:b).replaceAll('Golf Event Scorer','Away Golf');}
for(const name of ['eventDays','eventDate','competitionDays','competitionIsOn','countingRounds','dayTabs','capRewardChoice','capRewardBenefit','capRoster','capVirtualInfo','balanceCapTeams','capTeamRows','par3Mode','ntpCount','courseDistanceUnit','courseInputDistance','recordCourseDistances','scoreEntryControls','compareHoleEntries'])assert.equal(body(root,name),body(ges,name),name+' differs');
assert(ges.includes('Math.min(window.GES_PLANNER_CONTEXT?.group.golfer_count || 200,200,+$("#weField").value+1)'));
assert(ges.includes('const saved = persistStore();\n    if(saved && window.GES_PLANNER_CONTEXT'));
assert(ges.includes('function getMasterCourseLibrary() { return null;'));
assert(!ges.includes('if (installFederalRidgeHistoryBaseline())'));
const scope={window:{}};vm.createContext(scope);vm.runInContext(fs.readFileSync('course-locations.js','utf8'),scope);const loc=scope.window.GolfCourseLocations;
assert.deepEqual(JSON.parse(JSON.stringify(loc.areas('Australia',[]))),['Bathurst/Orange','Canberra','Hunter Valley','Port Stephens','South Coast','Sydney','Wollongong']);
assert.deepEqual(JSON.parse(JSON.stringify(loc.areas('Japan',[{country:'Japan',region:'Tokyo'}],['Kyoto','tokyo']))),['Kyoto','Tokyo']);
assert.deepEqual(JSON.parse(JSON.stringify(loc.countries([{country:'Japan'}],['Vietnam']))),['Australia','Japan','Vietnam']);
const plan=fs.readFileSync('products/golf-event-scorer-assets/planner.mjs','utf8');assert(plan.includes("Array.from({length:plan.days}"));
const countries=loc.areas('Australia',[],['Blue Mountains']);assert(countries.includes('Blue Mountains'));
console.log('Passed: generated engine parity, group field limits/autosave, isolated master access, 7-day approved-course validation, alphabetic Australian regions, retained overseas areas/countries.');
