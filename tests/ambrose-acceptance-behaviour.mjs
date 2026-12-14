import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const src=fs.readFileSync(process.argv[2] || new URL('../app.js',import.meta.url),'utf8');
function extract(name){const start=src.search(new RegExp('  (?:async )?function '+name+'\\('));assert(start>=0,name);const rest=src.slice(start+3),end=rest.search(/\n  (?:async )?function /);return src.slice(start,end<0?src.length:start+3+end);}
// Execute the real Ambrose finish/upload handlers on player and organiser devices.
for (const role of ["player","organiser"]) {
 const nodes=new Map(),golferPicker={},host={querySelector:()=>golferPicker,prepend(node){assert.equal(node,golferPicker)}};Object.defineProperty(host,'innerHTML',{get(){return this.html},set(html){this.html=html;for(const m of html.matchAll(/\bid="([^"]+)"/g))nodes.set('#'+m[1],{disabled:false});}});nodes.set('#playerExperience',host);
 const rounds={p1:{},p2:{}};for(let h=1;h<=18;h++)for(const p of ['p1','p2'])rounds[p][h]={self:{gross:4},ambrose:{drivePlayerId:'p1'}};
 let durable=false,online=false;const uploaded=[],receipt={acknowledged:true,finalisedAt:'old'};
 const c={store:{event:{days:1,course1:'c',playerHolePos:17,ambroseMinimumDrives:0,scoring:{day1:rounds}},cloud:{role,playerId:'p1',eventId:'synthetic'}},
 isPlayerDevice:()=>role==="player",$:s=>nodes.get(s)||{},$$:()=>[],esc:String,requestRoundWakeLock(){},playerGroupContext:()=>({groupIndex:0,setup:{}}),ambroseRoles:()=>({scorerId:'p1',markerId:'p2',team:['p1','p2','p3','p4']}),
 course:()=>({}),eventCourseScorecard:()=>({par:Array(18).fill(4),index:Array.from({length:18},(_,i)=>i+1)}),groupStartingHole:()=>1,scoreSequence:()=>Array.from({length:18},(_,i)=>i+1),
 ambroseHoleAgreement:()=>({complete:true,scorerDone:true,markerDone:true,mismatch:false}),ambroseEntry:(d,p,h)=>rounds[p][h],scorerStore:(d,p)=>rounds[p],
 ntpHolesFor:()=>[],ambroseTeamHandicap:()=>10,ambroseDriveCounts:()=>({p1:5,p2:5,p3:4,p4:4}),scoreEntered:v=>v!=null,eventPlayer:p=>({name:p}),courseHoleDistance:()=>300,courseDistanceUnit:()=> 'm',
 writeLocalStore:()=>durable,dayScoringMethod:()=> 'holeByHole',setCloudMessage(){},renderPlayerExperience(){},renderHome(){},enableHoleSwipe(){},ambroseTeamComplete:()=>true,confirm:()=>true,alert(){},
 AwayCloud:{roundSaveState:()=>receipt},flushCloudRound:async(d,p)=>{uploaded.push(p);if(!online)return false;receipt.finalisedAt=rounds[p]._meta.finalisedAt;return true;},
 };
 vm.createContext(c);for(const n of ['roundUploadAccepted','uploadEnteredScorecard','ambroseTeamAccepted','holeTrackerWindow','renderAmbroseScoring'])vm.runInContext(extract(n),c);
 c.renderAmbroseScoring('p3',1);
 assert.match(host.html,/Read only/);
 if(role==='organiser'){
   assert.match(host.html,/Switch to team scorer/);
   durable=true;nodes.get('#viewAmbroseTeamScorer').onclick();
   assert.equal(c.store.event.playerPreviewId,'p1');
   assert.equal(c.store.event.playerHolePos,17);
   durable=false;
 }else assert.doesNotMatch(host.html,/Switch to team scorer/);
 c.renderAmbroseScoring('p1',1);assert.equal((host.html.match(/data-ambrosehole=/g)||[]).length,9);assert.doesNotMatch(host.html,/data-ambrosehole="[0-8]"/);await nodes.get('#nextHole').onclick();assert.equal(uploaded.length,0);assert.equal(rounds.p1._meta?.finalisedAt,undefined);
 durable=true;await nodes.get('#nextHole').onclick();assert.equal(c.store.event.playerRoundMode,'ambrosePending');assert.equal(rounds.p2._meta,undefined);assert.deepEqual(uploaded,['p1']);assert.equal(c.roundUploadAccepted(1,'p1'),false);
 assert.equal(c.ambroseTeamAccepted(1,0),false);online=true;assert.equal(await c.uploadEnteredScorecard(1,'p1'),true);assert.equal(c.store.event.playerRoundMode,'completed');assert.equal(c.ambroseTeamAccepted(1,0),false);
 rounds.p2._meta={finalisedAt:'other-phone-accepted'};assert.equal(c.ambroseTeamAccepted(1,0),true);
}
console.log("Ambrose own-card acceptance behaviour passed");
