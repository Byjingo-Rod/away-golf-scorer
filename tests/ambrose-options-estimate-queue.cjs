const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync(process.argv[2]||'app.js','utf8');
const rules=source.slice(source.indexOf('  function ambroseRulesText('),source.indexOf('  function specialRulesEditorHtml('));
const rc={store:{event:{}}};vm.createContext(rc);vm.runInContext(rules,rc);
for(const canPlay of [true,false])for(const secondPutt of [true,false]){
 const text=rc.ambroseRulesText({ambroseMinimumDrives:4,ambroseSelectedPlayerCanPlay:canPlay,ambroseSecondPuttBeforeAll:secondPutt,ambroseScoringMode:'scorerOnly'});
 assert(text.includes('At least 4 drives'));assert(text.includes('one club length'));assert(text.includes('All players may putt regardless'));
 assert(text.includes(canPlay?'including the owner':'CANNOT PLAY A SHOT'));
 assert(text.includes(secondPutt?'may take a second putt before':'No player may take a second putt until'));
 assert(text.includes('One nominated team scorer'));
}
assert(rc.ambroseRulesText({ambroseMinimumDrives:0}).includes('No minimum number'));
const modeStart=source.indexOf('<fieldset class="ambroseScoringChoice">');
const modeEnd=source.indexOf('</fieldset>',modeStart)+'</fieldset>'.length;
assert(modeStart>=0&&modeEnd>modeStart);
const modeControl=source.slice(modeStart,modeEnd);
const optionHandler=source.split('\n').find(line=>line.includes('if (t.name === "ambroseScoringMode")'));
assert(optionHandler);
const modes={W:{event:{ambroseScoringMode:'scorerOnly'}},t:{name:'ambroseScoringMode',value:'scorerMarker'}};
vm.createContext(modes);
const modeMarkup=()=>vm.runInContext('`'+modeControl+'`',modes);
assert.match(modeMarkup(),/value="scorerOnly" checked/);
vm.runInContext(optionHandler,modes);
assert.match(modeMarkup(),/value="scorerMarker" checked/);
assert.match(rc.ambroseRulesText(modes.W.event),/marker/i);
modes.t.value='scorerOnly';
vm.runInContext(optionHandler,modes);
assert.match(modeMarkup(),/value="scorerOnly" checked/);
delete modes.W.event.ambroseScoringMode;
assert.match(modeMarkup(),/value="scorerMarker" checked/);
// Seven unresolved players are displayed in their own category.
const people=Array.from({length:50},(_,i)=>({id:'p'+i,name:'Member '+i,noOfficialHandicap:i>=43,gaCategory:i%2?'women':'men'}));
const player=id=>people.find(p=>p.id===id);
const event={course1:'Oatlands',gaHandicaps:Object.fromEntries(people.slice(0,43).map(p=>[p.id,18]))};
let calculated=0;
const ctx={
  W:{event},player,esc:String,handicapMagnitude:value=>value==null?'':Math.abs(value),
  eventGaCategory:id=>event.gaCategories?.[id]||player(id).gaCategory||"men",eventGaHandicap:id=>event.gaHandicaps[id]??'',
  selectedEventTee:(day,event,category)=>category==='women'?'front':'middle',
  enabledEventTeesForCategory:(event,day,category)=>[category==='women'?'front':'middle'],
  teeRatingForDailyHandicap:(day,tee)=>({valid:true,slope:tee==='front'?120:113,scratch:72,par:72}),
  calculateDailyHandicap:(ga,rating,category)=>Math.round(ga*rating.slope/113*.93*(category==='women'?1.0483:.9986)),
  applyCalculatedEventHandicaps:()=>{calculated++;},wizardPlanningPlayers:()=>people.map(p=>p.id),
};
vm.createContext(ctx);
const start=source.indexOf('function estimateEventGa(');
vm.runInContext(source.slice(start,source.indexOf('  function handicapPlayerName(',start))+
 source.slice(source.indexOf('  function wizardSexButton('),source.indexOf('  function bindEventGaControls(')),ctx);
