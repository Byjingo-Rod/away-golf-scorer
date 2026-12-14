const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
for(const product of ['.','dist/golf-event-scorer']){
 const html=fs.readFileSync(product+'/index.html','utf8'),source=fs.readFileSync(product+'/app.js','utf8'),version=html.match(/name="app-version" content="([^"]+)"/)[1];
 assert(html.includes(product==='.'?'Version '+version:'Version '+version));
 const start=source.indexOf('  function organiserBackupPayload()'),end=source.indexOf('\n  function ',start+10);
 const ctx={store:{event:{name:'Trip'},cloud:{eventId:'private'},cloudPlayers:['p']},captureCurrentEvent(){},document:{querySelector:()=>({content:version})}};
 vm.createContext(ctx);vm.runInContext(source.slice(start,end),ctx);const result=ctx.organiserBackupPayload();
 assert.equal(result.appVersion,version);assert.equal(result.data.cloud,undefined);assert.equal(result.data.cloudPlayers.length,0);assert.equal(result.data.event.name,'Trip');
}
console.log('Backup version follows the current entry page in both apps; portable backup excludes live access identity');
