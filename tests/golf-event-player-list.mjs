import assert from 'node:assert/strict';
import {appendQualifierSheet,parseQualifierSheet} from '../products/golf-event-scorer-assets/qualifier-import.mjs';
import {eventPlayerRows,parseStrokeIntake,parseKnownPlayerData} from '../products/golf-event-scorer-assets/event-player-list.mjs';
import {parsePlayers,validatePlayers,mergePastedPlayers,mountPlayerList,groupPlayerForIntake} from '../products/golf-event-scorer-assets/player-list.mjs';
const selectedColumns=parseKnownPlayerData('18\tvan der Berg\tF\tMary Ann',10,['handicap','lastName','sex','firstName']);
assert.deepEqual(selectedColumns,[{firstName:'Mary Ann',lastName:'van der Berg',registration:'',noOfficialHandicap:false,gaCategory:'women',stated:18}]);
assert.equal(parseKnownPlayerData('Full Name\tGolfLink No\tGA\tStated Hcp\nJane Smith\t001\t+2.5\t0',10)[0].stated,0);
assert.equal(parseKnownPlayerData('Jane Smith',10)[0].registration,'');
const numberedTeams='Team Number\tFull Name\nTeam 14\tJames Power\nTeam 15\tVishnu Naidu';
assert.throws(()=>parseKnownPlayerData(numberedTeams,200,['team','name']),/Team Number instead of Team name/);
assert.deepEqual(parseKnownPlayerData(numberedTeams,200,['teamNumber','name']).map(row=>row.teamNumber),['Team 14','Team 15']);
assert.equal(parseKnownPlayerData('Team name\tFull Name\nEagles\tJames Power',200,['team','name'])[0].team,'Eagles');
const sameNames=parseKnownPlayerData('Full Name\tGolfLink No\nJane Smith\t001\nJane Smith\t002',10);
assert.deepEqual(sameNames.map(player=>player.registration),['001','002']);
const permanent=sameNames.map((details,index)=>({id:'saved-'+index,name:'Jane Smith',active:true,details}));
assert.deepEqual(eventPlayerRows(sameNames,permanent).map(player=>player.id),['saved-0','saved-1']);
assert.throws(()=>eventPlayerRows(parseKnownPlayerData('Jane Smith',10),permanent),/matches multiple permanent players/);
assert.throws(()=>mergePastedPlayers(sameNames,parseKnownPlayerData('Jane Smith',10),10,{optionalId:true}),/matches multiple players/);

assert.throws(()=>parseKnownPlayerData('Full Name\tGA\nJane Smith\t18',10,['ga','name']),/same order/);
assert.equal(parseStrokeIntake('Mary Ann\tvan der Berg\t18','mixed',10,['firstName','lastName','handicap']).rows[0].lastName,'van der Berg');
assert.equal(parseKnownPlayerData('test@example.invalid\tJane Smith',10,['email','name'])[0].email,'test@example.invalid');
assert.equal(parseStrokeIntake('Jane Smith\ttest@example.invalid','mixed',10,['name','email']).rows[0].email,'test@example.invalid');
const mixedIntake = (male, female) => parseStrokeIntake(`Sex,Name\nM,${male}\nF,${female}`,'unknown',200,['sex','name']);
assert.throws(()=>mixedIntake('Jordan Lee','jordan  lee'),/Is this a duplicate or are they different players/);
assert.deepEqual(mixedIntake('Jordan Lee','Jordan A Lee').rows.map(row=>row.gaCategory),['men','women']);
const namesOnly = parseStrokeIntake('Name\nJordan Lee','unknown',200,['name']);
assert.equal(namesOnly.sexMissing,true);
assert.equal(namesOnly.rows[0].gaCategory,'men');
const nameParts = row => {
 const {firstName,lastName}=groupPlayerForIntake(row);
 return [firstName,lastName];
};
assert.deepEqual(nameParts({name:'Sample\u00a0Golfer',details:{email:'player@example.invalid'}}),['Sample','Golfer']);
assert.deepEqual(nameParts({name:'Sample Golfer',details:{firstName:'Sample Golfer',lastName:''}}),['Sample','Golfer']);
assert.deepEqual(nameParts({name:'Mary Ann van der Berg',details:{firstName:'Mary Ann',lastName:'van der Berg'}}),['Mary Ann','van der Berg']);
assert.deepEqual(nameParts({name:'Mary Ann van der Berg',details:{firstName:'Mary Ann'}}),['Mary Ann','van der Berg']);
assert.deepEqual(nameParts({name:'Cher',details:{}}),['Cher','']);
assert.deepEqual(parsePlayers('Full Name, Golf ID\nJane Smith, 0001234567\nAlex Brown, No Official Handicap'),[{firstName:'Jane',lastName:'Smith',registration:'0001234567',noOfficialHandicap:false},{firstName:'Alex',lastName:'Brown',registration:'',noOfficialHandicap:true}]);
assert.deepEqual(parsePlayers('First Name\tLast Name\tGolfLink Number\nMary Ann\tvan der Berg\t0012345678'),[{firstName:'Mary Ann',lastName:'van der Berg',registration:'0012345678',noOfficialHandicap:false}]);
assert.equal(parsePlayers('"Mary Ann", "van der Berg", "0012345678"')[0].lastName,'van der Berg');
assert.throws(()=>parsePlayers('Jane Smith, 001\nAlex Brown, 001'),/more than once/);
assert.throws(()=>parsePlayers('Jane Smith, No Official Handicap\nJane Smith, 002'),/more than once/);
assert.equal(parsePlayers('Jane Smith, 001\nJane Smith, 002').length,2);
assert.throws(()=>parsePlayers('Jane'),/both First Name/);
assert.throws(()=>parsePlayers('"Jane Smith, 001'),/unfinished/);
assert.throws(()=>validatePlayers(parsePlayers('Jane Smith, No Official Handicap\nAlex Brown, No Official Handicap'),1),/More than the approved number of players.*total of 1 names for your Player List/);
assert.equal(parsePlayers('<script> Smith, 777')[0].firstName,'<script>'); // Rendered with text/value, never interpreted as HTML.
console.log('Player-list parsing, explicit handicap choices, leading zeros, multi-part names and duplicate checks passed.');

