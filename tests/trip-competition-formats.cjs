const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(process.argv[2]||'app.js','utf8');
function extract(name){const start=source.indexOf('  function '+name+'(');assert(start>=0,name);const end=source.indexOf('\n  function ',start+10);return source.slice(start,end<0?source.length:end);}
const plain=v=>JSON.parse(JSON.stringify(v)),NP='system-no-partner';
const nodes=new Map();const $=key=>{if(!nodes.has(key))nodes.set(key,{innerHTML:'',value:'',closest(){return this},insertAdjacentHTML(where,html){this.innerHTML+=html}});return nodes.get(key);};
const ctx={console,Set,Map,Math:Object.assign(Object.create(Math),{random:()=>0.9999}),$,$$:()=>[],W:{event:{},competitions:new Set(),benefits:{},benefitOpen:new Set()},benefitHtml:()=>'',course:()=>null,NO_PARTNER_ID:NP,store:{event:{}},esc:String,player:id=>({name:id}),ensureEventGaHandicaps(){},eventGaHandicap:(id,event)=>event.gaHandicaps?.[id]??'',firstDayScoreEntry:day=>ctx.store.event.started?.[day]||null,dayFieldIds:day=>ctx.store.event.dayFields['day'+day]||[],leaderSum:a=>a.reduce((n,v)=>n+(v==null?0:+v),0),leaderboardPlayerPoints:(day,id)=>ctx.store.event.points?.['day'+day]?.[id]||Array(18).fill(null),leaderboardPlayerGross:()=>Array(18).fill(null),manualPlayerSummary:(day,id)=>ctx.store.event.manual?.['day'+day]?.[id]||null,manualPar3Point:()=>null,leaderboardUnits:(day,kind)=>ctx.store.event.units?.['day'+day]?.[kind]||[],eventCourseScorecard:day=>({par:ctx.store.event.pars?.['day'+day]||Array(18).fill(4)}),scratchHandicapLimit:()=>10,playerDailyHandicap:(id,day)=>ctx.store.event.handicaps?.['day'+day]?.[id]??5,scratchGrossScores:(day,id)=>ctx.store.event.gross?.['day'+day]?.[id]||Array(18).fill(null),scratchPickupHole:(day,id)=>ctx.store.event.pickups?.['day'+day]?.[id]||null,yellowBallIsOn:()=>false,eventDayComplete:()=>true};ctx.window={};vm.createContext(ctx);ctx.sharedPositionId=id=>String(id);ctx.sharedActualId=id=>String(id);ctx.GolfSharedPositions={members:()=>[],label:(event,id,name)=>name(id)}; if(ctx.player){ctx.eventPlayer=ctx.player;ctx.eventPlayerName=id=>ctx.player(id)?.name || "Player";}
for(const name of ['competitionNeedsEverySelectedDay','competitionCompatibleDays','dayScoringMethod','finalScoreCompetitionAllowed','retainedLegacyScoringRules','capRewardChoice','capRewardBenefit','capRewardFields','stablefordBenefit','normaliseStablefordBenefits','stablefordPrizeFormats','stablefordBenefitsHtml','stablefordPlayerPrizesHtml','benefitSummary','benefitHtml','competitionPrizeFields','prizeFields','competitionBenefitText','ntpAllowsJackpot','summaryPrizeDetails','eventDays','par3Mode','competitionDays','competitionIsOn','countingRounds','capRoster','capVirtualInfo','capRulesText','balanceCapTeams','capTeamsLocked','ensureCapTeams','swapCapPlayers','capTeamsHtml','bindCapTeams','capTeamRows','leaderRow','manualLeaderRow','leaderCountback','rankLeaderRows','leaderboardDefinitions','manualPar3Holes','calculateLeaderboard','leaderboardComplete','par3FormatHtml','lastDayNtpHtml','dayScoringMethod','ballPrizeTotal','renderStep3','compDefinitions','competitionScheduleHtml','ntpCount','wizardPlanningPlayers','competitionWinnerIds','leaderboardBenefitId'])vm.runInContext(extract(name),ctx);
const ids=['a','b','c','d','e','f'], event=ctx.store.event={days:7,competitions:['capTeams'],dayFields:{},gaHandicaps:{a:2,b:4,c:8,d:10,e:12,f:16},points:{},units:{},pars:{}};
for(const day of ctx.eventDays()){event.dayFields['day'+day]=[...ids];event.pars['day'+day]=Array(18).fill(4);event.pars['day'+day][day-1]=3;event.points['day'+day]=Object.fromEntries(ids.map((id,i)=>[id,Array(18).fill(i+1)]));event.units['day'+day]={pair:[{id:'pair'+day,name:'Pair '+day,ids:day===7?['a','f']:['a','b']}],team:[{id:'team'+day,name:'Team '+day,ids:['a','b','c','d']}]};}
// Exact balanced three-and-three teams, signed plus GA, no virtual players.
const teams=ctx.balanceCapTeams([...ids,NP],event);assert.equal(teams.black.length,3);assert.equal(teams.white.length,3);const sum=t=>t.reduce((n,id)=>n+event.gaHandicaps[id],0);assert.equal(sum(teams.black),sum(teams.white));event.capTeams=teams;event.gaHandicaps.a=-2;assert(ctx.balanceCapTeams(ids,event));event.gaHandicaps.a=2;assert.equal(ctx.balanceCapTeams([...ids,'missing'],event),null);assert.equal(ctx.balanceCapTeams(ids.slice(0,5),event).black.length,2);
assert(ctx.swapCapPlayers(event,teams.black[0],teams.white[0]));assert.equal(new Set([...teams.black,...teams.white]).size,6);const saved=JSON.stringify(teams);assert.equal(ctx.ensureCapTeams(event,ids),teams);event.locked=true;assert.equal(ctx.swapCapPlayers(event,teams.black[0],teams.white[0]),false);assert.equal(JSON.stringify(teams),saved);event.locked=false;event.scoring={day7:{a:{1:{official:{gross:4}}}}};assert(ctx.capTeamsLocked());assert.equal(ctx.swapCapPlayers(event,teams.black[0],teams.white[0]),false);assert.equal(ctx.swapCapPlayers(JSON.parse(JSON.stringify(event)),teams.black[0],teams.white[0]),false);delete event.scoring;
// Known totals: daily best two of three, then a rest day still counts the fixed best two of three.
event.capTeams={black:['a','b','c'],white:['d','e','f']};let rows=ctx.calculateLeaderboard(ctx.leaderboardDefinitions()[0]);assert.equal(rows.find(r=>r.id==='black').total,7*(36+54));assert.equal(rows[0].id,'white');assert(ctx.leaderboardComplete(ctx.leaderboardDefinitions()[0],rows));event.dayFields.day2=ids.filter(id=>id!=='c');rows=ctx.capTeamRows();assert.equal(rows[0].daily[1].total,54);assert.equal(rows[0].daily[1].count,2);
// Two rest days in the same cap team leave the second counting slot as zero.
event.dayFields.day2=ids.filter(id=>!['b','c'].includes(id));assert.equal(ctx.capTeamRows()[0].daily[1].total,18);assert.equal(ctx.capTeamRows()[0].daily[1].count,2);event.dayFields.day2=ids.filter(id=>id!=='c');
// A missing round stays pending, even if enough other completed scores exist.
event.points.day3.a[0]=null;rows=ctx.capTeamRows();assert.equal(rows[0].daily[2].total,null);assert.equal(rows[0].thru,6);assert(!ctx.leaderboardComplete(ctx.leaderboardDefinitions()[0],rows));event.manual={day3:{a:{total:''}}};assert.equal(ctx.capTeamRows()[0].daily[2].total,null);event.manual.day3.a.total='20';assert.equal(ctx.capTeamRows()[0].daily[2].total,90);event.points.day3.a[0]=1;event.dayFields.day2=ids;delete event.manual;
assert.deepEqual(plain(ctx.competitionDays('capTeams',{days:7,competitionDays:{capTeams:[1]}})),[1,2,3,4,5,6,7]);
// Four Par 3 formats; daily teams use all four slots and aggregate pairs use Day7 partners for every course.
event.competitions=['par3'];for(const [mode,type,total] of [['dailyPairs','par3',3],['dailyTeams','par3team',10],['overallPlayers','par3individualaggregate',7],['overallPairs','par3aggregate',49]]){event.par3Mode=mode;const def=ctx.leaderboardDefinitions()[0];assert.equal(def.type,type);rows=ctx.calculateLeaderboard(def);assert.equal(rows.find(r=>r.id=== (mode==='overallPlayers'?'a':mode==='overallPairs'?'pair7':mode==='dailyTeams'?'team1':'pair1')).total,total);}
event.points.day5.a[4]=null;assert.equal(ctx.calculateLeaderboard(ctx.leaderboardDefinitions()[0])[0].thru,6);event.points.day5.a[4]=1;event.dayFields.day5=ids.filter(id=>id!=='a');assert.equal(ctx.calculateLeaderboard(ctx.leaderboardDefinitions()[0])[0].total,48);event.dayFields.day5=ids;
assert.equal(ctx.par3Mode({par3Format:'aggregate'}),'overallPairs');assert(ctx.par3FormatHtml(event).includes('Day 7 4BBB partners'));assert(ctx.par3FormatHtml(event).includes('Daily</h5>'));assert(!ctx.par3FormatHtml({days:1}).includes('Multi-day</h5>'));
// Scratch aggregation covers seven independent course cards, excludes missing rounds/pickups and preserves double-bogey mode.
event.competitions=['scratch'];event.scratchFormat='aggregate';event.gross={};for(const day of ctx.eventDays())event.gross['day'+day]=Object.fromEntries(ids.map(id=>[id,Array(18).fill(4)]));let def=ctx.leaderboardDefinitions()[0];assert.equal(def.type,'scratchaggregate');assert.equal(ctx.leaderboardDefinitions().length,1);rows=ctx.calculateLeaderboard(def);assert.equal(rows[0].grossTotal,504);assert.equal(rows[0].total,7);assert.equal(rows[0].target,126);assert(ctx.leaderboardComplete(def,rows));event.pickups={day7:{a:3}};assert(ctx.calculateLeaderboard(def).find(r=>r.id==='a').disqualified);event.scratchScoringMode='maxDoubleBogey';assert(!ctx.calculateLeaderboard(def).find(r=>r.id==='a').disqualified);event.dayFields.day4=ids.filter(id=>id!=='b');assert(ctx.calculateLeaderboard(def).find(r=>r.id==='b').disqualified);event.scratchFormat='daily';assert.equal(ctx.leaderboardDefinitions().length,7);
// Wizard controls and change handlers retain the actual saved formats/counts.
ctx.W.event={...event,scratchFormat:'daily',capTeams:null};ctx.W.invites=new Map(ids.map(id=>[id,'accepted']));ctx.W.competitions=new Set(['par3','scratch','ntp','capTeams']);ctx.renderStep3();assert($('#wizardBody').innerHTML.includes('Choose daily or multi-day format'));assert($('#wizardBody').innerHTML.includes('Multi-day</h5>'));assert($('[data-comp="ntp"]').innerHTML.includes('NTPs on the last day (Day 7)'));assert($('[data-comp="scratch"]').innerHTML.includes('Score over full event'));assert($('[data-comp="capTeams"]').innerHTML.includes('The lowest score for each team is eliminated each day'));let change=$('#wizardBody').onchange;change({target:{dataset:{},name:'lastDayNtpCount',value:'2'}});assert.equal(ctx.W.event.ntpCounts.day7,2);change({target:{dataset:{},name:'p3Mode',value:'dailyTeams'}});assert.equal(ctx.W.event.par3Mode,'dailyTeams');change({target:{dataset:{},name:'scratchFormat',value:'aggregate'}});assert.equal(ctx.W.event.scratchFormat,'aggregate');
assert.equal(ctx.leaderboardBenefitId({type:'par3team'}),'par3');assert.equal(ctx.leaderboardBenefitId({type:'scratchaggregate'}),'scratch');event.dayFields.day4=ids;event.competitions=['capTeams'];event.pickups={};const capDef=ctx.leaderboardDefinitions()[0];assert.deepEqual(plain(ctx.competitionWinnerIds(capDef)),['d','e','f']);
// Event JSON round-trip retains formats and organiser cap swaps.
const restored=JSON.parse(JSON.stringify(event));assert.deepEqual(restored.capTeams,event.capTeams);assert.equal(restored.par3Mode,'overallPairs');
console.log('Passed: exact GA balancing, odd/plus/missing GA, cap swaps/lock, best y-1 per day/rest days/pending/manual rounds, four Par3 formats and Day7 partners, seven-day Scratch aggregate/eligibility/pickup mode, JSON retention.');

