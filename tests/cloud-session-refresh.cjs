const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
let session={user:{id:'anonymous',is_anonymous:true}},reads=0,creates=0;
const client={auth:{getSession:async()=>{reads++;return {data:{session},error:null};},signInAnonymously:async()=>{creates++;session={user:{id:'new-anonymous'}};return {data:{session},error:null};}}};
const window={supabase:{createClient:()=>client}};
vm.runInNewContext(fs.readFileSync('cloud.js','utf8'),{window,setTimeout:(fn,ms)=>{const timer=setTimeout(fn,ms);timer.unref();return timer;}});
(async()=>{
 const [a,b]=await Promise.all([window.AwayCloud.ensureSignedIn(),window.AwayCloud.ensureSignedIn()]);assert.equal(reads,1);assert.equal(a.user.id,b.user.id);
 session={user:{id:'owner',is_anonymous:false}};assert.equal((await window.AwayCloud.ensureSignedIn()).user.id,'owner');assert.equal(reads,2);
 session=null;await Promise.all([window.AwayCloud.ensureSignedIn(),window.AwayCloud.ensureSignedIn()]);assert.equal(creates,1);
 console.log('Passed: concurrent sign-in checks coalesce and later owner/sign-out sessions replace the old identity.');
})().catch(e=>{console.error(e);process.exitCode=1;});