assert.throws(()=>parsePlayers('Jane Smith,'),/insert a Golf ID/);
assert.throws(()=>validatePlayers([{firstName:'Jane',lastName:'Smith',registration:'001',noOfficialHandicap:true}]),/not both/);

const deduplicated=mergePastedPlayers([{firstName:'Rod',lastName:'Ruston',registration:'2011801612'}],parsePlayers('Jerry Maher, 2011800290\nRod Ruston, 2011801612'),10);assert.deepEqual(deduplicated.players.map(p=>p.registration),['2011801612','2011800290']);assert.equal(deduplicated.skipped,1);assert.equal(deduplicated.added,1);assert.throws(()=>mergePastedPlayers([{firstName:'Rod',lastName:'Ruston',registration:'2011801612'}],parsePlayers('Rod Ruston, 2011801612\nRob Blain, 2011809428\nRod Bowyer, 2011802931'),2),/More than the approved number of players.*total of 2 names for your Player List/);
const tenOtherPlayers=Array.from({length:10},(_,i)=>`Player ${i+1}, 90000000${i+1}`).join('\n');assert.throws(()=>mergePastedPlayers([{firstName:'Rod',lastName:'Ruston',registration:'2011801612'}],parsePlayers(`Rod Ruston, 2011801612\n${tenOtherPlayers}`),10),error=>error.message==='More than the approved number of players. Please select a total of 10 names for your Player List.');
class Element{constructor(){this.children=[];this.value='';this.dataset={};this.parentElement=null;this.classList={};}append(...nodes){for(const n of nodes){n.parentElement=this;this.children.push(n);}}prepend(...nodes){for(const n of nodes)n.parentElement=this;this.children.unshift(...nodes);}replaceChildren(...nodes){this.children=[];this.append(...nodes);}setAttribute(k,v){this[k]=v;}focus(){}remove(){this.parentElement.children=this.parentElement.children.filter(n=>n!==this);}}
globalThis.document={createElement:()=>new Element()};const cappedParent=new Element();mountPlayerList(cappedParent,[{firstName:'Rod',lastName:'Ruston',registration:'2011801612'}],{limit:1});const addButton=cappedParent.children[2];assert.equal(addButton.disabled,true);addButton.onclick();assert.equal(cappedParent.children[0].children.length,1);assert.equal(cappedParent.children[3].children[4].textContent,'More than the approved number of players. Please select a total of 1 names for your Player List.');
const overLimitDraft=new Element();const restored=mountPlayerList(overLimitDraft,[{firstName:'Jane',lastName:'Smith',registration:'1'},{firstName:'Alex',lastName:'Brown',registration:'2'}],{limit:1});assert.equal(overLimitDraft.children[0].children.length,2,'restoring an over-limit device draft must not silently drop names');assert.equal(overLimitDraft.children[1].textContent,'2 players entered');assert.throws(()=>restored.read(1),/More than the approved number of players.*total of 1 names for your Player List/);overLimitDraft.children[0].children[1].children.at(-1).onclick();assert.equal(restored.read(1).length,1);