// Odd cap fields receive a fixed opposing-team VP, included in GA balancing and every day's y.
const oldEvent=ctx.store.event, odd={...JSON.parse(JSON.stringify(oldEvent)),capTeams:null,competitions:['capTeams'],dayFields:{}};ctx.store.event=odd;
for(const day of ctx.eventDays())odd.dayFields['day'+day]=ids.slice(0,5);
odd.capTeams=ctx.balanceCapTeams(ids.slice(0,5),odd);const vp=ctx.capVirtualInfo(odd.capTeams);assert.equal(vp.id,'e');assert.equal(vp.side,'black');assert(!odd.capTeams.black.includes('e'));assert(odd.capTeams.white.includes('e'));
const gaBlack=odd.capTeams.black.reduce((n,id)=>n+odd.gaHandicaps[id],0)+odd.gaHandicaps.e,gaWhite=odd.capTeams.white.reduce((n,id)=>n+odd.gaHandicaps[id],0);assert.equal(gaBlack,gaWhite);
odd.capTeams={black:['a','b'],white:['c','d','e'],virtualPlayer:'e',virtualTeam:'black'};
let capRows=ctx.capTeamRows();assert.equal(capRows[0].daily[0].size,3);assert.equal(capRows[0].daily[0].count,2);assert.equal(capRows[0].daily[0].total,126);assert.equal(capRows[1].daily[0].total,162);assert(capRows[0].detail.includes('Fixed VP: e'));
odd.dayFields.day2=ids.slice(0,4);capRows=ctx.capTeamRows();assert.equal(capRows[0].daily[1].total,54);assert.equal(capRows[1].daily[1].total,126);assert.equal(odd.capTeams.virtualPlayer,'e');
odd.points.day3.e[0]=null;capRows=ctx.capTeamRows();assert.equal(capRows[0].daily[2].total,null);assert.equal(capRows[1].daily[2].total,null);assert.equal(capRows[0].total,null);assert(capRows[0].detail.includes('waiting for 1 scorecard'));odd.manual={day3:{e:{total:'100'}}};capRows=ctx.capTeamRows();assert.equal(capRows[0].daily[2].total,136);assert.equal(capRows[1].daily[2].total,172);
assert.equal(ctx.swapCapPlayers(odd,'a','e'),false);assert(ctx.swapCapPlayers(odd,'a','c'));assert.equal(odd.capTeams.virtualPlayer,'e');const snapshot=JSON.stringify(odd.capTeams);assert.equal(JSON.stringify(ctx.ensureCapTeams(odd,ids.slice(0,5))),snapshot);assert.equal(ctx.capVirtualInfo(JSON.parse(snapshot)).id,'e');odd.locked=true;assert(!ctx.swapCapPlayers(odd,'b','d'));
const legacy={...odd,locked:false,scoring:{},capTeams:{black:['a','b'],white:['c','d','e']}};assert(ctx.ensureCapTeams(legacy,ids.slice(0,5)));assert.deepEqual(plain(legacy.capTeams.black),['a','b']);assert.equal(legacy.capTeams.virtualPlayer,'e');const lockedLegacy={...legacy,locked:true,capTeams:{black:['a','b'],white:['c','d','e']}};assert.equal(ctx.ensureCapTeams(lockedLegacy,ids.slice(0,5)),null);
ctx.store.event=oldEvent;
assert(ctx.capTeamsHtml(legacy,ids.slice(0,5)).includes('Fixed Virtual Player: e'));assert(ctx.par3FormatHtml({days:7}).includes('<h5>Daily</h5>'));assert(ctx.par3FormatHtml({days:7}).includes('<h5>Multi-day</h5>'));
assert(source.includes('lastDayNtpHelp'));assert(source.includes('Tick Day ${day} in Playing days above'));
console.log('Passed: fixed odd-field cap VP, GA balance including VP, real/VP rest days, pending and manual donor scores, swap restrictions, save/reload and legacy setup.');

