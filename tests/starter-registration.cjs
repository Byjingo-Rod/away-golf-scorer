const assert=require('node:assert/strict');
const vm=require('node:vm');
const fs=require('node:fs');
const src=fs.readFileSync('app.js','utf8');
const block=(start,end)=>src.slice(src.indexOf('  function '+start),src.indexOf('  function '+end));
class RehearsalDate extends Date { static now(){return Date.parse("2026-12-09T21:30:00Z");} }
const ctx={Date:RehearsalDate,structuredClone,Intl,firstEventTeeTime:()=>'09:00',eventDate:(d,e)=>e.date,
  eventCourseCategory:()=> 'men',selectedEventTee:()=> 'middle',enabledEventTeesForCategory:()=>['middle','back'],
  teeRatingForDailyHandicap:(d,tee)=>({slope:tee==='middle'?103:130,scratch:70,par:72,valid:true})};
vm.createContext(ctx);
vm.runInContext(src.slice(src.indexOf('  function formatPlayingHandicap('),src.indexOf('  const EVENT_TEES ='))+block('roundDailyHandicap','applyCalculatedEventHandicaps')+block('scoringOpeningTime','scheduleScoringOpening')+block('deferredStrokeHandicaps','enabledEventTeesForCategory')+block('setupForTeam','ensureShortTeamSelections')+block('starterOpeningMode','openStarterRegistration'),ctx);
const event={date:'2026-12-10',timeZone:'Australia/Sydney',locked:true,course1:'Oatlands',confirmed:['a','b','c'],
  teeSelectionFinalised:{day1:true},teeHandicaps:{day1:{middle:{a:8,b:9,c:10}},day2:{middle:{a:14}}},dailyHandicaps:{day1:{a:8,b:9,c:10},day2:{a:14}}};
assert.equal(ctx.scoringIsOpen(1,event,new Date('2026-12-09T21:44:59Z')),false);
assert.equal(ctx.scoringIsOpen(1,event,new Date('2026-12-09T21:45:00Z')),true);
const starterProfiles={a:{ga:10,gaUpdatedAt:'verified'},b:{ga:21},c:{noOfficialHandicap:true}};
const fieldEvent={...event,gaHandicaps:{a:-2.2,b:0,c:14.5},proposedHandicaps:{c:{ga:14.5,handicap:10}}};
Object.assign(ctx,{
  sharedActualId:id=>id,eventPlayer:id=>starterProfiles[id],
  eventGaHandicap:(id,round)=>round.gaHandicaps?.[id]??starterProfiles[id]?.ga??'',
  playerDailyHandicap:id=>fieldEvent.teeHandicaps.day1.middle[id]??null,
});
const fields=(id,saved)=>ctx.starterRegistrationFields(1,id,fieldEvent,saved);
assert.equal(fields('a').ga,'+2.2');
assert.equal(fields('a').playing,'8');
assert.equal(fields('b').ga,'0.0');
assert.equal(fields('c').ga,'','An internal estimate is not an official GA');
assert.equal(fields('c').playing,'10','A deemed playing handicap is retained');
assert.equal(fields('c',{kind:'ga',value:18}).ga,'18.0');
assert.equal(fields('a',{kind:'stated',value:8}).ga,'+2.2');
const checkIn=(id,draft,initial=fields(id))=>ctx.starterRegistrationChange(id,draft,initial);
const confirmed=checkIn('a',{...fields('a'),present:true});
assert.equal(confirmed.input,'','Toggling attendance must not submit the prefilled GA');
const attendance=ctx.starterRegistrationPlan(fieldEvent,1,[confirmed],'automatic',false);
assert.equal(attendance.dailyHandicaps.day1.a,8);
assert.equal(attendance.starterRegistration.day1.a.kind,undefined);
assert.equal(checkIn('a',{...fields('a'),kind:'stated',stated:'20',present:true}).input,'20');
assert.equal(checkIn('a',{...fields('a'),kind:'ga',ga:'+3',present:true}).input,'+3');
assert.notEqual(ctx.starterRegistrationBasis(1,fieldEvent),
  ctx.starterRegistrationBasis(1,{...fieldEvent,gaHandicaps:{...fieldEvent.gaHandicaps,a:2}}));