// Email can replace spreadsheet tabs with ordinary or non-breaking spaces.
const emailed=parsePlayers('Rob Blain    2011809428\n\nPeter Bowyer    2032000876\nRod Bowyer 2011802931');
assert.deepEqual(emailed.map(p=>[p.firstName,p.lastName,p.registration]),[['Rob','Blain','2011809428'],['Peter','Bowyer','2032000876'],['Rod','Bowyer','2011802931']]);
assert.equal(parsePlayers('Mary Ann Smith\u00a0\u00a00001234567')[0].registration,'0001234567');
assert.equal(parsePlayers('Alex Brown   No Official Handicap')[0].noOfficialHandicap,true);
assert.throws(()=>parsePlayers('Jane Smith 1.23E+09'),/Golf ID/);
assert.throws(()=>parsePlayers('Jane Smith 123abc'),/Golf ID/);
const sexRows=parsePlayers('Sex\tFirst Name\tLast Name\tGolfLink No\nM\tTest\tMan\t001\nF\tTest\tWoman\t002');assert.deepEqual(sexRows.map(p=>p.gaCategory),['men','women']);
assert.equal(parsePlayers('F,Test,Woman,0002')[0].gaCategory,'women');
assert.throws(()=>parsePlayers('Sex,First Name,Last Name,Golf ID\nX,Test,Person,002'),/Sex must/);
assert.deepEqual(parsePlayers('Sex\tFirst Name\tLast Name\tGolfLink No\t\tSex\tFirst Name\tLast Name\tGolfLink No\nM\tTest\tMan\t001\t\tF\tTest\tWoman\t002').map(p=>p.gaCategory),['men','women']);
assert.equal(mergePastedPlayers([{firstName:'Test',lastName:'Woman',registration:'002',gaCategory:'men'}],sexRows.slice(1)).players[0].gaCategory,'women');
const sexParent=new Element(),sexEditor=mountPlayerList(sexParent,sexRows);assert.equal(sexEditor.read(50)[1].gaCategory,'women');assert.equal(sexEditor.draft().players[0].gaCategory,'men');
// Existing database rows and pasted Excel rows use surname, then given name.
const {sortPlayersByLastName}=await import('../products/golf-event-scorer-assets/player-list.mjs');
const alphabetical=[{firstName:'Alice',lastName:'Park',registration:'100',gaCategory:'women'},{firstName:'Zoe',lastName:'Chen',registration:'200',gaCategory:'women'},{firstName:'David',lastName:'Chen',registration:'300',gaCategory:'men'}];
assert.deepEqual(sortPlayersByLastName(alphabetical).map(p=>p.registration),['300','200','100']);assert.equal(alphabetical[0].firstName,'Alice','sorting must not mutate the supplied database array');
const sortedParent=new Element(),sortedEditor=mountPlayerList(sortedParent,alphabetical);assert.deepEqual(sortedEditor.read(50).map(p=>p.registration),['300','200','100']);
const pastedPanel=sortedParent.children[3];pastedPanel.children[2].children[0].value='Sex\tFirst Name\tLast Name\tGolfLink No\nM\tJerry\tAdams\t400';pastedPanel.children[3].onclick();
assert.deepEqual(sortedEditor.read(50).map(p=>[p.lastName,p.firstName,p.registration,p.gaCategory]),[['Adams','Jerry','400','men'],['Chen','David','300','men'],['Chen','Zoe','200','women'],['Park','Alice','100','women']]);
console.log('Saved and pasted players sort by surname, then first name, preserving sex and Golf IDs.');

const optional=parsePlayers('Name\tGolfLink\tGA Handicap\tEmail\nTest Player\t000123\t+2.5\ttest@example.invalid\nAnother Player\t\t\t',{optionalId:true});
assert.equal(optional[0].ga,-2.5);
assert.equal(optional[0].email,'test@example.invalid');
assert.equal(optional[0].registration,'000123');
assert.equal(optional[1].ga,undefined);
assert.equal(optional[1].email,undefined);
assert.equal(optional[1].registration,'');
const optionalEditor=mountPlayerList(new Element(),optional,{optionalId:true});
assert.deepEqual(optionalEditor.read(50).map(p=>p.ga),[undefined,-2.5]);