// Daily and overall Stableford benefits stay independent from setup through results/player view.
const legacyPrizes={combined:{balls:6,plus:true,extra:'Trophy'}};ctx.normaliseStablefordBenefits(legacyPrizes);assert.deepEqual(plain(legacyPrizes.dailyStableford),{balls:6});assert.equal(legacyPrizes.overallStableford.extra,'Trophy');legacyPrizes.dailyStableford.balls=2;legacyPrizes.overallStableford.balls=8;
ctx.W.event={days:3,singleStablefordFormat:'both'};ctx.W.benefits=legacyPrizes;ctx.W.benefitOpen=new Set(['dailyStableford','overallStableford']);let prizeHtml=ctx.benefitHtml('combined');assert(prizeHtml.includes('Set/Change Win Benefit Daily Stableford'));assert(prizeHtml.includes('Set/Change Win Benefit Overall Event Stableford'));assert(prizeHtml.includes('Currently Set at 2 Balls'));assert(prizeHtml.includes('Currently Set at 8 Balls + Prize (Trophy)'));assert(!ctx.prizeFields('dailyStableford',{balls:2,plus:true,extra:'Forbidden'}).includes('Additional reward'));assert(!ctx.prizeFields('dailyStableford',{}).includes('data-bextra'));assert(ctx.prizeFields('overallStableford',{}).includes('Additional reward'));
ctx.W.event.singleStablefordFormat='aggregate';prizeHtml=ctx.benefitHtml('combined');assert(prizeHtml.includes('Not Applicable'));assert(!prizeHtml.includes('data-bballs="dailyStableford"'));assert(prizeHtml.includes('data-bballs="overallStableford"'));
ctx.W.event.singleStablefordFormat='daily';prizeHtml=ctx.benefitHtml('combined');assert(!prizeHtml.includes('data-bballs="overallStableford"'));assert(!prizeHtml.includes('Additional reward'));ctx.W.event.days=1;assert(!ctx.benefitHtml('single').includes('Additional reward'));
const prizeEvent=ctx.store.event={days:3,singleStablefordFormat:'both',benefits:JSON.parse(JSON.stringify(legacyPrizes)),prizesAwarded:{'single-d1':true,combined:true}};assert.equal(ctx.leaderboardBenefitId({type:'single'}),'dailyStableford');assert.equal(ctx.leaderboardBenefitId({type:'combined'}),'overallStableford');assert.equal(ctx.summaryPrizeDetails({type:'single',id:'single-d1'}).text,'2 Balls');assert.equal(ctx.summaryPrizeDetails({type:'combined',id:'combined'}).text,'8 Balls + Prize Trophy');assert(ctx.summaryPrizeDetails({type:'combined',id:'combined'}).awarded);assert.equal(ctx.summaryPrizeDetails({type:'single',awardable:false}).text,'Not Applicable');assert.equal(ctx.summaryPrizeDetails({type:'single',awardable:false}).configured,false);
const playerPrizes=ctx.stablefordPlayerPrizesHtml(prizeEvent);assert(playerPrizes.includes('Daily Stableford'));assert(playerPrizes.includes('Overall Event Stableford'));assert(playerPrizes.includes('2 Balls'));assert(playerPrizes.includes('8 Balls + Prize Trophy'));prizeEvent.singleStablefordFormat='aggregate';assert(!ctx.stablefordPlayerPrizesHtml(prizeEvent).includes('Daily Stableford'));
assert.equal(ctx.competitionBenefitText('dailyStableford',{combined:{balls:3,plus:true,extra:'Trophy'}}),'3 Balls');assert.equal(ctx.competitionBenefitText('overallStableford',{combined:{balls:3,plus:true,extra:'Trophy'}}),'3 Balls + Prize Trophy');const cleared={dailyStableford:{balls:''},overallStableford:{},combined:{balls:6}};ctx.normaliseStablefordBenefits(cleared);assert.equal(ctx.competitionBenefitText('dailyStableford',cleared),'Prize not set');assert.equal(ctx.competitionBenefitText('overallStableford',cleared),'Prize not set');
console.log('Passed: independent Daily/Overall Stableford prizes, legacy migration, Not Applicable states, balls-only daily awards, player/result prize routing and award history.');

