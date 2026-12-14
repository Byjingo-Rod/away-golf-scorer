const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
const {Library}=require('../course-library.js');
const copy=v=>JSON.parse(JSON.stringify(v));
const master={id:'c1',revision:1,data:{id:'c1',name:'Master',country:'Australia'}};
(async()=>{
 const store={courses:[{id:'c1',name:'Old',country:'Australia'}],courseCountries:['Australia'],courseLibrary:{bases:{c1:{revision:7,data:{id:'c1',name:'Old',country:'Australia'}}},pending:{},conflicts:{},countriesPending:[]}};
 let proposed;
 const api={loadCourseLibrary:async()=>({courses:[copy(master)],countries:['Australia'],authority:'ges-master-v1'}),saveMasterCourse:async(id,data,revision)=>{proposed=copy(data);assert.equal(revision,1);return {...copy(master),pending_approval:true,proposal_id:'proposal'};}};
 const library=new Library({store:()=>store,api,persist:()=>true,online:()=>true});await library.sync();assert.equal(store.courses[0].name,'Master');assert.equal(store.courseLibrary.previousAuthorityBases.c1.revision,7);
 store.courses[0].name='Proposed';library.queue(store.courses[0]);await library.sync();assert.equal(proposed.name,'Proposed');assert.equal(master.data.name,'Master');assert.equal(store.courses[0].name,'Master');assert.equal(store.courseLibrary.proposals.c1.data.name,'Proposed');assert.match(library.status('c1'),/owner approval/);
 api.loadCourseLibrary=async()=>({courses:[copy(master)],countries:['Australia'],authority:'ges-master-v1',proposals:[{id:'proposal',course_id:'c1',status:'kept'}]});await library.sync();assert.equal(store.courseLibrary.proposals.c1,undefined);assert.equal(store.courseLibrary.reviewedProposals[0].data.name,'Proposed');
 const altered={courses:[{id:'c1',name:'Unsent edit',country:'Australia'}],courseCountries:['Australia'],courseLibrary:{bases:{c1:{revision:1,data:{id:'c1',name:'Old',country:'Australia'}}},pending:{},conflicts:{},countriesPending:[]}};
 const other=new Library({store:()=>altered,api,persist:()=>true,online:()=>true});await other.sync();assert.equal(altered.courses[0].name,'Unsent edit');assert.equal(other.state().conflicts.c1.data.name,'Master');
 // Publishing a locked event must use its saved cards, despite later master edits.
 const app=fs.readFileSync('app.js','utf8'),start=app.indexOf('  function cloudPayload('),end=app.indexOf('  function cloudPlayerRows()',start);
 const ctx={store:{event:{locked:true,days:1,course1:'c1',courseSnapshot:[{id:'c1',name:'Event card'}]},courses:[{id:'c1',name:'Changed master'}]},normaliseTwoDaySingleStableford(){},synchroniseSingleTeeGroupStarts(){},cloudPlayerIds:()=>[],eventDays:()=>[1]};vm.createContext(ctx);vm.runInContext(app.slice(start,end),ctx);assert.equal(ctx.cloudPayload().courses[0].name,'Event card');ctx.store.event.locked=false;assert.equal(ctx.cloudPayload().courses[0].name,'Changed master');
 console.log('Passed: authority migration preserves unsent edits, proposals leave master unchanged and locked event publishing retains course snapshots.');
})().catch(e=>{console.error(e);process.exitCode=1});
