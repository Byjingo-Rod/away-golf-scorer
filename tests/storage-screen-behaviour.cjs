const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
for(const file of ['app.js','dist/golf-event-scorer/app.js']){
  const source=fs.readFileSync(file,'utf8');
  const block=source.slice(source.indexOf('  const TEST_STORAGE_RETENTION_MS'),source.indexOf('  function openOrganiserInstructions()'));
  for(const event of [null,{id:'current',name:'Real event'}])for(const phone of [false,true]){
    const values={'saved-workspace':JSON.stringify({event}),golfSafeSaves: 'protected'};
    const before=JSON.stringify(values),nodes=new Map();
    const node=id=>{if(!nodes.has(id))nodes.set(id,{innerHTML:'',classList:{add(v){this[v]=true;},remove(v){delete this[v];}}});return nodes.get(id);};
    const rows=[{record:'old:score:1:p1',eventId:'old',kind:'score',day:1,playerId:'p1',name:'Real previous event',bytes:50,pending:true,status:'Waiting to upload',removable:false}];
    const context={window:{addEventListener(){}},store:{event,cloud:{},players:[]},isPlayerDevice:()=>phone,isSpectatorDevice:()=>false,
      GolfSafeCloud:{storageRecords:()=>rows},localStorage:{length:Object.keys(values).length,key:i=>Object.keys(values)[i],getItem:k=>values[k]??null},
      $:node,$$:()=>[],esc:String,player:()=>null};
    vm.runInNewContext(block+'\nopenAppStorage();',context);
    assert(node('#modalShade').classList.open,'storage dialog opens');
    assert.match(node('#modalContent').innerHTML,/Waiting to upload/);
    assert.match(node('#modalContent').innerHTML,/Waiting to upload: 1 · Needs organiser review: 0/);
    assert.doesNotMatch(node('#modalContent').innerHTML,/Saved online copies and pending uploads/);
    assert.doesNotMatch(node('#modalContent').innerHTML,/Remove Retired Test Data/,'genuine events are not TEST events');
    assert.equal(JSON.stringify(values),before,'opening storage preserves saved data');
    node('#storageClose').onclick();assert(!node('#modalShade').classList.open);
    node('#storageRefresh').onclick();assert(node('#modalShade').classList.open);
  }
}
console.log('Storage screen opens, refreshes and closes with pending work and no active event, on organiser and player views, in shared and built code.');