const previousWizard = {...ctx.W};
ctx.window.GES_ACCOUNT_CONFIG = {};
ctx.W.event = {days:2,singleStablefordFormat:'both'};
ctx.W.competitions = new Set(['combined']);
ctx.W.benefits = {dailyStableford:{balls:2},overallStableford:{balls:8,plus:true,extra:'Trophy'}};
ctx.W.benefitOpen = new Set(['dailyStableford','overallStableford']);
assert.match(ctx.stablefordBenefitsHtml(),/Set\/Change Win Benefit Multi Day Agg Stableford/);
assert.match(ctx.stablefordBenefitsHtml(),/value="2" selected/);
assert.match(ctx.stablefordBenefitsHtml(),/Saved prize/);
const prizeField = {value:'',dataset:{bprizevalue:'dailyStableford'},closest:()=>({querySelector:()=>nodes.get('prizeStatus')})};
nodes.set('prizeStatus',{classList:{toggle(){}}});
const oldQueryAll = ctx.$$;
ctx.$$ = selector => selector === '[data-bprizevalue]' ? [prizeField] : [];
ctx.renderStep3();
const choosePrize = (type,id='dailyStableford') =>
  $('#wizardBody').onchange({target:{dataset:{bprizetype:id},value:type}});
choosePrize('cash');
assert.match(ctx.stablefordBenefitsHtml(),/placeholder="Insert value"/);
prizeField.value = '125.5';
prizeField.oninput();
assert.equal(nodes.get('prizeStatus').textContent,'Currently Set at $125.50');
const reopenedPrizes = plain(ctx.W.benefits);
ctx.normaliseStablefordBenefits(reopenedPrizes);
assert.equal(ctx.competitionBenefitText('dailyStableford',reopenedPrizes),'$125.50');
assert.equal(ctx.competitionBenefitText('overallStableford',reopenedPrizes),'8 Balls + Prize Trophy');
choosePrize('trophy');
assert.equal(ctx.competitionBenefitText('dailyStableford',ctx.W.benefits),'Trophy');
assert.doesNotMatch(ctx.stablefordBenefitsHtml(),/Insert value|data-bprizevalue="dailyStableford"/);
choosePrize('other');
assert.match(ctx.stablefordBenefitsHtml(),/placeholder="Specify"/);
prizeField.value = 'Club voucher';
prizeField.oninput();
assert.equal(ctx.competitionBenefitText('dailyStableford',ctx.W.benefits),'Club voucher');
choosePrize('balls');
const ballOptions = [...ctx.competitionPrizeFields('dailyStableford',ctx.W.benefits.dailyStableford).matchAll(/<option value="(\d+)"/g)].map(match=>Number(match[1]));
assert.deepEqual(ballOptions,[6,12,24]);
$('#wizardBody').onchange({target:{dataset:{bballs:'dailyStableford'},value:'24'}});
assert.equal(ctx.competitionBenefitText('dailyStableford',ctx.W.benefits),'24 Balls');
choosePrize('');
assert.equal(ctx.competitionBenefitText('dailyStableford',ctx.W.benefits),'Prize not set');
for (const id of ['fourball','ambrose','yellowBall','par3','capTeams','scratch','eclectic','ntp','best3of4','teamPutts']) {
  ctx.W.benefits[id] = {};
  assert.doesNotMatch(ctx.benefitHtml(id),/data-bmode/);
  assert.match(ctx.benefitHtml(id),new RegExp('data-bprizetype="'+id+'"'));
  choosePrize('trophy',id);
  assert.equal(ctx.competitionBenefitText(id,plain(ctx.W.benefits)),'Trophy');
  choosePrize('cash',id);
  ctx.W.benefits[id].prizeValue = '75';
  assert.match(ctx.benefitHtml(id),/placeholder="Insert value"/);
  assert.equal(ctx.competitionBenefitText(id,plain(ctx.W.benefits)),'$75');
  choosePrize('balls',id);
  $('#wizardBody').onchange({target:{dataset:{bballs:id},value:'24'}});
  assert.equal(ctx.stablefordBenefit(id,ctx.W.benefits).balls,24);
}
assert.doesNotMatch(ctx.benefitHtml('teamPutts'),/Lottery Pool/);
ctx.W.benefits.capTeams={rewardChoice:'both',balls:3,extra:'Dinner'};
assert.match(ctx.benefitHtml('capTeams'),/Saved prize/);
assert.equal(ctx.competitionBenefitText('capTeams',ctx.W.benefits),'3 Balls + Prize Dinner');
for (const [id,amount] of [['yellowBall','10'],['best3of4','50']]) {
  assert.match(ctx.benefitHtml(id),/Lottery Pool/);
  choosePrize('lottery',id);
  assert.match(ctx.benefitHtml(id),/Lottery Contribution/);
  assert.match(ctx.benefitHtml(id),new RegExp('value="'+amount+'"'));
  $('#wizardBody').onchange({target:{dataset:{bcontrib:id},value:amount}});
  assert(ctx.competitionBenefitText(id,ctx.W.benefits).includes('$'+amount));
  assert.equal(ctx.stablefordBenefit(id,ctx.W.benefits).balls,undefined);
  choosePrize('trophy',id);
  assert.equal(ctx.competitionBenefitText(id,ctx.W.benefits),'Trophy');
  choosePrize('lottery',id);
  assert.equal(ctx.W.benefits[id].contribution,+amount);
}
choosePrize('trophy','ntp');
assert(!ctx.ntpAllowsJackpot(ctx.W.benefits.ntp));
const trophyNtpEvent={days:2,ntpJackpot:true,benefits:plain(ctx.W.benefits)};
const savedEvent=ctx.store.event;
ctx.store.event=trophyNtpEvent;
assert.equal(ctx.summaryPrizeDetails({type:'ntp'}).text,'Trophy');
ctx.ntpPrizeBalls=()=>0;
vm.runInContext(extract('ntpPrizeText'),ctx);
assert.equal(ctx.ntpPrizeText(1,3),'Trophy');
ctx.store.event=savedEvent;
choosePrize('balls','ntp');
assert(ctx.ntpAllowsJackpot(ctx.W.benefits.ntp));
ctx.$$ = oldQueryAll;
delete ctx.window.GES_ACCOUNT_CONFIG;
Object.assign(ctx.W,previousWizard);
console.log('Passed: Scorer Stableford prize choices, independent settings, retained old prizes and JSON round-trip.');