const qualifiers=parseQualifierSheet('Division\tName\tSeed\tQualifying Score\tPlaying Handicap\tEmail\nPlate\tSecond Player\t2\t73\t+2\t\nPlate\tFirst Player\t1\t71\t0\tfirst@example.invalid\nChampionship\tOther Player\t1\t71\t0\t','Plate');
assert.deepEqual(qualifiers.map(p=>[p.seed,p.name,p.score,p.handicap,p.email]),[
 ['1','First Player','71','0','first@example.invalid'],['2','Second Player','73','+2','']
]);

const handicapColumns=parseQualifierSheet([
  'Seed\tFull Name\tGolfLink No\tG/A\tQualifying Score\tHandicaps\tEmail',
  '1\tTest Player\t0000000001\t16.2\t66\t17\ttest@example.invalid',
  '2\tPlus Player\t0000000002\t+1.2\t67\t+1\t',
  '3\tScratch Player\t0000000003\t0.3\t68\t0\t',
  '4\tMissing Player\t0000000004\t9.9\t69\t\t'
].join('\n'));
assert.deepEqual(handicapColumns.map(row=>row.handicap),['17','+1','0','']);
assert.deepEqual(handicapColumns.map(row=>row.score),['66','67','68','69']);

const firstPaste='Seed\tName\tQualifying Score\tHandicap\tEmail\n1\tFirst Player\t71\t+2\t';
const nextPaste='Seed\tFull Name\tQualifying Score\tPlaying Handicap\tEmail\n2\tSecond Player\t73\t0\t';
const appended=appendQualifierSheet(firstPaste,nextPaste);
assert.equal(appended.split('\n').length,3);
assert.deepEqual(parseQualifierSheet(appended,'Play-offs').map(row=>[row.name,row.score,row.handicap]),[
 ['First Player','71','+2'],['Second Player','73','0']
]);
assert.throws(()=>appendQualifierSheet(firstPaste,'Name\tSeed\nSecond Player\t2'),/same column headings in the same order/);
assert.deepEqual(parseQualifierSheet(firstPaste+'\n'+nextPaste,'Play-offs').map(row=>row.row),[2,4]);
assert.throws(()=>parseQualifierSheet(firstPaste+'\nName\tSeed\nSecond Player\t2','Play-offs'),/Row 3 contains different column headings/);
assert.throws(()=>parseQualifierSheet(appendQualifierSheet(firstPaste,firstPaste),'Play-offs'),/A seed appears twice/);

const tabletHeadings='Seed\tFirst Name\tLast Name\tScore\tEmail\tHCP';
const tabletRows=Array.from({length:19},(_,i)=>[i+1,'Player','Example'+(i+1),68+i*2,i===5?'':'training'+(i+1)+'@example.invalid',i===1?'+1':14].join('\t'));
for(const sample of [tabletRows.join('\n'), [tabletHeadings,...tabletRows.slice(0,7),tabletHeadings,...tabletRows.slice(7)].join('\r\n')]){
 const imported=parseQualifierSheet(sample,'Men’s Play-offs');
 assert.equal(imported.length,19);
 assert.deepEqual([imported[1].seed,imported[1].name,imported[1].score,imported[1].email,imported[1].handicap],['2','Player Example2','70','training2@example.invalid','+1']);
 assert.equal(imported[5].email,'');
 assert.deepEqual(imported.filter(row=>Number(row.seed)>16).map(row=>row.seed),['17','18','19']);
}
assert.equal(parseQualifierSheet('1   Tiger   Woods   68   tiger@example.invalid   14')[0].name,'Tiger Woods');
assert.equal(parseQualifierSheet('4,Jack,Nicklaus,80,,+2')[0].handicap,'+2');
assert.throws(()=>parseQualifierSheet([tabletHeadings, ...tabletRows,tabletHeadings,...tabletRows].join('\n'),'Play-offs'),/A seed appears twice/);
console.log('Tablet six-column import, repeated headers, plus handicap, blank email and 16+3 rows passed.');

