import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
let fail=false,changed=false,request;
const raw={id:'existing',group_id:'group',revision:5,details:{firstName:'Jane',lastName:'Smith',email:'keep@example.invalid',notes:'retain'},name:'Jane Smith'};
const context={group:{id:'group'},players:[raw]},window={GES_ACCOUNT_CONFIG:{},GES_PLANNER_CONTEXT:context,location:{pathname:'/planner.html'}};
window.supabase={createClient:()=>({rpc:async(name,args)=>{assert.equal(name,'ges_save_player_details');request=args;if(fail)return {error:Error('revision conflict')};if(changed)window.GES_PLANNER_CONTEXT={group:{id:'different'}};return {data:{id:args.p_player_id,group_id:args.p_group_id,revision:6,details:args.p_details}};}})};
vm.runInNewContext(fs.readFileSync('products/golf-event-scorer-assets/live-cloud.js','utf8'),{window,document:{hidden:false},localStorage:{getItem:()=>null},Map,Set,URL,Error});
const person={id:'existing',firstName:'Jane',lastName:'Smith',golfLink:'0012345',ga:19.7,gaCategory:'women',rosterActive:true,gaUpdatedAt:'now'};
await window.AwayCloud.saveImportedPlayer(person);assert.equal(request.p_group_id,'group');assert.equal(request.p_expected_revision,5);assert.equal(request.p_details.email,'keep@example.invalid');assert.equal(request.p_details.notes,'retain');assert.equal(request.p_details.registration,'0012345');assert.equal(request.p_ga,19.7);assert.equal(request.p_active,true);assert.equal(context.players[0].revision,6);
fail=true;await assert.rejects(()=>window.AwayCloud.saveImportedPlayer(person),/revision conflict/);assert.equal(context.players.length,1);fail=false;await window.AwayCloud.saveImportedPlayer({...person,id:'new'});assert.equal(request.p_expected_revision,0);assert.equal(context.players.length,2);
changed=true;await assert.rejects(()=>window.AwayCloud.saveImportedPlayer(person),/active group changed/);assert.equal(request.p_group_id,'group');
console.log('Scorer spreadsheet API: approved-group scope, revision checks, existing private-detail preservation, new UUID creation, server rejection and group-switch handling passed.');
// A lost reply is accepted only when an authorised roster read confirms identical content.
window.GES_PLANNER_CONTEXT=context;changed=false;fail=true;
const acknowledged={...context.players[0],active:true,ga:19.7,group_id:'group',details:{...context.players[0].details,gaUpdatedAt:'earlier'}};
context.api={players:async group=>{assert.equal(group,'group');return [acknowledged];}};
await window.AwayCloud.saveImportedPlayer(person);assert.equal(context.players[0],acknowledged);
context.api.players=async()=>[{...acknowledged,ga:20}];await assert.rejects(()=>window.AwayCloud.saveImportedPlayer(person),/revision conflict/);
console.log('Scorer uncertain-save recovery requires an exact meaningful profile/GA acknowledgement; concurrent changes remain blocked.');
