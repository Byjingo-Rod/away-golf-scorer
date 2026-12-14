const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
let tick,status='',callbackError=null,callbackBundle,allowed=false;
const fake={auth:{getSession:async()=>({data:{session:null}})},rpc:async()=>allowed?{data:{event:{revision:1},players:[],scores:[]}}:{error:{code:'42501',message:'Event connection required'}}};
const window={GES_ACCOUNT_CONFIG:{url:'https://example.supabase.co',publishableKey:'public'},supabase:{createClient:()=>fake},GolfSafeCloud:{reportStatus:message=>status=message}};
vm.runInNewContext(fs.readFileSync('products/golf-event-scorer-assets/live-cloud.js','utf8'),{window,document:{hidden:false},localStorage:{getItem:()=>null},setInterval:fn=>(tick=fn,1),clearInterval(){}});
(async()=>{
 const sub=window.AwayCloud.subscribe('event',(bundle,error)=>{callbackBundle=bundle;callbackError=error;});
 await tick();assert.match(status,/Organiser access needed/);assert.doesNotMatch(status,/refresh delayed/);assert.equal(callbackError.code,'GES_ORGANISER_ACCESS_REQUIRED');assert.equal(callbackBundle,null);
 allowed=true;await tick();assert.match(status,/Cloud checked/);assert.equal(callbackBundle.event.revision,1);
 await sub.unsubscribe();
 const app=fs.readFileSync('app.js','utf8'),start=app.indexOf('  function retireDeletedTestConnection(error) {'),end=app.indexOf('  async function pollCloudConnection(',start);
 let onChange,retries=0,message='';const connection={eventId:'event'},scope={store:{cloud:connection},cloudChannel:null,cloudReloadTimer:1,cloudBusy:false,
  AwayCloud:{pollsEvents:true,subscribe:(id,callback)=>(onChange=callback,{}),isOrganiserAccessError:e=>e?.code==='GES_ORGANISER_ACCESS_REQUIRED'},isSpectatorDevice:()=>false,clearTimeout(){},setTimeout:()=>{retries++;},setCloudMessage:m=>message=m,syncCloudNow(){}};
 vm.createContext(scope);vm.runInContext(app.slice(start,end),scope);scope.watchCloudEvent();
 onChange(null,callbackError={code:'GES_ORGANISER_ACCESS_REQUIRED'});assert.match(message,/Organiser access needed/);assert.equal(retries,0,'access denial must not schedule a redundant immediate refresh');
 console.log('Access warnings retain sign-in guidance, reach the page callback, avoid duplicate retries and recover after access returns.');
})().catch(e=>{console.error(e);process.exitCode=1;});