const {savedPlayerForReplacement,checkReplacement}=await import('../products/golf-event-scorer-assets/corporate-roster-model.mjs');
for(const pasted of [
 'Full Name\tGolfLink No\tG/A\nSam Reece\t001\t21\nBarry Blackmore\t002\t18.0\nUsta Bee\t003\t+1',
 'Sam Reece\t001\t21\nBarry Blackmore\t002\t18.0\nUsta Bee\t003\t+1',
 'Sam\tReece\t001\t21\nBarry\tBlackmore\t002\t18.0\nUsta\tBee\t003\t+1'
]){
 const baseline=[{name:'Sam Reece',details:{registration:'001'},ga:7,active:false}];
 const parent=new Element();
 const editor=mountPlayerList(parent,[],{showGa:true,preparePaste:rows=>rows.map(row=>{
  const saved=savedPlayerForReplacement(row,baseline);
  return saved?{...row,ga:saved.ga}:row;
 })});
 const [, , ,paste]=parent.children;
 paste.children[2].children[0].value=pasted;
 paste.children[3].onclick();
 assert.deepEqual(editor.read(10).map(p=>[p.registration,p.ga]),[['003',-1],['002',18],['001',7]]);
 const newPlayer=editor.read(10).find(p=>p.registration==='002');
 const saved={name:'Barry Blackmore',details:{registration:'002'},active:true,ga:'18.0'};
 assert.equal(checkReplacement([newPlayer],[saved]),1);
 assert.throws(()=>checkReplacement([newPlayer],[{...saved,ga:null}]),/could not be confirmed/);
}
console.log('New Player List: Excel GA preview, retained saved GA, plus GA and save verification passed.');

const {parseEventPlayerPaste}=await import('../products/golf-event-scorer-assets/event-player-list.mjs');
const wide=parseEventPlayerPaste('Team\tCompany\tPlayer 1\tPlayer 2\tPlayer 3\tPlayer 4\n1a\tExample Golf\tGrant Epple\tDavid Hoac\tRichard Poole\tScott Barry\n1b\tAnother Company\tTodd Eldridge\tTed Ferguson\t\t',200);
assert.equal(wide.teamCount,2);
assert.deepEqual(wide.rows.map(p=>p.hole),['1a','1a','1a','1a','1b','1b']);
assert.equal(wide.rows[4].company,'Another Company');
const vertical=parseEventPlayerPaste('Team Number\tCompany\tFull Name\n1\tExample Golf\tGrant Epple\n\t\tDavid Hoac\n2\t\tTodd Eldridge\n\t\tTed Ferguson',200);
assert.deepEqual(vertical.rows.map(p=>[p.teamNumber,p.company]),[['1','Example Golf'],['1','Example Golf'],['2',undefined],['2',undefined]]);
assert.deepEqual(parseEventPlayerPaste('Player 1\tPlayer 2\nGrant Epple\tDavid Hoac',200).rows.map(p=>p.teamNumber),['1','1']);
assert.equal(parseEventPlayerPaste('Team Number\tFull Name\tStated Hcp\n1\tGrant Epple\t+2',200).rows[0].stated,-2);
assert.throws(()=>parseEventPlayerPaste('Team Number\tFull Name\n1\tA One\n\tB Two\n\tC Three\n\tD Four\n\tE Five',200),/at most four/);

// The checked order in both screenshots differs from the spreadsheet order.
const checkedWide=['hole','company','player1','player2','player3','player4'];
const userWide=parseEventPlayerPaste('Team\tCompany\tPlayer 1\tPlayer 2\tPlayer 3\tPlayer 4\n1a\tWESTPAC Westpac Golf\tGrant Epple\tDavid Hoac\tRichard Poole\tScott Barry',200,checkedWide);
assert.equal(userWide.rows.length,4);
assert.equal(userWide.rows[0].hole,'1a');
assert.equal(userWide.rows[0].company,'WESTPAC Westpac Golf');
const checkedVertical=['name','company','hole'];
const userVertical=parseEventPlayerPaste('Starting Hole\tCompany\tPlayers\n1a\tWESTPAC Westpac Golf\tGrant Epple\n1a\tWESTPAC Westpac Golf\tDavid Hoac',200,checkedVertical);
assert.equal(userVertical.rows.length,2);
assert.equal(userVertical.rows[1].firstName,'David');
assert.equal(userVertical.rows[1].hole,'1a');
assert.equal(parseEventPlayerPaste('1a\tWESTPAC Westpac Golf\tGrant Epple',200,['hole','company','name']).rows[0].hole,'1a');
