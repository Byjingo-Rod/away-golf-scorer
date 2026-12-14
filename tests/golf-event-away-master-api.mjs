import assert from 'node:assert/strict';
import {createGroupApi} from '../products/golf-event-scorer-assets/group-api.mjs';
const rehearsalUrl='https://rehearsal-test.supabase.co';
let requests=[],confirmations=[];
let rpcCalls=[];
const client={auth:{getSession:async()=>({data:{session:{access_token:'ges-session'}}})},rpc:async(name,args)=>{rpcCalls.push({name,args});if(name==='ges_master_course_confirmations')return {data:confirmations};if(name==='ges_set_master_course_confirmation'){confirmations=[{course_id:args.p_course_id,revision:args.p_revision,confirmed:args.p_confirm}];return {data:null};}if(name==='ges_refresh_away_course_reference')return {data:7};return {data:null};}};
globalThis.fetch=async(url,options)=>{assert.equal(url,rehearsalUrl+'/functions/v1/master-courses');assert.equal(options.headers.Authorization,'Bearer ges-session');const req=JSON.parse(options.body);requests.push(req);let data;if(req.action==='load')data={courses:[{id:'bonnie-doon-gc',data:{id:'bonnie-doon-gc',name:'Bonnie Doon GC'},revision:2,updated_at:'today'},{id:'ges-native',data:{id:'ges-native',name:'Native'},revision:4,updated_at:'today'}],locations:[{country:'Australia',region:'Sydney'}]};else if(req.action==='save')data={id:req.args.id,data:req.args.data,revision:3,updated_at:'later'};else if(req.action==='reviews')data=[{id:'proposal',course_id:'bonnie-doon-gc',current:{name:'Old'},incoming:{name:'New'}}];else data={ok:true};return {ok:true,json:async()=>({data})};};
const api=createGroupApi(client,rehearsalUrl),courses=await api.courses();assert.deepEqual(courses.map(c=>c.id),['away-bonnie-doon-gc','native']);assert.equal(courses[0].details.name,'Bonnie Doon GC');
const saved=await api.saveConfirmedCourse(courses[0],'Bonnie Doon GC',{address:'Banks Avenue'},true);assert.equal(requests.at(-1).args.id,'bonnie-doon-gc');assert.equal(saved.id,'away-bonnie-doon-gc');assert.equal(saved.planning_confirmed,true);assert.equal(confirmations[0].revision,3);
const reviews=await api.courseReviews();assert.equal(reviews[0].course_id,'away-bonnie-doon-gc');await api.resolveCourse('proposal',true,2);assert.deepEqual(requests.at(-1),{action:'resolve',args:{proposal_id:'proposal',accept:true}});
await api.reviewRequestedCourse({id:'group',setup_revision:3},{key:'course-1'},courses[0],false);
assert.deepEqual(rpcCalls.slice(-2),[
 {name:'ges_refresh_away_course_reference',args:{p_course_id:'away-bonnie-doon-gc',p_name:'Bonnie Doon GC',p_details:courses[0].details,p_master_revision:2}},
 {name:'ges_review_requested_course',args:{p_group_id:'group',p_key:'course-1',p_course_id:'away-bonnie-doon-gc',p_confirm:false,p_expected_revision:3,p_course_revision:7}}
]);
console.log('Passed: Golf Event Scorer reads and writes the Away-owned course master while preserving its existing course IDs and confirmation state.');