// Cap rewards permit a standalone prize, balls only, or both; hidden values never leak into results.
for(const [saved,choice] of [[{balls:3},'balls'],[{plus:true,extra:'Dinner'},'prize'],[{balls:3,plus:true,extra:'Dinner'},'both'],[{},'']])assert.equal(ctx.capRewardChoice(saved),choice);
const capPrize={balls:6,extra:'Team dinner',rewardChoice:'prize'};ctx.W.benefits.capTeams=capPrize;let capPrizeHtml=ctx.prizeFields('capTeams',capPrize);assert(capPrizeHtml.includes('data-breward="capTeams"'));assert(capPrizeHtml.includes('Specify Prize'));assert(!capPrizeHtml.includes('data-bballs'));assert(!capPrizeHtml.includes('Additional reward'));assert.equal(ctx.benefitSummary('capTeams'),'Currently Set at Prize (Team dinner)');assert.equal(ctx.competitionBenefitText('capTeams',{capTeams:capPrize}),'Prize Team dinner');
capPrize.rewardChoice='balls';capPrizeHtml=ctx.prizeFields('capTeams',capPrize);assert(capPrizeHtml.includes('data-bballs="capTeams"'));assert(!capPrizeHtml.includes('data-bextra'));assert.equal(ctx.benefitSummary('capTeams'),'Currently Set at 6 Balls');assert.equal(ctx.competitionBenefitText('capTeams',{capTeams:capPrize}),'6 Balls');
capPrize.rewardChoice='both';assert(ctx.prizeFields('capTeams',capPrize).includes('Specify Prize'));assert.equal(ctx.competitionBenefitText('capTeams',{capTeams:capPrize}),'6 Balls + Prize Team dinner');capPrize.rewardChoice='';assert.equal(ctx.competitionBenefitText('capTeams',{capTeams:capPrize}),'Prize not set');assert.equal(ctx.benefitSummary('capTeams'),'Not Yet Set');
ctx.W.event={days:3};ctx.W.invites=new Map(ids.map(id=>[id,'accepted']));ctx.W.event.gaHandicaps=event.gaHandicaps;ctx.W.competitions=new Set(['capTeams']);ctx.renderStep3();$('#wizardBody').onchange({target:{dataset:{breward:'capTeams'},value:'prize'}});assert.equal(ctx.W.benefits.capTeams.rewardChoice,'prize');assert.equal(ctx.W.benefits.capTeams.balls,6);const rewardJSON=JSON.parse(JSON.stringify(ctx.W.benefits));ctx.store.event={days:3,benefits:rewardJSON};assert.equal(ctx.summaryPrizeDetails({type:'capTeams',id:'cap-teams'}).text,'Prize Team dinner');
console.log('Passed: Black Cap–White Cap Balls/Prize/Both choices, standalone prize, inactive value filtering, legacy settings, wizard changes and saved result benefits.');