console.log('Starter fields show official GA, preserve deemed and manual handicaps, and save attendance without recalculation.');
const changes=[{id:'a',present:true,kind:'ga',input:'20.0'},{id:'b',present:true,kind:'stated',input:'20'},{id:'c',present:true,kind:'stated',input:''}];
const next=ctx.starterRegistrationPlan(event,1,changes,'organiser',false);
assert.equal(next.dailyHandicaps.day1.a,15);
assert.equal(next.dailyHandicaps.day1.b,20);
assert.equal(next.teeHandicaps.day1.back.b,20);
assert.equal(next.dailyHandicaps.day1.c,10);
assert.deepEqual(next.dailyHandicaps.day2,event.dailyHandicaps.day2);
assert.equal(next.starterRegistration.day1.a.present,true);
assert.equal(next.starterRegistration.day1.a.value,20);
assert.equal(ctx.scoringIsOpen(1,next,new Date('2026-12-09T23:00:00Z')),false);
const opened=ctx.starterRegistrationPlan(next,1,[],'organiser',true);
assert.equal(ctx.scoringIsOpen(1,opened,new Date('2026-12-09T21:00:00Z')),true);
assert.equal(ctx.scoringIsOpen(1,{...opened,cancelledRounds:{day1:true}},new Date()),false);
assert.equal(ctx.starterHandicap(1,'a','stated','+2',event).playing,-2);
assert.throws(()=>ctx.starterHandicap(1,'b','stated','20.5',event),/whole/);
assert.throws(()=>ctx.starterRegistrationPlan(next,1,[{id:'absent'}],'organiser',false),/field changed/);
assert.throws(()=>ctx.starterRegistrationPlan({...next,teeSelectionFinalised:{}},1,[],'organiser',true),/Finalise/);
const reordered={...event,dailyHandicaps:{day1:{c:10,a:8,b:9},day2:{a:14}}};
assert.equal(ctx.starterRegistrationBasis(1,event),ctx.starterRegistrationBasis(1,reordered));
console.log('Starter check-in calculations, stated values, retained handicaps, automatic/manual opening, and day isolation passed.');
(async()=>{
  const connection={eventId:'published',role:'organiser'};
  let updated=0;
  const local=structuredClone(event),remote=structuredClone(event);
  let accepted={event:{status:'locked',revision:4,event_data:{event:remote}},scores:[]};
  Object.assign(ctx,{
    store:{cloud:connection,event:local},starterRegistrationLocked:()=>false,
    GolfSafeCloud:{saveHealth:()=>({}),},cloudTimeout:p=>p,
    AwayCloud:{
      loadAcceptedEvent:async()=>accepted,
      updateEventAtRevision:async(id,payload,status,revision)=>{
        assert.equal(revision,4);
        assert.equal(status,'locked');
        updated++;
        accepted={...accepted,event:{status,revision:5,event_data:payload}};
        return {revision:5};
      },
      safeReconcileAcknowledged:()=>{},
    },
    applyRemoteCloud:bundle=>{ctx.store.event=bundle.event.event_data.event;},setCloudMessage:()=>{},
  });
  await ctx.saveStarterRegistration(1,ctx.starterRegistrationBasis(1,local),changes,'organiser',true);
  assert.equal(updated,1,'check-in, handicaps and opening use one revision-checked write');
  assert.equal(ctx.store.event.starterRegistration.day1.b.value,20);
  assert.equal(ctx.store.event.scoringOpenedEarly.day1,true);
  await assert.rejects(()=>ctx.saveStarterRegistration(1,ctx.starterRegistrationBasis(1,local),changes,'organiser',true),/round changed/);
  assert.equal(updated,1);
  console.log('Published registration batch, revision check and stale-edit blocking passed.');
})().catch(error=>{console.error(error);process.exitCode=1;});
{
  const ids=Array.from({length:16},(_,i)=>String(i+1));
  const groups=Array.from({length:4},(_,i)=>ids.slice(i*4,i*4+4));
  const base={...event,confirmed:ids,dayFields:{day1:ids,day2:ids},groupSetup:{day1:{groups,starts:[1,2,3,4]}},
    starterRegistration:{day1:Object.fromEntries(ids.map(id=>[id,{present:!['1','5','9'].includes(id)}]))}};
  Object.assign(ctx,{
    NO_PARTNER_ID:'virtual',groupStartingHole:()=>1,ambroseIsOn:()=>false,chooseRandom:a=>a[0],
    shuffleCopy:x=>[...x],competitionIsOn:()=>true,ntpHolesInPlayingOrder:()=>[3,6],
  });
  const teams=JSON.parse(JSON.stringify(ctx.starterTeamPositions(base,1)));
  assert.equal(teams.length,4);
  ctx.starterSwapSeats(teams,{team:3,seat:0},{team:0,seat:0});
  const revised=ctx.starterRegistrationPlan(base,1,[],'automatic',false,teams);
  assert.equal(revised.dayFields.day1.length,13);
  assert.deepEqual(revised.dayFields.day2,base.dayFields.day2);
  assert.equal(revised.groupSetup.day1.groups[0][0],'13');
  assert.equal(revised.groupSetup.day1.groups[3][0],'virtual');
  assert.equal(revised.starterTeamNotices.day1['13'].hole,1);
  assert.equal(revised.starterTeamNotices.day1['13'].team,'Group 1');
  assert.equal(revised.starterTeamNotices.day1['1'],undefined);
  const assignments=Object.values(revised.groupSetup.day1.shortTeams);
  assert.equal(new Set(assignments.map(a=>a.virtualPlayer)).size,3);
  assert.ok(assignments.every(a=>revised.dayFields.day1.includes(a.virtualPlayer)));
  assert.ok(assignments.every(a=>Object.keys(a.ntpExtraPlayers).length===2));
  assert.throws(()=>ctx.starterRegistrationPlan(base,1,[{id:'2',present:false,input:''}],'automatic',false,ctx.starterTeamPositions(base,1)),/fewer than three/);
  assert.throws(()=>ctx.starterRegistrationPlan(revised,1,[{id:'1',present:true,input:''}],'automatic',false),/team action/);
  const arrived=ctx.starterRegistrationPlan(revised,1,[{id:'1',present:true,input:''}],'automatic',false,ctx.starterTeamPositions(revised,1));
  assert.ok(arrived.dayFields.day1.includes('1'));
  ctx.ambroseIsOn=()=>true;
  const ambrose=ctx.starterRegistrationPlan(base,1,[],'automatic',false,teams);
  assert.equal(ambrose.groupSetup.day1.groups[1].length,3);
  assert.equal(ambrose.groupSetup.day1.shortTeams[1].virtualPlayer,null);
  console.log('Three simultaneous no-shows, swaps into vacancies, phone notices, late arrivals, virtual eligibility and Ambrose treatment passed.');
}

