const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const source = fs.readFileSync('app.js', 'utf8');
const event = {
  locked: true,
  days: 2,
  confirmed: ['a','b','c','d','e','f','g','h','i','j','k'],
  groupSetup: {
    day1: {groups:[['a','b','c','d'],['e','f','g'],['h','i','j','k']],starts:[1,2,3],providedSlots:['1A','2A','3A']},
    day2: {groups:[['a','b','c','d'],['e','f','g'],['h','i','j','k']]},
  },
  ambroseRoleOrder: 'last',
  ambroseMinimumDrives: 3,
  ambroseRoleAssignments: {day1:{0:{scorerId:'d',markerId:'c'},2:{scorerId:'k',markerId:'j'}}},
};
const context = vm.createContext({
  structuredClone, NO_PARTNER_ID:'no-partner',
  store:{event},
  competitionIsOn:name=>name==='ambrose',
  groupStartingHole:(_event,day,index)=>100+index,
  ntpHolesInPlayingOrder:()=>[6,11],
  scoreEntered:value=>value!=null&&value!=='',
  playerDailyHandicap:id=>({a:6,b:12,c:18,d:20})[id]??0,
});
function load(start,end) {
  vm.runInContext(source.slice(source.indexOf('  function '+start),source.indexOf('  function '+end)),context);
}
load('dayFieldIds(', 'aggregatePar3Partner(');
load('groupHasScoreEntries(', 'teeHandicapsComplete(');
load('ambroseMissingPlayerOptions(', 'openMissingPlayerReplacement(');
load('providedSlotLabel(', 'drawPrintModel(');
load('ambroseIsOn(', 'ambroseRoleOptions(');
load('ambroseHandicapForValues(', 'phoneHandicapDisplay(');
load('scoreSequence(', 'scoringDayStore(');
load('ambrosePaperCardPlan(', 'openAmbrosePaperCard(');
const copy = JSON.stringify(event);
const single = context.ambroseMissingPlayerPlan(event,1,'d','');
assert.deepEqual(single.groupSetup.day1.groups[0],['a','b','c']);
assert.equal(single.groupSetup.day1.shortTeams[0].virtualPlayer,null);
assert.deepEqual({...single.groupSetup.day1.shortTeams[0].ntpExtraPlayers},{6:'a',11:'b'});
assert.deepEqual({...single.ambroseRoleAssignments.day1[0]},{scorerId:'c',markerId:'b'});
assert.equal(single.starterRegistration.day1.d.withdrew,true);
assert.equal(single.dayFields.day1.includes('d'),false);
assert(context.dayFieldIds(2,single).includes('d'));
context.store.event = single;
assert.equal(context.ambroseTeamHandicap(1,0),6);
context.store.event = event;

const transferOptions = context.ambroseMissingPlayerOptions(event,1,'g');
assert.equal(transferOptions.needsPlayer,true);
assert.deepEqual(Array.from(transferOptions.donors,row=>row.index),[0,2]);
assert.throws(()=>context.ambroseMissingPlayerPlan(event,1,'g',''),/eligible four-player team/);
const transfer = context.ambroseMissingPlayerPlan(event,1,'g','k');
assert.deepEqual(JSON.parse(JSON.stringify(transfer.groupSetup.day1.groups)),[['a','b','c','d'],['e','f','k'],['h','i','j']]);
assert.deepEqual(transfer.groupSetup.day1.starts,[1,2,3]);
assert.equal(transfer.starterTeamNotices.day1.k.hole,'2A');
assert.equal(transfer.groupSetup.day1.shortTeams[2].virtualPlayer,null);
assert.deepEqual({...transfer.ambroseRoleAssignments.day1[2]},{scorerId:'j',markerId:'i'});
const started = {k:{1:{ambrose:{drivePlayerId:'k'}}}};
assert.throws(()=>context.ambroseMissingPlayerPlan(event,1,'g','k',started),/eligible four-player team/);
assert.throws(()=>context.ambroseMissingPlayerPlan(event,1,'k','',started),/started scoring/);

const roles = context.ambroseRoles(1,0,event);
const rows = Array.from({length:18},(_,i)=>({hole:i+1,gross:4,drive:roles.team[i%4]}));
const partial = context.ambrosePaperCardPlan(event,1,0,roles,rows.slice(0,1));
assert.equal(partial.complete,false);
const scored = context.ambrosePaperCardPlan(partial.next,1,0,roles,rows.slice(1));
assert.equal(scored.complete,true);
assert.equal(scored.compliant,true);
assert.equal(scored.next.scoring.day1.c[18].self.gross,4);
assert.equal(scored.next.scoring.day1.d._meta.ambroseDriveCompliant,true);
const nonCompliant = context.ambrosePaperCardPlan(event,1,0,roles,rows.map(row=>({...row,drive:'a'})));
assert.equal(nonCompliant.complete,true);
assert.equal(nonCompliant.compliant,false);
assert.equal(JSON.stringify(event),copy);
console.log('Ambrose no-shows, transfers, three-player handicap, NTP, role changes and signed team cards passed.');