// Final-day NTP choices are disabled and unselected until that day is ticked, retaining the saved count.
const ntpEvent={days:3,competitionDays:{ntp:[1,2]},ntpCounts:{day3:2}};let ntpHtml=ctx.lastDayNtpHtml(ntpEvent);assert(ntpHtml.includes('inactive'));assert(ntpHtml.includes('disabled'));assert(!ntpHtml.includes('checked'));assert(ntpHtml.includes('<strong>Tick Day 3'));ntpEvent.competitionDays.ntp.push(3);ntpHtml=ctx.lastDayNtpHtml(ntpEvent);assert(!ntpHtml.includes('disabled'));assert(ntpHtml.includes('value="2" checked'));assert.equal(ntpEvent.ntpCounts.day3,2);ntpEvent.days=7;ntpEvent.ntpCounts.day7=1;assert(ctx.lastDayNtpHtml(ntpEvent).includes('<strong>Tick Day 7'));ntpEvent.competitionDays.ntp.push(7);assert(ctx.lastDayNtpHtml(ntpEvent).includes('value="1" checked'));
ctx.W.event={days:3,competitionDays:{ntp:[1,2]},ntpCounts:{day3:2}};ctx.W.competitions=new Set(['ntp']);ctx.renderStep3();$('#wizardBody').onchange({target:{dataset:{},name:'lastDayNtpCount',value:'1'}});assert.equal(ctx.W.event.ntpCounts.day3,2);$('#wizardBody').onchange({target:{dataset:{compday:'ntp|3'},checked:true}});assert(ctx.W.event.competitionDays.ntp.includes(3));$('#wizardBody').onchange({target:{dataset:{},name:'lastDayNtpCount',value:'1'}});assert.equal(ctx.W.event.ntpCounts.day3,1);
console.log('Passed: final-day NTP disabled/unselected state, bold dynamic Day3/Day7 instruction, preserved count and day-selection/change handlers.');


