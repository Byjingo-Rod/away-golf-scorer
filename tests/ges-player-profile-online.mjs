import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
const code=fs.readFileSync('products/golf-event-scorer-player-details.js','utf8');
async function run(fail=false){
 const old={id:'p1',name:'Jane Smith',firstName:'Jane',lastName:'Smith',golfLink:'000123',gaCategory:'women',ga:null,rosterActive:true,notes:'Retain',awayGolfEventsPlayed:[{key:'e1'}]};
 const online={id:'p1',name:old.name,ga:null,active:true,revision:7,details:{registration:'000123',firstName:'Jane',lastName:'Smith'}};
 const nodes={};const node=q=>nodes[q]||=( {value:'',checked:false,hidden:false,required:false,style:{},dataset:{},focus(){},classList:{remove(){}}} );
 const ctx={group:{id:'g1'},players:[online],api:{savePlayerDetails:async args=>{ctx.args=args;if(fail)throw Error('Changed by another organiser');return {...online,revision:8,ga:args.p_ga,details:args.p_details};}}};
 const storage=new Map([['lease','tab']]);const store={players:[old]};
 const scope={window:{GES_PLANNER_CONTEXT:ctx},store,player:()=>store.players[0],$:node,showSide:html=>{scope.html=html;},esc:x=>String(x??''),uid:()=> 'id',AWAY_GOLF_WRITER_LEASE_KEY:'lease',appTabId:'tab',localStorage:{getItem:k=>storage.get(k)},save:()=>storage.set('golfEventScorer13',JSON.stringify(store)),renderPlayersAdmin(){},structuredClone,console};
 vm.createContext(scope);vm.runInContext(code,scope);scope.gesPlayerDetails('p1');
 for(const [key,value] of Object.entries({gesFirstName:'Jane',gesLastName:'Smith',gesGaCategory:'women',gesRegistration:'000123',gesGa:'4.0',gesRosterActive:'active',gesNotes:'Retain'}))node('#'+key).value=value;
 node('#gesGaPlus').checked=true;
 const form=node('#gesPlayerDetailForm');await form.onsubmit({currentTarget:form,preventDefault(){},submitter:{id:'save'}});
 assert.equal(ctx.args.p_ga,-4);assert.equal(ctx.args.p_expected_revision,7);assert.equal(ctx.args.p_group_id,'g1');assert.equal(ctx.args.p_details.registration,'000123');
 if(fail){assert.equal(store.players[0].ga,null);assert.equal(ctx.players[0].revision,7);assert.match(node('#gesPlayerFormStatus').textContent,/Changed/);}
 else {assert.equal(store.players[0].ga,-4);assert.ok(store.players[0].gaUpdatedAt);assert.equal(ctx.players[0].revision,8);assert.equal(store.players[0].awayGolfEventsPlayed[0].key,'e1');assert.match(scope.html,/online for this group/);}
 assert.equal(form.dataset.saving,undefined);
}
await run();await run(true);
console.log('Online profile saves plus GA with group/revision protection, preserves history and retains form on conflict.');
