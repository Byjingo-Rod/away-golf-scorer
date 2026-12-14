const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const categories=require('../course-categories.js');
const card={par:Array(18).fill(4),index:Array.from({length:18},(_,i)=>String(i+1)),metres:Array(18).fill(350),yards:Array(18).fill(383),distanceUnit:'metres',distanceInputUnit:'yards'};
const course={id:'c',name:'Synthetic',teeDetails:{middle:{colour:'White',slope:113,scratch:72,par:72}},teeScorecards:{middle:card},versions:[{...card,id:'v',tee:'middle'}],activeScorecardTee:'middle'};
const copied=categories.copyMen(course);assert.equal(course.womenTeeData,undefined);assert.equal(copied.womenTeeData.needsReview,true);assert.deepEqual(copied.womenTeeData.teeScorecards,course.teeScorecards);
copied.womenTeeData.teeScorecards.middle.index.reverse();copied.womenTeeData.teeScorecards.middle.metres[0]=300;copied.womenTeeData.teeDetails.middle.slope=130;assert.equal(course.teeScorecards.middle.index[0],'1');assert.equal(course.teeScorecards.middle.metres[0],350);assert.equal(course.teeDetails.middle.slope,113);assert.equal(copied.womenTeeData.versions,undefined);
assert.deepEqual(categories.data(course,'women').teeScorecards,{},'missing women must not fall back to men');assert.equal(categories.category({gaCategories:{p:'women'}},'p',1),'men','legacy event keeps its original card');assert.equal(categories.category({courseCategoryVersion:1,gaCategories:{p:'women'}},'p',1),'women');
const source=fs.readFileSync('app.js','utf8');const extract=name=>{const a=source.indexOf('  function '+name+'('),b=source.indexOf('\n  function ',a+10);assert(a>=0,name);return source.slice(a,b);};
const ctx={GolfCourseCategories:categories,EVENT_TEES:['back','middle','front'],NO_PARTNER_ID:'none',Math,Array,Number,Set,structuredClone,course:()=>copied,selectedEventTee:()=> 'middle',eventPlayer:()=>null,version:c=>c?.versions?.[0],store:{event:{courseCategoryVersion:1,course1:'c',confirmed:['m','w'],gaCategories:{m:'men',w:'women'}}}};vm.createContext(ctx);
for(const name of ['courseDistanceUnit','cloneCourseCard','ensureTeeScorecards','courseScorecard','eventCourseCategory','eventCourseScorecard','validateCourseScorecard','eventCardChecks'])vm.runInContext(extract(name),ctx);
assert.equal(ctx.eventCourseScorecard(1,ctx.store.event,'m').index[0],'1');assert.equal(ctx.eventCourseScorecard(1,ctx.store.event,'w').index[0],'18');assert.equal(ctx.eventCardChecks(1).find(c=>c.category==='women').ok,false,'copy requires checking');copied.womenTeeData.needsReview=false;assert(ctx.eventCardChecks(1).every(c=>c.ok));delete copied.womenTeeData;assert.equal(ctx.eventCardChecks(1).find(c=>c.category==='women').ok,false,'missing women blocks publication');
(async()=>{const {acceptedDetails}=await import('../products/golf-event-scorer-assets/course-model.mjs');const saved=acceptedDetails(course,'Synthetic',{}, {middle:{included:true,info:course.teeDetails.middle,card:{...card,distanceInputUnit:'metres'}}},'2026-10-16','women');assert.deepEqual(saved.teeScorecards,course.teeScorecards);assert(saved.womenTeeData.teeScorecards.middle);assert.equal(saved.womenTeeData.versions,undefined);assert.equal(saved.womenTeeData.needsReview,false);console.log('Passed: independent Men/Women cards, copy and review protection, ratings/lengths/single-source isolation, category selection, legacy events and completed course saves.');})().catch(e=>{console.error(e);process.exitCode=1;});
// Every supported source/destination mapping copies one tee only.
for(const source of ['back','middle','front'])for(const destination of ['back','middle','front']){
 const original=categories.copyMen(course);for(const tee of ['back','middle','front']){original.teeScorecards[tee]={...structuredClone(card),tee,metres:Array(18).fill({back:450,middle:350,front:250}[tee])};original.teeDetails[tee]={...course.teeDetails.middle,name:tee};original.womenTeeData.teeScorecards[tee]={...structuredClone(card),tee,metres:Array(18).fill(200)};original.womenTeeData.teeDetails[tee]={name:tee,colour:'Red'};}
 const before=structuredClone(original),result=categories.copyMenTee(original,source,destination);
 assert.deepEqual(original,before,'copy does not mutate source');assert.equal(result.womenTeeData.teeScorecards[destination].tee,destination);assert.deepEqual(result.womenTeeData.teeScorecards[destination].metres,original.teeScorecards[source].metres);assert.equal(result.womenTeeData.teeDetails[destination].name,categories.labels[destination]);assert.equal(result.womenTeeData.needsReview,true);
 for(const other of ['back','middle','front'].filter(t=>t!==destination)){assert.deepEqual(result.womenTeeData.teeScorecards[other],original.womenTeeData.teeScorecards[other]);assert.deepEqual(result.womenTeeData.teeDetails[other],original.womenTeeData.teeDetails[other]);}
 result.womenTeeData.teeScorecards[destination].metres[0]=999;assert.deepEqual(original,before);
}
assert.throws(()=>categories.copyMenTee(course,'back','front'),/no saved scorecard/);assert.throws(()=>categories.copyMenTee(course,'middle','invalid'),/Choose/);

const counted=categories.copyMen(course);counted.womenTeeData.teePositionCount=2;counted.teePositionCount=5;
for(const tee of categories.positionKeys){counted.teeScorecards[tee]=structuredClone(card);counted.womenTeeData.teeScorecards[tee]=structuredClone(card);}
assert.equal(categories.storedCount(counted,'men'),5);assert.equal(categories.storedCount(counted,'women'),2);assert.equal(Object.keys(counted.womenTeeData.teeScorecards).length,5);
for(let n=1;n<=5;n++){counted.womenTeeData.teePositionCount=n;assert.equal(categories.positions(counted.womenTeeData).length,n);assert.equal(categories.positionCount(counted),5);}
const fifthCopy=categories.copyMenTee(counted,'middle','tee5');assert.equal(fifthCopy.womenTeeData.teeScorecards.tee5.metres[0],350);

const lynwood={teePositionCount:5,teeDetails:{back:{colour:'Black'},middle:{colour:'Blue'},front:{colour:'Brown'},tee4:{colour:'White'},tee5:{colour:'Yellow'}},teeScorecards:{back:structuredClone(card),middle:structuredClone(card),front:{par:Array(18).fill(''),index:Array(18).fill(''),metres:Array(18).fill('')},tee4:structuredClone(card),tee5:structuredClone(card)},activeScorecardTee:'tee5'};
// Canonical tee IDs belong to the shared master; readers must not renumber them.
assert.deepEqual(categories.positions(lynwood),['back','middle','front','tee4','tee5']);
assert.equal(lynwood.teeDetails.front.colour,'Brown');
assert.equal(categories.positionLabel(lynwood,'tee5'),'Front');