const categoryHtml=category=>ctx.deemedHandicapRows(1,people.map(p=>p.id),category);
const html=categoryHtml('women');
assert.equal((html.match(/data-deemed-id=/g)||[]).length,4);
assert.equal((categoryHtml('men').match(/data-deemed-id=/g)||[]).length,3);
assert.doesNotMatch(html,/data-deemed-id="p44"/);
const categories=people.map(person=>person.gaCategory);
people.forEach(person=>delete person.gaCategory);
assert.equal(categoryHtml('women'),'');
assert.equal((categoryHtml('men').match(/data-deemed-id=/g)||[]).length,7);
people.forEach((person,index)=>{person.gaCategory=categories[index];});
assert.match(html,/Member 43 \(No Hcp\)/);
assert.match(html,/Set Handicap/);
const orderedDeemed=ctx.deemedHandicapRows(1,['p45','p43','p49','p47'],'women','<select id="handicapPlayerOrder"></select>');
assert.match(orderedDeemed,/Deemed handicaps<\/h3><select id="handicapPlayerOrder"/);
assert.deepEqual([...orderedDeemed.matchAll(/data-deemed-id="([^"]+)"/g)].map(m=>m[1]),['p45','p43','p49','p47']);
const entries=[{id:'p43',day:1,value:'20',plus:false},{id:'p44',day:1,value:'2',plus:true},{id:'p45',day:1,value:'',plus:false}];
assert.throws(()=>ctx.applyDeemedHandicapBatch(event,[...entries,{id:'p46',day:1,value:'19.5'}]),/Member 46/);
assert.equal(event.proposedHandicaps,undefined,'An invalid row leaves the batch intact for correction');
assert.equal(ctx.applyDeemedHandicapBatch(event,entries),2);
assert.equal(calculated,1);
assert.equal(event.proposedHandicaps.p43.handicap,20);
assert.equal(event.proposedHandicaps.p43.tee,'front');
assert.equal(event.proposedHandicaps.p44.handicap,-2);
assert.equal(event.proposedHandicaps.p44.tee,'middle');
assert.equal(event.gaHandicaps.p44,undefined);
assert.equal(event.proposedHandicaps.p44.ga,undefined);
assert.equal(event.gaHandicaps.p45,undefined);
assert.equal(ctx.changeWizardHandicapSex(event,'p44',1),'women');
assert.equal(event.proposedHandicaps.p44.handicap,-2);
assert.equal(event.proposedHandicaps.p44.tee,'front');
assert.equal(event.gaHandicaps.p44,undefined);
assert.doesNotMatch(categoryHtml('men'),/data-deemed-id="p44"/);
assert.match(categoryHtml('women'),/data-wizard-sex="p44"/);
assert.equal(ctx.changeWizardHandicapSex(event,'p44',1),'men');
assert.doesNotMatch(categoryHtml('women'),/data-deemed-id="p44"/);
assert.match(categoryHtml('men'),/data-wizard-sex="p44"/);
assert.equal(event.proposedHandicaps.p44.handicap,-2);
assert.equal(event.proposedHandicaps.p44.tee,'middle');
assert.equal(ctx.changeWizardHandicapSex(event,'p45',1),'men');
assert.equal(event.gaHandicaps.p45,undefined);
// Draft entries reload by player ID and do not change GA until applied.
event.deemedHandicapDraft={p43:-18,p46:0};
ctx.W.event=JSON.parse(JSON.stringify(event));
assert.match(categoryHtml('women'),/data-deemed-id="p43"[^>]*value="18"/);
assert.match(categoryHtml('men'),/data-deemed-id="p46"[^>]*value="0"/);
assert.equal(ctx.W.event.gaHandicaps.p46,undefined);
ctx.W.event=event;
delete event.deemedHandicapDraft;
// The transfer handler focuses the next row after repaint.
const sexHandler=source.slice(source.indexOf('    $$("[data-wizard-sex]").forEach'),source.indexOf('    if($("#setDeemedHandicaps"))'));
const buttons=[], refreshedList={scrollTop:0}, originalList={scrollTop:240};
const status={},teeStatus={},modal={scrollTop:660};
const hcpInput=(id,value,plus=false)=>{
  const checkbox={checked:plus};
  return {dataset:{deemedId:id},value,checkbox,reportValidity:()=>true,
    closest:selector=>selector==='.deemedHcpList'?originalList:{querySelector:()=>checkbox},
    focus(){this.focused=true;},select(){this.selected=true;}};
};
const original=[hcpInput('p43','18',true),hcpInput('p44','32'),hcpInput('p46','')];
const refreshed=[hcpInput('p43',''),hcpInput('p46','')];
const setHandicap={focus(){this.focused=true;}};
const button={dataset:{wizardSex:'p44',sexDay:'1'},closest:selector=>selector==='.deemedHcpList'?originalList:null};
const lowerButton={dataset:{wizardSex:'p44',sexDay:'1'},closest:selector=>selector==='.quickHandicapList'?oldTeeList:null};
const nextTeeButton={focus:options=>assert.equal(options.preventScroll,true)};
const oldTeeList={scrollTop:360,getBoundingClientRect:()=>({top:92}),querySelectorAll:()=>[lowerButton,nextTeeButton]};
const newTeeList={scrollTop:0,getBoundingClientRect:()=>({top:52}),querySelectorAll:()=>[nextTeeButton]};
buttons.push(button,lowerButton);
vm.runInNewContext(sexHandler,{
  day:1,W:{event},player,deemedInputs:original,readDeemedHandicapInput:ctx.readDeemedHandicapInput,
  $$:selector=>selector==='[data-wizard-sex]'?buttons:refreshed,
  $:selector=>({'.deemedHcpList':refreshedList,'.quickHandicapList':newTeeList,'#deemedStatus':status,'#wizardSexStatus':teeStatus,'#setDeemedHandicaps':setHandicap,'#modalShade':modal,'#wizardGaHandicaps':{open:true}}[selector]),
  changeWizardHandicapSex:(event,id,day,handicap)=>{
    assert.equal(day,1);
    assert.equal(handicap,id==='p44'?32:undefined);return 'women';
  },
  openWizardHandicapEntry:(day,options)=>{assert.equal(day,1);assert.equal(options.focusFirst,false);assert.equal(options.gaOpen,true);},
});
button.onclick();
assert.equal(refreshedList.scrollTop,240);
assert.equal(refreshed[1].focused,true);
assert.equal(refreshed[1].selected,true);
button.dataset.wizardSex='p46';
refreshed.pop();
button.onclick();
assert.equal(setHandicap.focused,true);
lowerButton.onclick();
assert.equal(newTeeList.scrollTop,360);
assert.equal(modal.scrollTop,620);
assert.match(teeStatus.textContent,/moved to Women/);
assert.doesNotMatch(source,/tee positions \(Max 3\)/);
for(const field of ['ambroseSelectedPlayerCanPlay','ambroseSecondPuttBeforeAll'])assert(source.includes(field+': W.event.'+field));
console.log('Ambrose rules and deemed handicaps passed, including both tees, plus, skipped and invalid rows, without creating GA values.');
