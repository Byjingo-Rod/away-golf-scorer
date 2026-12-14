const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('products/golf-event-scorer-assets/live-cloud.js','utf8');
for(const [pathname,guest] of [['/guest',true],['/guest.html',true],['/guest/',true],['/player',false],['/planner.html',false],['/groups',false]]){
 let settings;const window={location:{pathname},GES_ACCOUNT_CONFIG:{url:'https://test.invalid',publishableKey:'test'},supabase:{createClient:(url,key,options)=>{settings=options;return {};}}};
 vm.runInNewContext(source,{window});
 assert.equal(window.GES_GUEST_ROUTE,guest,pathname);
 assert.equal(settings.auth.storageKey,guest?'golfEventScorerGuestAuth':/\/player(?:\.html)?\/?$/.test(pathname)?'golfEventScorerParticipantAuth':'golfEventScorerGroupAuth');
 assert.equal(settings.auth.detectSessionInUrl,guest);
}
console.log('Guest route isolation passed for HTML, extensionless and trailing-slash URLs; group and player routes retain their own session.');