const prizePlan = {
  days:3,
  competitions:['combined','fourball','teamPutts','best3of4','stroke','ntp','par3','scratch','capTeams'],
  competitionDays:{combined:[1,3],fourball:[2],teamPutts:[1,2],stroke:[2],ntp:[1,3]},
  singleStablefordFormat:'both',
  puttingFormat:'team',
  strokeDailyResults:true,
  strokeAggregateEnabled:true,
  ntpCounts:{day1:1,day3:2},
  ntpJackpot:true,
  par3Mode:'overallPairs',
  scratchFormat:'bestAggregate',
};
const prizeBenefits = {
  dailyStableford:{balls:3}, overallStableford:{balls:5}, fourball:{balls:2},
  teamPutts:{balls:1}, best3of4:{balls:3,mode:'lottery'}, stroke:{balls:2},
  ntp:{balls:2}, par3:{balls:1}, scratch:{balls:3}, capTeams:{balls:2,rewardChoice:'both'},
};
assert.equal(ctx.ballPrizeTotal(prizePlan,prizeBenefits,5),44);
assert.equal(ctx.ballPrizeTotal({...prizePlan,puttingFormat:'pairs'},prizeBenefits,5),40);
assert.equal(ctx.ballPrizeTotal({...prizePlan,singleStablefordFormat:'aggregate'},prizeBenefits,5),38);
assert.equal(ctx.ballPrizeTotal({...prizePlan,competitions:[]},prizeBenefits,5),0);
assert.equal(ctx.ballPrizeTotal(prizePlan,{...prizeBenefits,capTeams:{balls:2,rewardChoice:'prize'}},5),38);

ctx.W.event={days:1,puttingFormat:'team',ntpCounts:{day1:2}};
ctx.W.competitions=new Set(['teamPutts','ntp']);
ctx.W.benefits={teamPutts:{balls:1},ntp:{balls:2}};
ctx.renderStep3();
assert.match($('#wizardBody').innerHTML,/Balls used if all prizes won/);
assert.equal($('#ballPrizeTotal').value,8);
$('#wizardBody').onchange({target:{dataset:{},name:'puttingFormat',value:'pairs'}});
assert.equal($('#ballPrizeTotal').value,6);
$('#wizardBody').onchange({target:{dataset:{},name:'n1',value:'1'}});
assert.equal($('#ballPrizeTotal').value,4);
console.log('Passed: all-days ball supply, per-winner counts, jackpot holes, cash and non-ball prizes, and immediate setup updates.');
