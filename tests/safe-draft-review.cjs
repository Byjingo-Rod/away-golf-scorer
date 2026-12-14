const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const code=fs.readFileSync('safe-cloud.js','utf8'),planner=fs.readFileSync('products/golf-event-scorer-assets/planner.mjs','utf8');
const window={};vm.runInNewContext(code,{window,localStorage:{getItem:()=>null,setItem(){}},JSON,Object,Set,Map,Error,Math});
const start=planner.indexOf(' async function adoptDraftReview('),end=planner.indexOf('\n if(event&&',start);assert(start>=0&&end>start);
(async()=>{
 const rejected={event:{name:'Incoming',days:5,notes:'old'}},accepted={event:{name:'Online',days:5,notes:'old'}},incoming={event:{name:'Incoming',days:5,notes:'new independent note'}};
 const ctx={GolfSafeCloud:window.GolfSafeCloud,structuredClone,draftState:{draft:{base:{event:{name:'Base',days:5,notes:'old'}},pending:incoming,conflictId:'review',conflictLocal:rejected}},persistDrafts(){},draftControl:async()=>({resolved:true,data:accepted})};vm.createContext(ctx);vm.runInContext(planner.slice(start,end),ctx);
 const result=await ctx.adoptDraftReview('draft',incoming);assert.equal(result.event.name,'Online');assert.equal(result.event.notes,'new independent note');assert.equal(ctx.draftState.draft.conflictId,undefined);assert.equal(ctx.draftState.draft.base.event.name,'Online');
 ctx.draftState.draft.conflictId='pending';ctx.draftControl=async()=>({resolved:false});assert.deepEqual(JSON.parse(JSON.stringify(await ctx.adoptDraftReview('draft',incoming))),incoming);
 console.log('Passed: draft review on another device replaces rejected values, preserves later edits and leaves unresolved copies intact.');
})().catch(e=>{console.error(e);process.exitCode=1;});
