const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('app.js','utf8');
function extract(name){const start=source.indexOf('  function '+name+'(');assert(start>=0,name);const end=source.indexOf('\n  }',start);return source.slice(start,end+4);}
const plain=v=>JSON.parse(JSON.stringify(v));
const nodes=new Map();
function node(key){if(!nodes.has(key))nodes.set(key,{value:'',parentElement:{set innerHTML(html){parse(html)}},options:[],listeners:{},classList:{add(){},remove(){}},focus(){},select(){},addEventListener(k,f){this.listeners[k]=f},insertAdjacentHTML(where,html){parse(html)},get innerHTML(){return this.html||''},set innerHTML(html){this.html=html;parse(html)}});return nodes.get(key);}
function parse(html){for(const match of html.matchAll(/<input\b([^>]+)>/g)){const id=match[1].match(/\bid="([^"]+)"/),val=match[1].match(/\bvalue="([^"]*)"/);if(id)node('#'+id[1]).value=val?.[1]||'';}for(const match of html.matchAll(/<select\b([^>]+)>([\s\S]*?)<\/select>/g)){const id=match[1].match(/\bid="([^"]+)"/);if(!id)continue;const n=node('#'+id[1]);n.options=[...match[2].matchAll(/<option\b([^>]*)>([\s\S]*?)<\/option>/g)].map(m=>({value:m[1].match(/value="([^"]*)"/)?.[1]??m[2],textContent:m[2],selected:/\bselected\b/.test(m[1]),disabled:/\bdisabled\b/.test(m[1])}));n.value=(n.options.find(o=>o.selected)||n.options[0])?.value||'';}for(const match of html.matchAll(/<textarea\b[^>]*id="([^"]+)"[^>]*>([\s\S]*?)<\/textarea>/g))node('#'+match[1]).value=match[2];}
const draftStorage=new Map();
const localStorage={getItem:k=>draftStorage.get(k)||null,setItem:(k,v)=>draftStorage.set(k,v),removeItem:k=>draftStorage.delete(k)};
const ctx={australianDateTime:value=>String(value),structuredClone,GolfCourseCategories:require("../course-categories.js"),localStorage,window:{},console,JSON,Math,Number,Array,Map,Set,Date,store:{courses:[],event:{days:3,competitions:['teamPutts'],competitionDays:{teamPutts:[2]}}},EVENT_TEES:['back','middle','front'],EVENT_TEE_LABELS:{back:'Back',middle:'Middle',front:'Front'},TEE_MARKER_COLOURS:['Blue','White','Yellow'],$:node,$$:selector=>selector==='.teeDetailEntry'?['back','middle','front'].flatMap(tee=>['Colour','Slope','Scratch','Par','Length'].map(field=>node('#'+tee+field))):[],esc:String,gcCourseName:String,teeMarkerColour:tee=>({back:'Blue',middle:'White',front:'Yellow'}[tee]),ensureCourseData(){},renderCoursesAdmin(){},writeLocalStore(){},confirm:()=>true,alert:m=>{ctx.lastAlert=m},save:()=>{ctx.saved=plain(ctx.store);return true},course:id=>ctx.store.courses.find(c=>c.id===id),version:c=>c?.versions?.[0]};
// Simulate an immediately confirmed master save. Production now retains the
// draft until this confirmation rather than deleting it before cloud sync.
ctx.queueMasterCourse=course=>localStorage.removeItem('awayGolfCourseDraft:'+course.id);ctx.queueMasterCountry=()=>{};vm.createContext(ctx);vm.runInContext(fs.readFileSync('course-locations.js','utf8'),ctx);ctx.GolfCourseLocations=ctx.window.GolfCourseLocations;vm.runInContext('const COURSE_AU_STATES = ["ACT","NSW","NT","QLD","SA","TAS","VIC","WA"];',ctx);
for(const name of ['cleanCourseLocation','courseCountryList','canonicalCourseCountry','addCourseCountry','courseLocationMatches','courseLocationIssues','courseRegionList','courseRegionField','bindCourseRegion','bindCourseProvince','courseLocationFields','courseStateField','eventDays','competitionDays','competitionIsOn','courseDistanceUnit','courseDistanceAbbrev','courseHoleDistance','courseInputDistance','recordCourseDistances','courseDistanceTotal','cloneCourseCard','ensureTeeScorecards','courseScorecard','validateCourseScorecard','courseDetail','scoreEntryControls'])vm.runInContext(extract(name),ctx);
ctx.scoreEntered=value=>value!==''&&value!=null;

// A complete hidden Red card must not cause the two-tee choice to reset to three.
const limitedCourse={id:'tee-count-test',name:'Tee Count Test',teePositionCount:3,activeScorecardTee:'front',teeDetails:{back:{colour:'Blue'},middle:{colour:'White'},front:{colour:'Red'}},teeScorecards:Object.fromEntries(['back','middle','front'].map((tee,i)=>[tee,{tee,distanceUnit:'metres',distanceInputUnit:'metres',par:Array(18).fill(4),index:Array.from({length:18},(_,n)=>String(n+1)),metres:Array(18).fill(400-i*10)}]))};
limitedCourse.womenTeeData=ctx.GolfCourseCategories.copyMen(limitedCourse).womenTeeData;limitedCourse.womenTeeData.needsReview=false;ctx.store.courses=[limitedCourse];
const savedRed=plain(limitedCourse.teeScorecards.front);
ctx.courseDetail(limitedCourse.id,'front');
node('#courseTeePositionCount').value='2';node('#courseTeePositionCount').onchange({target:node('#courseTeePositionCount')});
assert.equal(node('#courseTeePositionCount').value,'2');
assert.deepEqual(node('#scorecardTeeSelect').options.map(o=>o.value),['back','middle']);
assert.deepEqual(plain(JSON.parse(localStorage.getItem('awayGolfCourseDraft:'+limitedCourse.id)).course.teeScorecards.front),savedRed);
node('#saveCourseModal').onclick();ctx.courseDetail(limitedCourse.id);
assert.equal(node('#courseTeePositionCount').value,'2');
assert.deepEqual(ctx.GolfCourseCategories.positions(ctx.store.courses[0]),['back','middle']);assert.equal(ctx.GolfCourseCategories.positions(ctx.store.courses[0].womenTeeData).length,3);
node('#courseTeePositionCount').value='3';node('#courseTeePositionCount').onchange({target:node('#courseTeePositionCount')});
assert.equal(node('#courseTeePositionCount').value,'3');assert(node('#scorecardTeeSelect').options.some(o=>o.value==='front'));
assert.deepEqual(plain(JSON.parse(localStorage.getItem('awayGolfCourseDraft:'+limitedCourse.id)).course.teeScorecards.front),savedRed);
console.log('Passed: three-to-two tee selection, draft reopen, completed save/reopen, Red hidden from selection, and three-tee restoration without changing the saved Red card.');
