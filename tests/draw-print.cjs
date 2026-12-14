const assert=require('node:assert/strict'),fs=require('fs'),vm=require('vm');
const api=require(process.cwd()+'/draw-print.js');
const people=Array.from({length:50},(_,i)=>({id:String(i),name:i===3||i===24?'Ross Smith':'Player '+String(i).padStart(2,'0')+' Surname',golfLink:'001180'+String(i).padStart(4,'0'),gaCategory:i%5===0?'women':'men'}));people[15].noOfficialHandicap=true;
const groupRows=Array.from({length:13},(_,i)=>people.slice(i*4,i*4+4).map(p=>p.id));for(let i=groupRows.at(-1).length;i<4;i++)groupRows.at(-1).push('missing');
const source=fs.readFileSync('app.js','utf8'),a=source.indexOf('  function drawPrintModel('),b=source.indexOf('\n  function ',a+10),event={name:'Fixture & Friends <DEMO>',days:2,date:'2026-11-30',groupSetup:{day1:{saved:true,groups:groupRows,starts:Array(13).fill(1)},day2:{saved:false,groups:groupRows,starts:Array(13).fill(10)}},course1:'course',course2:'other',invitationStatus:{'8':'awaiting'}};
const before=JSON.stringify(event),get=id=>people.find(p=>p.id===String(id));
const c={store:{event},eventCourseCategory:(day,event,id)=>event.gaCategories?.[id]||get(id)?.gaCategory||'men',preparedDrawPlayerName:p=>p?.name||'Player',document:{title:'Golf Event Scorer'},NO_PARTNER_ID:'missing',startMethodFor:()=> 'single',setupForTeam:()=>({virtualPlayer:'0',ntpExtraPlayers:{13:'49'}}),ambroseIsOn:()=>false,player:get,eventPlayer:get,groupTeeTime:(d,i)=>'08:'+String(i*8%60).padStart(2,'0'),startHolesFor:(e,d)=>[d===1?1:10],groupGaLabel:()=> 'GA total: 58.5',competitionIsOn:()=>true,australianDate:v=>v,eventDate:(d)=>d===1?'30/11/26':'01/12/26',course:id=>({name:id==='course'?'Killara GC':'Oatlands GC'}),eventPlayerCategories:()=>['men','women'],eventTeeMarkerColour:(d,e,c)=>c==='men'?'Gold':'Red',startingTeeLabel:()=> 'Single tee',teeSelectionIsFinal:()=>false};
c.playerDailyHandicap=(id,day)=>{
 assert.notEqual(id,'missing');
 return (day===1 ? {'0':18,'1':18,'2':5,'3':20,'4':0} : {'0':-2})[id]??null;
};
c.playerIdentityLabel=p=>p?.name||"Player";
c.isGenericPlayingHandicap=()=>false;
c.ambroseRoles=()=>({scorerId:"3",markerId:"2"});
c.ntpHolesInPlayingOrder=()=>[5,13];
c.eventPlayerName=id=>get(id).name;
vm.createContext(c);
vm.runInContext(source.slice(source.indexOf('  function formatPlayingHandicap('),source.indexOf('  function handicapMagnitude('))+source.slice(source.indexOf('  function starterAmbroseNtpAssignments('),source.indexOf('  function applyStarterTeams('))+source.slice(source.indexOf('  function ambroseHandicapForValues('),source.indexOf('  function ambroseTeamHandicap('))+source.slice(source.indexOf('  function drawTeamPlayerName('),source.indexOf('  function teamPlayerHandicapHtml('))+source.slice(source.indexOf('  function ambroseDrawHandicapLabel('),b),c);
const model=JSON.parse(JSON.stringify(c.drawPrintModel([1,2]))),sheets=api.pages(model.days);assert.deepEqual(sheets.map(s=>s.groups.length),[6,6,1,6,6,1]);assert.equal(model.days[1].groups[0].hole,10);assert(model.days[1].status.includes('PROVISIONAL'));assert.equal(model.days[0].groups.at(-1).players.filter(p=>p.missing).length,2);assert(model.days[0].groups.at(-1).notes.some(s=>s.includes('Virtual Player')));assert.equal(model.days[0].groups[0].players[3].name,'Ross Smith');assert.equal(model.days[0].groups[6].players[0].name,'Ross Smith');assert.equal(JSON.stringify(event),before,'Print is read-only');
const html=api.documentHtml(model);assert.equal((html.match(/class="sheet"/g)||[]).length,6);assert.equal((html.match(/class="team"/g)||[]).length,26);assert(html.includes('&lt;DEMO&gt;'));assert(!html.includes('<DEMO>'));assert(!html.includes('No Official Handicap'));assert(html.includes('Page 6 of 6'));assert(!html.includes('data-swap'));assert(html.includes('@page{size:A4 portrait'));assert.equal((html.match(/class="drawMascot"/g)||[]).length,1);assert(html.includes('away-golf-mascot-mini.png'));
assert.deepEqual(model.days[0].groups[0].players.map(p=>p.playingHandicap),['18','18','5','20']);
assert.match(html,/Player 00 Surname <span class="playingHandicap">\(18\)<\/span>/);
assert.match(html,/Player 04 Surname <span class="playingHandicap">\(0\)<\/span>/);
assert.match(html,/Player 00 Surname <span class="playingHandicap">\(\+2\)<\/span>/);
assert.match(html,/<strong>Player 05 Surname<\/strong>/);
assert.match(html,/<strong>No Partner<\/strong>/);
assert.doesNotMatch(api.documentHtml(model,{cartAllocations:true}),/<span class="playingHandicap">/);
const drawSheets=html.split('<section class="sheet">').slice(1);
assert(drawSheets[0].includes('class="heading"'));
assert(drawSheets.slice(1).every(sheet=>!sheet.includes('class="heading"')));
assert(drawSheets[3].includes(' · Day 2'));
const tallerGroups=Array.from({length:36},()=>({
 name:'A long team name for the customer draw',
 division:'Handicap',
 players:[],
 notes:['A short team note']
}));
const tallerSheets=api.pages([{groups:tallerGroups}]);
assert.deepEqual(tallerSheets.map(sheet=>sheet.groups.length),[4,6,6,6,6,6,2]);