{
  const ids=['a','b','c','d','e','f','g','h'];
  Object.assign(ctx,{
    ambroseIsOn:()=>true, competitionIsOn:()=>false, groupStartingHole:()=>1,
    eventCourseCategory:()=> 'men', selectedEventTee:()=> 'middle',
  });
  const plan={...event,strokeIntakeMode:'mixed',confirmed:ids,dayFields:{day1:ids},
    scoringOpeningMode:{day1:'organiser'},groupSetup:{day1:{groups:[ids.slice(0,4),ids.slice(4)],starts:[1,2],
      providedSlots:['1A','2A'],providedTeams:[{name:'Hackers'},{name:'Birdies'}]}}};
  const teams=ctx.starterTeamPositions(plan,1);
  ctx.starterSwapSeats(teams,{team:1,seat:0},{team:0,seat:2});
  const roster=ids.map(id=>({id,present:!['c','d'].includes(id),withdrew:['c','d'].includes(id),kind:'stated',input:id==='e'?'20':'15'}));
  assert.throws(()=>ctx.starterRegistrationPlan(plan,1,[], 'organiser',true),/Complete check-in/);
  const ready=ctx.starterRegistrationPlan(plan,1,roster,'organiser',false,teams);
  assert.equal(ready.starterReady.day1,true);
  assert.deepEqual(JSON.parse(JSON.stringify(ready.groupSetup.day1.groups)),[['a','b','e'],['f','g','h']]);
  assert.equal(ready.teeHandicaps.day1.middle.e,20);
  assert.equal(ready.starterTeamNotices.day1.e.team,'Hackers');
  assert.equal(ctx.scoringIsOpen(1,ready,new Date('2026-12-09T21:44:59Z')),false);
  // A late official GA supersedes the deemed playing handicap for this round.
  ready.proposedHandicaps={e:{ga:24,handicap:20,tee:'middle'}};
  ready.gaHandicaps={e:24};
  ready.strokeSuppliedHandicaps={e:20};
  ctx.playerDailyHandicap=id=>ready.dailyHandicaps.day1[id];
  const before=ctx.starterRegistrationFields(1,'e',ready,ready.starterRegistration.day1.e);
  assert.equal(before.ga,'');
  assert.equal(before.playing,'20');
  const officialEdit=ctx.starterRegistrationChange('e',{...before,ga:'18.2',kind:'ga',present:true,withdrew:false},before);
  assert.equal(ctx.starterRegistrationHandicap(1,'e',officialEdit,ready,before).playing,14);
  const officialPlan=ctx.starterRegistrationPlan(ready,1,[officialEdit],'organiser',false);
  assert.equal(officialPlan.dailyHandicaps.day1.e,14);
  assert.equal(officialPlan.teeHandicaps.day1.middle.e,14);
  assert.equal(officialPlan.teeHandicaps.day1.back.e,18);
  assert.equal(officialPlan.teeHandicapSources.day1.middle.e,'club-confirmed');
  assert.equal(officialPlan.starterRegistration.day1.e.kind,'ga');
  assert.equal(officialPlan.starterRegistration.day1.e.value,18.2);
  assert.equal(officialPlan.starterReady.day1,true);
  assert.deepEqual(officialPlan.dailyHandicaps.day2,ready.dailyHandicaps.day2);
  ctx.playerDailyHandicap=id=>officialPlan.dailyHandicaps.day1[id];
  const reopened=ctx.starterRegistrationFields(1,'e',officialPlan,officialPlan.starterRegistration.day1.e);
  assert.equal(reopened.ga,'18.2');
  assert.equal(reopened.stated,'');
  assert.equal(reopened.playing,'14');
  assert.equal(ctx.starterRegistrationChange('e',{...reopened,present:true},reopened).input,'');
  assert.throws(()=>ctx.starterRegistrationHandicap(1,'e',{...officialEdit,input:'18.24'},ready,before),/up to one decimal place/);
  assert.match(src,/\$\{gaInput\}<small data-starter-calculated>/);
  console.log('A late official GA replaces the deemed playing handicap and survives reopening corporate check-in.');
  const generic=structuredClone(ready);
  generic.genericHandicap18=true;
  delete generic.proposedHandicaps;
  delete generic.gaHandicaps;
  delete generic.strokeSuppliedHandicaps;
  delete generic.starterRegistration.day1.e.kind;
  delete generic.starterRegistration.day1.e.value;
  generic.teeHandicaps.day1.middle.e=18;
  generic.dailyHandicaps.day1.e=18;
  generic.teeHandicapSources.day1.middle.e='generic';
  ctx.playerDailyHandicap=id=>generic.dailyHandicaps.day1[id];
  const provisional=ctx.starterRegistrationFields(1,'e',generic,generic.starterRegistration.day1.e);
  assert.equal(provisional.playing,'18');
  assert.equal(provisional.stated,'');
  assert.equal(provisional.generic,true);
  assert.equal(ctx.starterRegistrationPlan(generic,1,[],'organiser',true).starterReady.day1,true);
  const advised18=ctx.starterRegistrationChange('e',{...provisional,present:true,kind:'stated',stated:'18'},provisional);
  const declared=ctx.starterRegistrationPlan(generic,1,[advised18],'organiser',false);
  assert.equal(declared.teeHandicaps.day1.middle.e,18);
  assert.equal(declared.teeHandicapSources.day1.middle.e,'club-confirmed');
  const onlyHandicap=ctx.starterRegistrationPlan(ready,1,[{id:'a',kind:'stated',input:'23'}],'organiser',false);
  assert.equal(onlyHandicap.dailyHandicaps.day1.a,23);
  assert.equal(onlyHandicap.starterRegistration.day1.a.present,ready.starterRegistration.day1.a.present);
  assert.equal(onlyHandicap.starterRegistration.day1.a.withdrew,ready.starterRegistration.day1.a.withdrew);
  assert.deepEqual(onlyHandicap.groupSetup,structuredClone(ready.groupSetup));
  assert.deepEqual(onlyHandicap.scoringOpenedEarly,ready.scoringOpenedEarly);
  const opened=ctx.starterRegistrationPlan(ready,1,[],'organiser',true);
  assert.equal(ctx.scoringIsOpen(1,opened,new Date('2026-12-09T21:44:59Z')),true);
  const automatic=ctx.starterRegistrationPlan(ready,1,[],'automatic',false);
  assert.equal(ctx.scoringIsOpen(1,automatic,new Date('2026-12-09T21:45:00Z')),true);
  assert.equal(ctx.scoringIsOpen(1,{...automatic,starterReady:{}},new Date('2026-12-09T21:45:00Z')),false);
  console.log('Deferred Ambrose registration holds scoring, preserves stated handicaps, and opens the revised three-player teams.');
}
{
  Object.assign(ctx,{
    eventCourseCategory:(day,plan,id)=>plan.starterRegistration?.['day'+day]?.[id]?.category||'men',
    enabledEventTeesForCategory:(plan,day,category)=>category==='women'?['back','front']:['middle'],
    selectedEventTee:(day,plan,category)=>category==='women'?'front':'middle',
    course:id=>({id}),validateCourseScorecard:(course,tee)=>({ok:tee!=="back"}),
  });
  const baseline={...fieldEvent,courseCategoryVersion:1};
  const edits=[
    {id:'a',kind:'stated',input:'',present:true,category:'women'},
    {id:'c',kind:'stated',input:'20',present:true,category:'women'},
  ];
  const changed=ctx.starterRegistrationPlan(baseline,1,edits,'automatic',false);
  assert.equal(changed.starterRegistration.day1.a.category,'women');
  assert.equal(changed.starterRegistration.day1.c.category,'women');
  assert.equal(changed.teeHandicaps.day1.front.c,20);
  assert.equal(changed.teeHandicaps.day1.front.a,
    ctx.starterHandicap(1,'a','ga','+2.2',changed,'women').playing);
  assert.equal(ctx.eventCourseCategory(2,changed,'a'),'men');
  assert.equal(ctx.starterRegistrationChange('a',{...fields('a'),present:true,category:'women'},fields('a')).category,'women');
  assert.throws(()=>ctx.starterRegistrationPlan(baseline,1,[{...edits[0],category:'invalid'}],'automatic',false),/Choose M or F/);
  const previousStore=ctx.store;
  ctx.store={...previousStore,event:changed};
  vm.runInContext(block('playerMascot','renderPlayerPreviewLayout'),ctx);
  assert.match(ctx.playerMascot(1,'a'),/away-golf-woman-mascot/);
  assert.match(ctx.playerMascot(2,'a'),/away-golf-mascot-mini/);
  assert.match(ctx.playerMascot(1,'b'),/away-golf-mascot-mini/);
  ctx.store=previousStore;
  console.log('Registration category changes use the correct round tee, recompute GA handicaps and retain stated values.');
}

