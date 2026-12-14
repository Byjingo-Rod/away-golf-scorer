const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('app.js','utf8'),start=source.indexOf('  function retireDeletedTestConnection(error) {'),end=source.indexOf('  function watchCloudEvent()',start);
let purged=0,closed=0,reloaded=0;const scope={store:{event:{id:'workspace',name:'TEST – Check'},cloud:{eventId:'live'}},window:{GES_STORAGE:{isPurgeTestName:name=>/^TEST\b/i.test(name),purgeDeletedTestEvent:target=>{assert.equal(target.liveId,'live');purged++;return {protected:false}}}},closeCloudConnection:()=>closed++,location:{reload:()=>reloaded++}};
vm.createContext(scope);vm.runInContext(source.slice(start,end),scope);
for(const code of ['42501','GES_ORGANISER_ACCESS_REQUIRED','PT409','NETWORK'])assert.equal(scope.retireDeletedTestConnection({code}),false);
assert.equal(purged,0);assert.equal(scope.retireDeletedTestConnection({code:'PT410'}),true);assert.equal(purged,1);assert.equal(closed,1);assert.equal(reloaded,1);
scope.store.event.name='Club championship';assert.equal(scope.retireDeletedTestConnection({code:'PT410'}),false);assert.equal(purged,1);
console.log('Only a definitive missing TEST publication purges/reloads; network, access, conflicts and genuine event loss stay protected.');