const one={...model,days:[model.days[0]]};
const cartModel={...one,days:[{...one.days[0],label:'',groups:[
 {number:1,name:'WESTPAC Westpac Golf',time:'07:30',hole:'1A',players:[
  {name:'Grant Epple'},{name:'David Hoac'},{name:'Richard Poole'},{name:'Scott Barry',category:'women'}
 ]},
 {number:2,time:'07:30',hole:'13A',players:[
  {name:'Alex Smith'},{name:'Blair Smith'},{name:'Casey Smith',category:'women'},{name:'No Partner',missing:true}
 ]},
 {number:3,time:'07:30',hole:'14B',players:[{name:'One Golfer'}]}
]}]};
const cartSheets=api.cartPages(cartModel.days);
assert.deepEqual(cartSheets.map(sheet=>sheet.carts.map(cart=>cart.riders.map(r=>r.name))),[
 [['Grant Epple','David Hoac'],['Richard Poole','Scott Barry']],
 [['Alex Smith','Blair Smith'],['Casey Smith']],
 [['One Golfer']]
]);
const cartHtml=api.documentHtml(cartModel,{cartAllocations:true});
assert.equal((cartHtml.match(/class="sheet cartSheet"/g)||[]).length,3);
assert.equal((cartHtml.match(/class="cartSign"/g)||[]).length,5);
assert.equal((cartHtml.match(/class="cartCutLine"/g)||[]).length,2);
const signs=cartHtml.split('<article class="cartSign">').slice(1);
const mascotFiles=sign=>[...sign.matchAll(/class="cartMascot" src="[^"]*\/(away-golf-[^"]+.png)"/g)].map(match=>match[1]);
assert.deepEqual(signs.map(mascotFiles),[
 ['away-golf-mascot-mini.png'],
 ['away-golf-mascot-mini.png','away-golf-woman-mascot.png'],
 ['away-golf-mascot-mini.png'],
 ['away-golf-woman-mascot.png'],
 ['away-golf-mascot-mini.png']
]);
assert.equal((cartHtml.match(/class="cartTeamNumber">Team 1</g)||[]).length,2);
assert(cartHtml.includes('<h2>Team 2</h2>'));
assert.equal((cartHtml.match(/<h2>WESTPAC Westpac Golf<\/h2>/g)||[]).length,2);
assert.equal((cartHtml.match(/Starting hole <b>1A<\/b>/g)||[]).length,2);
assert(cartHtml.includes('Tee time <b>07:30</b>'));
assert(cartHtml.includes("Player's Cart Allocations"));
assert(!cartHtml.includes('No Partner'));
assert(!cartHtml.includes('class="cartClubLogo"'));
assert(!cartHtml.includes('Welcome to Oatlands GC'));
const oatlandsHtml=api.documentHtml({...cartModel,days:[{...cartModel.days[0],courseName:'Oatlands GC'}]},{cartAllocations:true});
assert.equal((oatlandsHtml.match(/class="cartClubLogo"/g)||[]).length,5);
assert.equal((oatlandsHtml.match(/<h2>Welcome to Oatlands GC<\/h2>/g)||[]).length,3);
assert(oatlandsHtml.includes('<h2>WESTPAC Westpac Golf</h2>'));
assert(oatlandsHtml.includes('<div class="cartTeamNumber">Team 2</div>'));
assert(oatlandsHtml.includes('assets/tv-oatlands-logo.webp'));
const namedDraw=api.documentHtml(cartModel);
assert(namedDraw.includes('<h2 class="teamTitle">WESTPAC Westpac Golf</h2>'));
assert(!namedDraw.includes(' · 4 players'));
assert.deepEqual(api.cartPages([{label:'Day 1',groups:[cartModel.days[0].groups[2]]},{label:'Day 2',groups:[cartModel.days[0].groups[2]]}]).map(sheet=>sheet.label),['Day 1','Day 2']);
// The preview's two output actions invoke the native print dialogue, without modifying the draw.
const nodes={drawPrinter:{},drawPdf:{},drawClose:{},drawPrintHelp:{}},win={document:{open(){},write(s){this.html=s;},close(){},getElementById:id=>nodes[id]},focus(){},print(){this.printed=(this.printed||0)+1;},close(){this.closed=true;}};
const ctx={open:()=>win};vm.createContext(ctx);vm.runInContext(fs.readFileSync('draw-print.js','utf8'),ctx);ctx.GolfDrawPrint.open(one);nodes.drawPdf.onclick();assert.equal(win.printed,1);assert(nodes.drawPrintHelp.textContent.includes('Save as PDF'));nodes.drawPrinter.onclick();assert.equal(win.printed,2);nodes.drawClose.onclick();assert.equal(win.closed,true);assert.equal(win.opener,null);
ctx.GolfDrawPrint.openCartAllocations(cartModel);assert(win.document.html.includes('class="cartSign"'));nodes.drawPrinter.onclick();assert.equal(win.printed,3);
console.log('Draw print: 50 players, six-team pagination, multiple days, duplicate names/full IDs, virtual notes, escaped text, printer/PDF actions and unchanged event passed.');

// Remove only the redundant GolfLink suffix in prepared draws, retaining DEMO identifiers.
const h={esc:String,playerIdentityLabel:p=>p.label};vm.createContext(h);
for(const name of ['preparedDrawPlayerName','teamPlayerIdentityHtml']){const x=source.indexOf('  function '+name+'('),y=source.indexOf('\n  function ',x+10);vm.runInContext(source.slice(x,y),h);}
const duplicate={name:'Ross Smith',label:'Ross Smith (G/L 2424) [DEMO1]',golfLink:'2011802424'};assert.equal(h.preparedDrawPlayerName(duplicate),'Ross Smith [DEMO1]');assert.equal(h.teamPlayerIdentityHtml(duplicate,true),'Ross Smith [DEMO1]');
const long={...model,days:[{...model.days[0],groups:model.days[0].groups.map(g=>({...g,players:g.players.map(p=>({...p,name:'Very long player name '.repeat(5)})),pairs:['Long partnership name '.repeat(10)]}))}]};assert(api.pages(long.days).every(p=>p.groups.length<=6));assert(api.pages(long.days).length>1);

c.store.event.gaCategories={'1':'women'};
const updatedCart=api.cartPages(c.drawPrintModel([1]).days)[0].carts[0];
assert.deepEqual(Array.from(updatedCart.riders,player=>player.category),['women','women']);
c.ambroseIsOn=()=>true;c.store.event.groupSetup.day1.groups=[['1','2','3']];const ambrose=c.drawPrintModel([1]);assert.match(ambrose.days[0].groups[0].notes[0],/Three-player Ambrose team\. Team handicap uses the three playing handicaps divided by 6\. Player 01 Surname and Player 02 Surname get a second tee shot on NTP holes 5 and 13 respectively\./);assert(!ambrose.days[0].groups[0].notes.some(n=>n.startsWith('Virtual Player:')));

assert.equal(ambrose.days[0].groups[0].gaLabel,'Hcp total: 43 · Team: 7.2');
assert.match(api.documentHtml(ambrose),/Scorer: Ross Smith/);