{
  Object.assign(ctx,{
    NO_PARTNER_ID:'system-no-partner',esc:String,
    eventPlayerName:id=>'Name '+id,ambroseIsOn:()=>true,
    groupStartingHole:()=>1,competitionIsOn:()=>false,
  });
  vm.runInContext(src.slice(src.indexOf('  function ambroseTeam(day, groupIndex'),src.indexOf('  function ambroseTeamHasEntries(')),ctx);
  const groups=[['a','b','c','d'],['e','f','g']];
  const plan={...event,groupSetup:{day1:{groups,starts:[1,2]}},ambroseRoleOrder:'last',ambroseScoringMode:'scorerMarker'};
  const plain=value=>JSON.parse(JSON.stringify(value));
  assert.deepEqual(plain(ctx.ambroseRoles(1,0,plan)),{team:groups[0],scorerId:'d',markerId:'c'});
  assert.deepEqual(plain(ctx.ambroseRoles(1,1,plan)),{team:groups[1],scorerId:'g',markerId:'f'});
  const legacy={...plan,ambroseRoleOrder:undefined};
  assert.equal(ctx.ambroseRoles(1,0,legacy).scorerId,'a');
  const options=ctx.ambroseRoleOptions(groups[0],'d',1,'c');
  assert.match(options,/Player 4 · Name d/);
  assert.doesNotMatch(options,/Player 3/);
  assert.deepEqual(plain(ctx.changeAmbroseRole(ctx.ambroseRoles(1,0,plan),'scorerId','c')),{scorerId:'c',markerId:'d'});
  ctx.materialiseAmbroseRoles(plan,1);
  assert.deepEqual(plain(plan.ambroseRoleAssignments.day1[1]),{scorerId:'g',markerId:'f'});
  assert.equal(ctx.ambroseRoles(1,0,{...plan,ambroseScoringMode:'scorerOnly'}).markerId,'');

  const checkedIn=ctx.starterRegistrationPlan(plan,1,[],'automatic',false,undefined,[{team:0,scorerId:'b',markerId:'a'}]);
  assert.deepEqual(plain(checkedIn.ambroseRoleAssignments.day1[0]),{scorerId:'b',markerId:'a'});
  assert.notEqual(ctx.starterRegistrationBasis(1,plan),ctx.starterRegistrationBasis(1,checkedIn));
  assert.throws(()=>ctx.starterRegistrationPlan(plan,1,[],'automatic',false,undefined,[{team:0,scorerId:'b',markerId:'f'}]),/Check the Ambrose scorer/);
  const attendance=groups.flat().map(id=>({id,present:id!=='d',withdrew:id==='d',kind:'stated',input:''}));
  const shortened=ctx.starterRegistrationPlan({...plan,confirmed:groups.flat()},1,attendance,'automatic',false,ctx.starterTeamPositions(plan,1));
  assert.deepEqual(plain(shortened.ambroseRoleAssignments.day1[0]),{scorerId:'c',markerId:'b'});
  console.log('Ambrose check-in saves role choices, assigns by seat, and reassigns defaults after a withdrawal.');
}
