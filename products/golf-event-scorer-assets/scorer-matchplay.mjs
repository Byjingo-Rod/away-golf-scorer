import {appendQualifierSheet,parseQualifierSheet} from './qualifier-import.mjs';
import {invitationHtml} from './matchplay/invitation-template.mjs';
import {createGroupApi, validateAccountConfig} from './group-api.mjs';
import {requestedCourseRows} from './course-approval.mjs';
import {draftPayload} from './storage-maintenance.mjs';
import {categoryName,championshipDivisionIds,championshipTeeOrder,divisionSize,emailLooksValid,formatOrganiserPhone,handicapPlayoffSizes,mensChampionshipDivisions,parseQualifyingPlayingHandicap,playerCodeLength,roundNames} from './matchplay/championship-setup.mjs';
import {createAwayMatchplayClient} from './matchplay/away-matchplay-client.mjs';

const $ = id => document.getElementById('gesMatchplay'+id);
const params = new URLSearchParams(location.search);
const groupId = ['join','watch','lookup','role'].some(key=>params.has(key)) ? null : params.get('group');
const joinForm = $('Join');
const form = $('Setup');
const categoryCard = (course,category) => category==='women'?course.details.womenTeeData:course.details;
const input = (name,type,value='') => Object.assign(document.createElement('input'),{name,type,value,required:true});
const labelled = (label,field) => {
  const element=document.createElement('label');
  element.append(label,field);
  return element;
};
const options = (select,placeholder,choices) => {
  const previous=select.value;
  select.replaceChildren(new Option(placeholder,''),...choices.map(({name,id})=>new Option(name,id)));
  if(choices.some(choice=>choice.id===previous))select.value=previous;
};
function showStatus(id,message,error=false){
  $(id).textContent=message;
  $(id).toggleAttribute('data-error',error);
}
const feedback=(message,error)=>showStatus('Status',message,error);
const draftFeedback=(message,error)=>showStatus('DraftStatus',message,error);
let cfg,auth,api,group,existing,courses,players,publication,connected;
let busy=false,entry=null,format,lookupDraws=[];
let rosterRows=[];
let senderReview;
const rosterPositions=new Map();
const releaseTargets=new Map();
const divisions=[];
const draftDivisions=[];
let savedOrganisers=[];
const scheduleCategories=['men','women'];
let roundTimings={};
let categoryTeeTimes={};
let selectedOrganiserId=null;
let customTeeOrder=null;
const tokenKey=(eventId,role)=>'gesMatchplay:'+eventId+':'+role;

async function ui(action,report=feedback){
  if(busy)return;
  busy=true;
  report('');
  try{await action();}
  catch(error){report(error.message||'The request could not be completed. Try again.',true);}
  finally{busy=false;}
}
function setQuery(values){
  const url=new URL(location.href);
  for(const [key,value] of Object.entries(values)){
    if(value)url.searchParams.set(key,value);
    else url.searchParams.delete(key);
  }
  history.replaceState(null,'',url);
}
async function request(body,token=entry?.token){
  const headers={'Content-Type':'application/json',apikey:cfg.key};
  if(token&&!groupId)headers['x-matchplay-token']=token;
  if(groupId){
    const {data}=await auth.auth.getSession();
    if(data.session)headers.Authorization='Bearer '+data.session.access_token;
  }
  const response=await fetch(cfg.url+'/functions/v1/matchplay',{
    method:'POST',headers,body:JSON.stringify(body),signal:AbortSignal.timeout(25000)
  });
  const result=await response.json();
  if(!response.ok)throw Object.assign(new Error(result.error||'Match Play is temporarily unavailable.'),{code:response.status===401?'unauthenticated':result.code});
  return result;
}
function showEventMascots(category){
  $('MenMascot').hidden=category==='women';
  $('WomenMascot').hidden=category==='men';
}
async function mount(eventId,access){
  const board=await request({action:'board',eventId});
  if(access&&board.access.role!==access)
    throw Object.assign(Error('Rejoin this event with your own code.'),{code:'forbidden'});
  const activePlayer=board.access.role==='player'&&!board.draws[Object.keys(board.draws)[0]].archivedAt;
  const viewToken=entry?.token;
  $('MyScorecard').hidden=!activePlayer;
  showEventMascots(board.plan.categories);
  joinForm.hidden=true;
  $('Lookup').hidden=true;
  $('Invitation').hidden=true;
  connected?.stop();
  connected=createAwayMatchplayClient({
    request:body=>request(body,viewToken),userId:board.access.role,eventId,storage:localStorage,
    playerId:activePlayer?board.access.playerId:undefined, rejoin:()=>showJoinForm(true),
    model:window.GolfMatchplay,view:window.GolfMatchplayView,
    locate:()=>({host:$('Board'),status:$('Status'),compare:$('Compare'),
      leaderboard:!activePlayer})
  });
  await connected.refresh();
  return board;
}
function teeTimeSelect(value){
  const select=document.createElement('select');
  select.add(new Option('Select time',''));
  const times=[...new Set([...window.GolfMatchplay.teeTimeChoices(),...(value?[value]:[])])].sort();
  for(const time of times)select.add(new Option(time,time));
  select.value=value||'';
  return select;
}
function selectField(){return Object.assign(document.createElement('select'),{required:true});}
function updateTees(division){
  const course=courses.find(c=>c.id===form.elements.course.value);
  const data=course?categoryCard(course,division.category):null;
  const choices=Object.keys(data?.teeScorecards||{}).map(id=>({id,name:data.teeDetails?.[id]?.name||id}));
  options(division.tee,'Select tees',choices);
  if(!division.tee.value){
    if(choices.some(choice=>choice.id==='back'))division.tee.value='back';
    else if(choices.length===1)division.tee.value=choices[0].id;
  }
}
const venueZones = {
  'Australia/Sydney':'NSW and ACT (Sydney)',
  'Australia/Brisbane':'Queensland (Brisbane)',
  'Australia/Melbourne':'Victoria (Melbourne)',
  'Australia/Hobart':'Tasmania (Hobart)',
  'Australia/Adelaide':'South Australia (Adelaide)',
  'Australia/Darwin':'Northern Territory (Darwin)',
  'Australia/Perth':'Western Australia (Perth)',
  'Australia/Broken_Hill':'Broken Hill',
  'Australia/Lord_Howe':'Lord Howe Island',
  'Australia/Eucla':'Eucla',
  'Pacific/Auckland':'New Zealand (Auckland)',
  'Pacific/Chatham':'Chatham Islands',
};
const australianZones = {
  NSW:'Australia/Sydney',ACT:'Australia/Sydney',QLD:'Australia/Brisbane',
  VIC:'Australia/Melbourne',TAS:'Australia/Hobart',SA:'Australia/Adelaide',
  NT:'Australia/Darwin',WA:'Australia/Perth'
};
function selectedCourseZone(){
  const details=courses.find(c=>c.id===form.elements.course.value)?.details;
  if(!details)return '';
  const country=String(details.country||'Australia').trim().toLowerCase();
  if(country==='new zealand')return 'Pacific/Auckland';
  if(country!=='australia')return '';
  if(/broken hill/i.test(details.name||''))return 'Australia/Broken_Hill';
  if(/lord howe/i.test(details.name||''))return 'Australia/Lord_Howe';
  if(/eucla/i.test(details.name||''))return 'Australia/Eucla';
  return australianZones[String(details.state||'').trim().toUpperCase()]||'';
}
function setupTimeZone(saved){
  const field=form.elements.timeZone;
  const chosen=saved||selectedCourseZone()||Intl.DateTimeFormat().resolvedOptions().timeZone||'Australia/Sydney';
  const known=Object.entries(venueZones).map(([id,name])=>({id,name}));
  const extras=new Set([chosen,...(Intl.supportedValuesOf?.('timeZone')||[])]);
  options(field,'Select venue time zone',[
    ...known,...[...extras].filter(id=>!Object.hasOwn(venueZones,id)).map(id=>({id,name:id.replaceAll('_',' ')}))
  ]);
  field.value=chosen;
}
function teeOrder(){
  const ids=championshipDivisionIds(divisions);
  const standard=championshipTeeOrder(ids);
  const byId=new Map(ids.map((id,index)=>[id,divisions[index]]));
  const order=customTeeOrder
    ?[...customTeeOrder.filter(division=>divisions.includes(division)),
      ...standard.map(id=>byId.get(id)).filter(division=>!customTeeOrder.includes(division))]
    :standard.map(id=>byId.get(id));
  return {ids,order};
}
function renderTeeOrder(){
  const {order}=teeOrder();
  const editor=$('TeeOrder');
  editor.hidden=form.elements.format.value!=='scratch'||order.length<2;
  $('ResetOrder').disabled=!customTeeOrder;
  $('OrderList').replaceChildren(...order.map((division,index)=>{
    const name=division.name.value.trim()||categoryName(division.category)+' draw';
    const row=document.createElement('li'), content=document.createElement('div'), label=document.createElement('span');
    label.textContent=name;
    content.append(label);
    for(const [direction,offset] of [['up',-1],['down',1]]){
      const target=index+offset;
      const button=Object.assign(document.createElement('button'),{type:'button',className:'soft',
        textContent:'Move '+direction,disabled:target<0||target>=order.length});
      button.setAttribute('aria-label','Move '+name+' '+direction);
      button.onclick=()=>{
        [order[index],order[target]]=[order[target],order[index]];
        customTeeOrder=order;
        $('TeePreview').replaceChildren();
        renderTeeOrder();
        refreshSchedule();
        const buttons=$('OrderList').children[target].querySelectorAll('button');
        (buttons[offset<0?0:1].disabled?buttons[offset<0?1:0]:buttons[offset<0?0:1]).focus();
      };
      content.append(button);
    }
    row.append(content);
    return row;
  }));
}
function refreshDivisionControls(){
  $('ClearPlayers').hidden=!divisions.length;
  const categories=new Set(divisions.map(division=>division.category));
  showEventMascots(categories.size===1?divisions[0].category:'both');
  const scratch=form.elements.format.value==='scratch';
  renderTeeOrder();
  for(const [category,addId,goId] of [['men','AddMen','GoMen'],['women','AddWomen','GoWomen']]){
    $(addId).hidden=!categorySelected(category);
    $(addId).disabled=scratch?divisions.filter(d=>d.category===category).length>=4:divisions.length>0;
    $(goId).hidden=!categories.has(category);
  }
  for(const division of divisions){
    for(const seed of [...division.seeds,...division.reserves]){
      seed.handicap.disabled=scratch;
      seed.handicap.parentElement.hidden=scratch;
    }
  }
}
const emailKey=value=>String(value??'').trim().toLowerCase();
const playerNameKey=value=>value.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
function refreshNameWarnings(){
  const roster=divisions.flatMap(division=>[...division.seeds,...division.reserves]);
  const aliases=new Map(players.map(player=>[playerNameKey(player.label),player.name]));
  const names=roster.map(fields=>{
    const key=playerNameKey(fields.player.value);
    return playerNameKey(aliases.get(key)||key);
  });
  const counts=new Map();
  for(const name of names)if(name)counts.set(name,(counts.get(name)||0)+1);
  roster.forEach(({nameWarning},index)=>{nameWarning.hidden=!(counts.get(names[index])>1);});
}
function findParticipant(name,email){
  if(!name)return undefined;
  const matches=players.filter(p=>playerNameKey(p.label)===playerNameKey(name)||playerNameKey(p.name)===playerNameKey(name));
  const address=emailKey(email);
  const exact=matches.find(p=>address&&emailKey(p.details?.email)===address);
  if(exact)return exact;
  if(window.GES_MATCHPLAY_SAMPLE_ROSTER&&address)return undefined;
  return matches.length===1?matches[0]:undefined;
}
function addSamplePlayers(records){
  const added=window.GES_MATCHPLAY_SAMPLE_ROSTER(records).map(p=>({...p,label:p.name}));
  for(const player of added)if(!players.some(p=>p.id===player.id))players.push(player);
  $('GroupRoster').replaceChildren(...[...new Set(players.map(p=>p.label))].map(label=>new Option(label,label)));
  return added;
}
function resolveParticipant(name,email){
  return findParticipant(name,email)||(
    name&&name.length<=100&&emailLooksValid(email)&&window.GES_MATCHPLAY_SAMPLE_ROSTER
      ?addSamplePlayers([{name,email}])[0]:undefined);
}
const roundSpacing={daily:1,weekly:7,fortnightly:14};
const firstDivisionRound=division=>division.seeds.length===8?1:0;
let loadingDivisions=false;
function categorySelected(category){
  const structure=form.elements.structure.value;
  return structure===category||structure==='both';
}
function syncSelectedDivisions(){
  const selected=draftDivisions.filter(division=>categorySelected(division.category));
  const active=form.elements.format.value==='handicapped'?selected.slice(0,1):selected;
  for(const division of draftDivisions){
    division.fieldset.hidden=division.fieldset.disabled=!active.includes(division);
  }
  divisions.splice(0,divisions.length,...active);
}
function selectStructure({addDraws=false}={}){
  const structure=form.elements.structure;
  const handicap=form.elements.format.value==='handicapped';
  structure.querySelector('option[value="both"]').disabled=handicap;
  if(handicap&&structure.value==='both')structure.value='';
  syncSelectedDivisions();
  if(addDraws){
    for(const category of ['men','women']){
      if(categorySelected(category)&&!divisions.some(division=>division.category===category))addDivision(category);
    }
  }
  refreshDivisionControls();
  refreshSchedule({restore:true});
}
function goToDraw(category){
  const first=divisions.find(division=>division.category===category);
  first?.fieldset.focus({preventScroll:true});
  first?.fieldset.scrollIntoView({block:'start'});
}
function separateCategoryDates(){
  return form.elements.structure.value==='both'&&form.elements.dateMode.value==='separate';
}
const eligibleDivisions=(path,round)=>path.filter(division=>round>=firstDivisionRound(division));
const dateLead=(path,round)=>eligibleDivisions(path,round)[0];
function datePaths(){
  if(separateCategoryDates())return scheduleCategories.map(category=>({key:category,
    divisions:divisions.filter(division=>division.category===category)})).filter(path=>path.divisions.length);
  return divisions.length?[{key:'shared',divisions:[...divisions].sort((a,b)=>a.category.localeCompare(b.category))}]:[];
}
function updateRoundDates({restore=false}={}){
  if(loadingDivisions)return;
  $('DateMode').hidden=form.elements.structure.value!=='both';
  const separate=separateCategoryDates();
  for(const path of datePaths()){
    const first=Math.min(...path.divisions.map(firstDivisionRound));
    const start=dateLead(path.divisions,first)?.rounds[first].date.value;
    const step=roundSpacing[roundTimings[path.key]];
    for(let round=first;round<4;round++){
      const eligible=eligibleDivisions(path.divisions,round);
      if(!eligible.length)continue;
      const source=separate&&round===3
        ? dateLead(divisions.filter(division=>division.category==='men'),round)??eligible[0]
        : eligible[0];
      let value=source.rounds[round].date.value;
      if(restore&&!value)value=eligible.find(d=>d.rounds[round].date.value)?.rounds[round].date.value||'';
      if(step&&round>first&&(!separate||round!==3)){
        const date=new Date(start+'T00:00:00Z');
        if(start)date.setUTCDate(date.getUTCDate()+step*(round-first));
        value=start?date.toISOString().slice(0,10):'';
      }
      for(const division of eligible)division.rounds[round].date.value=value;
    }
  }
  $('TeePreview').textContent='';
}
function renderDateRows(){
  const paths=datePaths();
  const separate=separateCategoryDates();
  $('DateRows').replaceChildren(...paths.map(path=>{
    const title=path.key==='shared'?'Playing dates':categoryName(path.key)+' play-off dates';
    const section=document.createElement('fieldset');
    section.append(Object.assign(document.createElement('legend'),{textContent:title}));
    const timing=document.createElement('select');
    timing.name='roundTiming';
    for(const [value,label] of [['daily','Daily'],['weekly','Weekly'],['fortnightly','Fortnightly'],['manual','Enter Manually']])
      timing.add(new Option(label,value));
    timing.value=roundTimings[path.key]||'manual';
    timing.onchange=()=>{
      roundTimings[path.key]=timing.value;
      refreshSchedule();
      $('DateRows').querySelector('[data-schedule-path="'+path.key+'"] select').focus();
    };
    const timingLabel=path.key==='shared'?'Play-off round timing':categoryName(path.key)+' play-off round timing';
    section.dataset.schedulePath=path.key;
    section.append(labelled(timingLabel,timing));
    const row=document.createElement('div');
    row.className='ges-matchplay-rounds';
    const first=Math.min(...path.divisions.map(firstDivisionRound));
    for(let round=first;round<4;round++){
      const source=dateLead(path.divisions,round);
      if(!source)continue;
      const date=input('','date',source.rounds[round].date.value);
      date.required=false;
      date.readOnly=separate&&path.key==='women'&&round===3&&divisions.some(d=>d.category==='men')||
        Boolean(roundSpacing[timing.value]&&round>first&&(!separate||round!==3));
      date.onchange=()=>{
        source.rounds[round].date.value=date.value;
        refreshSchedule();
        $('DateRows').querySelector('[data-schedule-path="'+path.key+'"] input[data-round="'+round+'"]')?.focus();
      };
      date.dataset.round=round;
      row.append(labelled(separate&&round===3?'Shared final':roundNames[round],date));
    }
    section.append(row);
    return section;
  }));
  $('RoundDates').hidden=!paths.length;
}
function renderTimeRows(schedule){
  const {ids,order}=teeOrder();
  const rows=scheduleCategories.map(category=>{
    const path=order.filter(d=>d.category===category);
    if(!path.length)return null;
    const section=document.createElement('fieldset');
    section.append(Object.assign(document.createElement('legend'),{textContent:categoryName(category)+' first tee times'}));
    const row=document.createElement('div');
    row.className='ges-matchplay-rounds';
    for(let round=0;round<4;round++){
      const lead=eligibleDivisions(path,round)[0];
      if(!lead)continue;
      const calculated=schedule?.[ids[divisions.indexOf(lead)]]?.config.times[round];
      const field=teeTimeSelect(categoryTeeTimes[category]?.[round]);
      field.options[0].textContent=calculated||'Select time';
      field.onchange=()=>{
        categoryTeeTimes[category][round]=field.value;
        refreshSchedule();
        $('GroupOneRounds').querySelector('[data-tee-time="'+category+'-'+round+'"]')?.focus();
      };
      field.dataset.teeTime=category+'-'+round;
      row.append(labelled(roundNames[round],field));
    }
    section.append(row);
    return section;
  }).filter(Boolean);
  $('GroupOneRounds').replaceChildren(...rows);
  $('GroupOneTees').hidden=!rows.length;
  divisions.forEach((division,index)=>division.rounds.forEach(({time},round)=>{
    const computed=schedule?.[ids[index]]?.config.times[round];
    time.options[0].textContent=computed||'Set Group 1 first tee time';
  }));
}
function refreshSchedule({restore=false}={}){
  if(loadingDivisions)return;
  updateRoundDates({restore});
  let schedule;
  if(divisions.length){
    try{schedule=previewTeeSchedule({partial:true});}
    catch{/* Preview tee times reports conflicts in the complete schedule. */}
  }
  renderDateRows();
  renderTimeRows(schedule);
}
function showDrawAction(status,action){
  return ui(()=>{
    status.hidden=false;
    status.removeAttribute('data-error');
    try{status.textContent=action()||'Replacement cancelled.';}
    catch(error){
      status.textContent=error.message;
      status.setAttribute('data-error','');
      throw error;
    }
  });
}
async function populateSeeds(division,text,replaceReserves,preview){
  const records=parseQualifierSheet(text,division.name.value);
  if(!records.length)throw Error('Paste the club’s qualifier list first.');
  const drawSize=division.seeds.length;
  const handicapEvent=form.elements.format.value==='handicapped';
  const seen=new Set();
  const entries=records.slice(0,drawSize+3).map((record,index)=>{
    const {name,handicap,row}=record;
    if(!name||name.length>100)throw Error('Row '+row+' · enter a player name of up to 100 characters.');
    const player=findParticipant(name,emailLooksValid(record.email)?record.email:'');
    if(!player&&players.some(person=>playerNameKey(person.name)===playerNameKey(name)))
      throw Error('Row '+row+' · select the existing player from Group Players or supply their saved email.');
    if(!player&&name.trim().split(/\s+/).length<2)throw Error('Row '+row+' · enter the player’s first and last name.');
    const rawEmail=(record.email||player?.details?.email||'').trim();
    const identity=emailKey(rawEmail);
    const duplicate=!!identity&&seen.has(identity);
    if(identity)seen.add(identity);
    const email=emailLooksValid(rawEmail)&&!duplicate?rawEmail:'';
    const issues=email?[]:[duplicate?'duplicate email':rawEmail?'check email address':'email to add'];
    let playingHcp='';
    if(handicapEvent&&handicap){
      try{playingHcp=parseQualifyingPlayingHandicap(handicap);}
      catch{throw Error('Row '+row+' · enter the whole-number playing handicap used in qualifying.');}
    }
    if(handicapEvent&&playingHcp==='')issues.push('playing handicap to add');
    return {...record,position:Number(record.seed||index+1),name:player?.label||name,email,playingHcp,issues,player,register:!player};
  });
  const qualifiers=entries.filter(record=>record.position<=drawSize);
  const reserves=entries.filter(record=>record.position>drawSize).slice(0,3);
  const applicable=[...qualifiers,...reserves];
  if(preview){
    const table=document.createElement('table');
    table.setAttribute('aria-label','Qualifier import preview');
    const header=table.createTHead().insertRow();
    const headings=['Seed','Full Name','Email','Qualifying Score',...(handicapEvent?['Playing Handicap']:[]),'Review'];
    for(const heading of headings){
      const th=Object.assign(document.createElement('th'),{scope:'col',textContent:heading});
      header.append(th);
    }
    const body=table.createTBody();
    for(const record of applicable){
      const row=body.insertRow();
      const hcp=record.playingHcp===''?'':window.GolfMatchplay.formatHcp(record.playingHcp);
      for(const value of [record.position,record.name,record.email,record.score,...(handicapEvent?[hcp]:[]),record.issues.join(', ')])
        row.insertCell().textContent=value??'';
    }
    preview.replaceChildren(table);
    return 'Review '+applicable.length+' rows, then click Use these qualifiers to fill the player columns.';
  }
  const added=applicable.filter(record=>record.register);
  if(window.GES_MATCHPLAY_SAMPLE_ROSTER&&added.length){
    addSamplePlayers(added).forEach((player,i)=>{added[i].player=player;added[i].name=player.label;});
  }
  qualifiers.forEach(record=>{
    const seed=division.seeds[record.position-1];
    seed.player.value=record.name;
    seed.email.value=record.email;
    seed.score.value=record.score||'';
    seed.handicap.value=record.playingHcp===''?'':window.GolfMatchplay.formatHcp(record.playingHcp);
  });
  if(reserves.length)replaceReserves(reserves);
  const ignored=records.length-applicable.length;
  const needsEmail=applicable.filter(record=>!record.email).length;
  refreshNameWarnings();
  const filled=qualifiers.length;
  const result='Filled '+filled+' seeded players.'+
    (reserves.length?' Added '+reserves.length+' reserve places.':'')+
    (ignored?' Left out '+ignored+' extra spreadsheet '+(ignored===1?'row':'rows')+' because the draw allows up to three reserves.':'')+
    (needsEmail?' '+needsEmail+' players need an email address before they can receive an invitation.':'');
  feedback(result);
  return result;
}
function defaultDivisionName(category,order,format){
  const label=categoryName(category);
  if(category==='men')return format==='scratch'?mensChampionshipDivisions[order-1]:label+' Play-offs';
  return format==='scratch'?label+' '+String.fromCharCode(64+order)+' Grade':label+' Handicap';
}
function qualifierPasteChoice(text,headingId,resetPreview){
  const dialog=document.createElement('dialog');
  dialog.className='ges-matchplay-paste-choice';
  dialog.setAttribute('aria-labelledby',headingId);
  const heading=Object.assign(document.createElement('h3'),{id:headingId,textContent:'The qualifier box already contains data'});
  const error=document.createElement('p');
  error.setAttribute('role','alert');
  error.hidden=true;
  const actions=document.createElement('div');
  actions.className='ges-matchplay-paste-actions';
  let incoming='';
  const apply=add=>{
    try{text.value=add?appendQualifierSheet(text.value,incoming):incoming;}
    catch(problem){
      error.textContent=problem.message;
      error.hidden=false;
      return;
    }
    resetPreview();
    dialog.close();
  };
  for(const [label,action] of [
    ['Replace Existing Data',()=>apply(false)],
    ['Add to Existing Data',()=>apply(true)],
    ['Cancel',()=>dialog.close()],
  ]){
    const button=Object.assign(document.createElement('button'),{type:'button',className:'soft',textContent:label,onclick:action});
    if(label==='Cancel')button.autofocus=true;
    actions.append(button);
  }
  dialog.append(heading,error,actions);
  dialog.addEventListener('close',()=>{incoming='';text.focus();});
  text.addEventListener('paste',event=>{
    const clipboard=event.clipboardData?.getData('text/plain');
    if(!text.value.trim()||!clipboard?.trim()||
      (text.selectionStart===0&&text.selectionEnd===text.value.length))return;
    event.preventDefault();
    incoming=clipboard;
    error.hidden=true;
    error.textContent='';
    if(!dialog.open)dialog.showModal();
  });
  return dialog;
}

function addDivision(category,saved){
  const fieldset=document.createElement('fieldset');
  const legend=document.createElement('legend');
  const label=categoryName(category);

  const controls=document.createElement('div');
  controls.className='ges-matchplay-options';
  const usedOrders=new Set(draftDivisions.filter(d=>d.category===category).map(d=>d.order));
  const order=[1,2,3,4].find(position=>!usedOrders.has(position));
  const format=form.elements.format.value;
  const legacyName=category==='men'&&(format==='scratch'
    ? saved?.name==='Men’s '+String.fromCharCode(64+order)+' Grade'
    : ['Men’s Handicap','Men’s Play-off'].includes(saved?.name));
  const name=input('','text',(!legacyName&&saved?.name)||defaultDivisionName(category,order,format));
  name.maxLength=80;
  name.addEventListener('change',()=>{
    renderTeeOrder();
    $('TeePreview').replaceChildren();
  });
  const tee=selectField(),finalHoles=selectField();
  finalHoles.append(new Option('18 holes','18'),new Option('36 holes','36'));
  finalHoles.value=String(saved?.finalHoles??(form.elements.format.value==='scratch'&&order===1?36:18));
  finalHoles.onchange=refreshSchedule;
  controls.append(labelled('Division name',name));
  const drawSize=document.createElement('select');
  let startingSize=saved?.seeds.length??divisionSize(category);
  controls.append(labelled('Starting round',drawSize));
  controls.append(labelled('Tee',tee),labelled('Match length',finalHoles));
  const schedule=document.createElement('div');
  schedule.className='ges-matchplay-rounds';
  const rounds=roundNames.map((round,index)=>{
    const date=input('','date',saved?.rounds[index]?.date),time=teeTimeSelect(saved?.rounds[index]?.time);
    date.readOnly=true;
    time.onchange=refreshSchedule;
    const frame=document.createElement('fieldset'),title=document.createElement('legend');
    title.textContent=round;
    frame.append(title,labelled('Date',date),labelled('First tee time',time));
    schedule.append(frame);
    return {date,time,frame};
  });
  const list=document.createElement('div');
  list.className='ges-matchplay-qualifier-sheet';
  list.tabIndex=0;
  list.setAttribute('role','region');
  list.setAttribute('aria-label',label+' qualifiers');
  const columnHeadings=document.createElement('div');
  columnHeadings.className='ges-matchplay-qualifier-columns';
  columnHeadings.setAttribute('aria-hidden','true');
  for(const [key,heading] of [['seed','Seed'],['name','Full Name'],['email','Email'],['score','Qualifying Score'],['hcp','Playing Handicap'],['actions','Actions']]){
    const cell=Object.assign(document.createElement('strong'),{textContent:heading,className:'qualifier-'+key});
    columnHeadings.append(cell);
  }
  list.append(columnHeadings);
  function playerFields(label,data,required){
    if(data?.eventPlayer&&data.id&&data.name)
      eventParticipantIds.set(JSON.stringify([playerNameKey(data.name),emailKey(data.email)]),data.id);
    const person=players.find(p=>p.id===data?.id);
    const player=input('','text',data?.name??person?.label);
    player.setAttribute('list','gesMatchplayGroupRoster');
    const email=input('','email',data?.email??person?.details?.email);
    email.maxLength=254;
    email.required=false;
    const storedHandicap=data?.playingHcp;
    const handicap=input('','text',typeof storedHandicap==='number'?window.GolfMatchplay.formatHcp(storedHandicap):storedHandicap??'');
    handicap.maxLength=20;
    player.required=handicap.required=required;
    const score=input('','text',data?.score??data?.qualifyingScore??'');
    score.maxLength=40;
    score.required=false;
    const row=document.createElement('div');
    row.className='ges-matchplay-seed';
    const nameWarning=document.createElement('p');
    nameWarning.className='ges-matchplay-paste-note';
    nameWarning.setAttribute('role','status');
    nameWarning.setAttribute('data-error','');
    nameWarning.textContent='Middle initial needed';
    nameWarning.hidden=true;
    row.append(labelled(label,player),nameWarning,labelled('Email address',email),labelled('Qualifying score',score),labelled('Playing Hcp',handicap));
    player.addEventListener('input',refreshNameWarnings);
    player.onchange=()=>{
      const matches=players.filter(p=>p.label===player.value);
      if(matches.length===1&&matches[0].details?.email)email.value=matches[0].details.email;
    };
    return {row,player,email,handicap,score,nameWarning};
  }
  const allSeeds=Array.from({length:handicapPlayoffSizes[0]},(_,i)=>{
    const fields=playerFields('Seed '+(i+1),saved?.seeds[i],true);
    fields.row.className='ges-matchplay-qualifier-columns';
    const number=Object.assign(document.createElement('strong'),{textContent:String(i+1),className:'qualifier-seed'});
    fields.row.prepend(number);
    for(const [key,field,title] of [
      ['name',fields.player,'Full Name'],['email',fields.email,'Email'],
      ['score',fields.score,'Qualifying Score'],['hcp',fields.handicap,'Playing Handicap']
    ]){
      field.parentElement.className='qualifier-'+key;
      field.setAttribute('aria-label','Seed '+(i+1)+' '+title);
      field.parentElement.firstChild.remove();
    }
    const withdraw=Object.assign(document.createElement('button'),{type:'button',className:'soft qualifier-actions',textContent:'Withdraw'});
    withdraw.setAttribute('aria-label','Withdraw seed '+(i+1));
    fields.row.append(withdraw);
    const status=document.createElement('p');
    status.className='ges-matchplay-paste-note';
    status.setAttribute('role','status');
    status.hidden=true;
    fields.row.append(status);
    withdraw.onclick=()=>showDrawAction(status,()=>{
      if(!fields.player.value.trim())throw Error('Seed '+(i+1)+' has no player to withdraw.');
      const first=reserves.find(reserve=>reserve.player.value.trim());
      if(!first)throw Error('Add a reserve player before withdrawing seed '+(i+1)+'.');
      return promoteReserve(first,i);
    });
    list.append(fields.row);
    return fields;
  });
  const seeds=[],reserves=[];
  const division={category,order,name,tee,finalHoles,rounds,seeds,reserves,fieldset};
  list.dataset.format=form.elements.format.value;
  const reserveSection=document.createElement('details');
  reserveSection.className='ges-matchplay-reserves';
  const reserveTitle=document.createElement('summary');
  const reserveList=document.createElement('div');
  reserveList.className='ges-matchplay-seeds';
  const reserveHelp=document.createElement('p');
  reserveHelp.textContent='Before publishing, Withdraw uses the first reserve. To choose a different reserve, select a seed here and click Replace player.';
  const addReserve=Object.assign(document.createElement('button'),{type:'button',className:'soft',textContent:'Add reserve player'});
  function updateReserveList(){
    reserveTitle.textContent='Reserve players ('+reserves.length+')';
    addReserve.disabled=reserves.length>=5;
  }
  function removeReserve(reserve){
    reserves.splice(reserves.indexOf(reserve),1);
    reserve.row.remove();
    updateReserveList();
    refreshNameWarnings();
  }
  function promoteReserve(reserve,index){
    const seed=seeds[index];
    const reserveName=reserve.player.value.trim(),email=reserve.email.value.trim();
    if(!reserveName||email&&!emailLooksValid(email))throw Error('Enter the reserve’s name and check the email address if supplied.');
    const elsewhere=!!email&&divisions.some(d=>[...d.seeds,...d.reserves].some(fields=>
      fields!==reserve&&fields!==seed&&emailKey(fields.email.value)===emailKey(email)));
    if(elsewhere)throw Error('This email address already has a qualifier or reserve place.');
    if(!reserve.handicap.disabled)parseQualifyingPlayingHandicap(reserve.handicap.value);
    if(seed.player.value&&!confirm('Replace '+seed.player.value+' with '+reserveName+' ('+email+') in seed '+(index+1)+'?'))return;
    seed.player.value=reserveName;
    seed.email.value=reserve.email.value.trim();
    seed.score.value=reserve.score.value;
    seed.handicap.value=reserve.handicap.value;
    removeReserve(reserve);
    const message=reserveName+' is now seed '+(index+1)+' in '+name.value+'. Save the draft or publish to keep this change.';
    feedback(message);
    return message;
  }
  function addReserveRow(data){
    const reserve=playerFields('Reserve player',data,false);
    const target=document.createElement('select');
    reserve.updateTargets=()=>{
      options(target,'Select seed to replace',seeds.map((seed,i)=>({id:String(i),name:'Seed '+(i+1)+(seed.player.value?' · '+seed.player.value:'')})));
    };
    target.onfocus=reserve.updateTargets;
    reserve.updateTargets();
    const promote=Object.assign(document.createElement('button'),{type:'button',className:'primary',textContent:'Replace player'});
    const discard=Object.assign(document.createElement('button'),{type:'button',className:'soft',textContent:'Remove reserve'});
    const actions=document.createElement('div');
    actions.className='ges-matchplay-actions';
    actions.append(promote,discard);
    reserve.row.append(labelled('Seed to replace',target),actions);
    if(data?.issues?.length){
      const note=document.createElement('p');
      note.className='ges-matchplay-paste-note';
      note.textContent='Pasted row '+data.row+' · '+data.issues.join(', ')+'.';
      reserve.row.append(note);
    }
    const status=document.createElement('p');
    status.className='ges-matchplay-paste-note';
    status.setAttribute('role','status');
    status.hidden=true;
    reserve.row.append(status);
    promote.onclick=()=>showDrawAction(status,()=>{
      if(target.value==='')throw Error('Select the seed to replace.');
      const message=promoteReserve(reserve,Number(target.value));
      if(message)reserveHelp.textContent=message;
      return message;
    });
    discard.onclick=()=>removeReserve(reserve);
    reserves.push(reserve);
    reserveList.append(reserve.row);
    updateReserveList();
    refreshDivisionControls();
  }
  function replaceReserves(records){
    reserveList.replaceChildren();
    reserves.length=0;
    for(const record of records){
      addReserveRow({...record,id:record.player?.id});
    }
    reserveSection.open=true;
  }
  reserveSection.append(reserveTitle,reserveHelp,reserveList,addReserve);
  addReserve.onclick=()=>addReserveRow();
  for(const reserve of saved?.reserves||[])addReserveRow(reserve);
  updateReserveList();
  function updateDrawSize(){
    const handicap=form.elements.format.value==='handicapped';
    list.dataset.format=form.elements.format.value;
    const count=handicap&&category==='women'?8:startingSize;
    const choices=category==='women'?[8]:handicapPlayoffSizes;
    drawSize.replaceChildren(...choices.map(size=>new Option('Round of '+size,String(size))));
    if(!choices.includes(count)){
      const legacy=new Option('Round of '+startingSize+' · saved draft',String(startingSize));
      legacy.disabled=true;
      drawSize.append(legacy);
    }
    drawSize.value=String(count);
    legend.textContent=label+' draw · '+count+' players';
    seeds.splice(0,seeds.length,...allSeeds.slice(0,count));
    allSeeds.forEach(({row,player,email,handicap,score},i)=>{
      row.hidden=i>=count;
      player.disabled=email.disabled=handicap.disabled=score.disabled=row.hidden;
    });
    rounds[0].frame.hidden=count===8;
    rounds[0].date.disabled=rounds[0].time.disabled=count===8;
    reserves.forEach(reserve=>reserve.updateTargets());
    refreshDivisionControls();
    refreshSchedule({restore:true});
    refreshNameWarnings();
  }
  drawSize.onchange=()=>{
    startingSize=Number(drawSize.value);
    updateDrawSize();
  };
  division.updateDrawSize=updateDrawSize;
  const paste=document.createElement('details'),pasteTitle=document.createElement('summary');
  paste.className='ges-matchplay-paste';
  pasteTitle.textContent='Paste qualifiers from a spreadsheet';
  const pasteHelp=document.createElement('p');
  pasteHelp.id='gesQualifierPasteHelp-'+category+'-'+order;
  pasteHelp.className='ges-matchplay-paste-help';
  pasteHelp.textContent='Copy the column headings and player rows when possible. A list in the order Seed, First Name, Last Name, Score, Email, HCP can also be pasted without headings. Extra rows can fill up to three reserve places.';
  const text=document.createElement('textarea');
  text.setAttribute('aria-label','Paste qualifiers for '+label);
  text.setAttribute('aria-describedby',pasteHelp.id);
  text.rows=4;
  text.value=saved?.pasteText??'';
  paste.open=!!text.value;
  division.pasteText=text;
  const reviewButton=Object.assign(document.createElement('button'),{type:'button',className:'soft',textContent:'Preview qualifiers'});
  const pasteButton=Object.assign(document.createElement('button'),{type:'button',className:'primary',textContent:'Use these qualifiers',disabled:true});
  const clearPasteButton=Object.assign(document.createElement('button'),{type:'button',className:'soft',textContent:'Clear paste box'});
  const preview=document.createElement('div');
  preview.className='ges-matchplay-qualifier-sheet';
  const pasteStatus=document.createElement('p');
  pasteStatus.setAttribute('role','status');
  pasteStatus.className='ges-matchplay-paste-note';
  const reportPaste=(message,error)=>{
    pasteStatus.textContent=message;
    pasteStatus.toggleAttribute('data-error',!!error);
  };
  const resetPreview=()=>{
    clearPasteButton.disabled=!text.value.trim();
    pasteButton.disabled=true;
    preview.replaceChildren();
    reportPaste('');
  };
  division.updatePasteFormat=()=>{
    text.placeholder=form.elements.format.value==='handicapped'
      ? 'Seed, Name, Qualifying score, Handicap, Email'
      : 'Division, Seed, Name, Qualifying score, Email';
    resetPreview();
  };
  division.updatePasteFormat();
  text.addEventListener('input',resetPreview);
  clearPasteButton.onclick=()=>{
    text.value='';
    resetPreview();
    reportPaste('Paste box cleared.');
    text.focus();
  };
  reviewButton.onclick=()=>ui(async()=>{
    resetPreview();
    const reviewedText=text.value;
    const message=await populateSeeds(division,reviewedText,replaceReserves,preview);
    if(text.value!==reviewedText)return;
    reportPaste(message);
    pasteButton.disabled=false;
  },reportPaste);
  pasteButton.onclick=()=>ui(async()=>{
    const reviewedText=text.value;
    pasteButton.disabled=true;
    try{
      const message=await populateSeeds(division,reviewedText,replaceReserves);
      resetPreview();
      reportPaste(message);
    }catch(error){
      pasteButton.disabled=text.value!==reviewedText;
      throw error;
    }
  },reportPaste);
  paste.append(pasteTitle,pasteHelp,text,qualifierPasteChoice(text,pasteHelp.id+'-choice',resetPreview));
  const pasteActions=document.createElement('div');
  pasteActions.className='ges-matchplay-paste-actions';
  pasteActions.append(reviewButton,pasteButton,clearPasteButton);
  paste.append(pasteActions,pasteStatus,preview);
  division.clearPlayers=()=>{
    for(const fields of allSeeds){
      for(const input of [fields.player,fields.email,fields.score,fields.handicap])input.value='';
      fields.row.querySelectorAll('.ges-matchplay-paste-note').forEach(note=>note.hidden=true);
    }
    replaceReserves([]);reserveSection.open=false;
    text.value='';resetPreview();paste.open=false;
  };
  const remove=Object.assign(document.createElement('button'),{type:'button',className:'soft',textContent:'Remove division'});
  remove.onclick=()=>{
    if(!confirm('Remove this division from the draft?'))return;
    draftDivisions.splice(draftDivisions.indexOf(division),1);
    syncSelectedDivisions();
    fieldset.remove();
    refreshDivisionControls();
    refreshSchedule({restore:true});
    refreshNameWarnings();
  };
  fieldset.className='ges-matchplay-division';
  fieldset.tabIndex=-1;
  fieldset.append(legend,controls,schedule,paste,list,reserveSection,remove);
  $('Divisions').append(fieldset);
  draftDivisions.push(division);
  syncSelectedDivisions();
  updateTees(division);
  if(saved?.tee&&Array.from(tee.options).some(option=>option.value===saved.tee))tee.value=saved.tee;
  updateDrawSize();
}
const contactFields={name:'organiserName',phone:'organiserPhone',email:'organiserEmail'};
function setContactFields(details){
  for(const [key,field] of Object.entries(contactFields)){
    const value=details?.[key]||'';
    form.elements[field].value=key==='phone'?formatOrganiserPhone(value):value;
  }
  refreshPlanning();
}
function contactFromForm(){
  return {
    name:form.elements.organiserName.value.trim(),
    phone:formatOrganiserPhone(form.elements.organiserPhone.value),
    email:form.elements.organiserEmail.value.trim()
  };
}
function completeContact({name,phone,email}){
  return Boolean(name&&/\d/.test(phone)&&emailLooksValid(email));
}
function selectedContact(){
  const contact=savedOrganisers.find(row=>row.id===selectedOrganiserId);
  return contact&&playerNameKey(contact.name)===playerNameKey(form.elements.organiserName.value)?contact:null;
}
function refreshPlanning(){
  const complete=completeContact(contactFromForm());
  $('Planning').disabled=!complete;
  $('PlanningHelp').hidden=complete;
  $('DeleteDetails').disabled=!selectedContact();
}
async function organiserDirectory(action,id=null,details=null){
  const {data,error}=await auth.rpc('ges_matchplay_organiser_directory',{
    p_group:group.id,p_action:action,p_contact:id,p_details:details
  });
  if(error)throw error;
  return data;
}
function showOrganiserChoices(open){
  $('OrganiserChoices').hidden=!open;
  for(const id of ['OrganiserName','ToggleOrganisers'])$(id).setAttribute('aria-expanded',String(open));
}
function renderOrganiserChoices(){
  const sorted=[...savedOrganisers].sort((a,b)=>a.name.localeCompare(b.name,'en-AU'));
  const choices=[...sorted,null].map(contact=>{
    let label=contact?.name||'Enter a new organiser';
    if(contact&&sorted.some(other=>other.id!==contact.id&&other.name===contact.name)){
      const detail=contact.email||contact.phone;
      if(detail)label+=' · '+detail;
    }
    const button=Object.assign(document.createElement('button'),{type:'button',className:'soft',textContent:label});
    button.onclick=()=>{
      selectedOrganiserId=contact?.id??null;
      setContactFields(contact);
      showOrganiserChoices(false);
      showStatus('DetailsStatus','');
      $('OrganiserName').focus();
    };
    return button;
  });
  $('OrganiserChoices').replaceChildren(...choices);
}
const eventParticipantIds=new Map();
function setupForm(){
  const saved=existing?.planning_data?.event,setup=saved?.matchplaySetup;
  const contact=saved?.organiserInformation;
  const match=contact&&savedOrganisers.find(row=>row.name===contact.name&&row.email===(contact.email||'')&&
    formatOrganiserPhone(row.phone||'')===formatOrganiserPhone(contact.phone||''));
  selectedOrganiserId=match?.id??null;
  renderOrganiserChoices();
  setContactFields(contact);

  $('Group').textContent=group.name;
  const legacyTiming=setup?.roundTiming||'manual';
  roundTimings={shared:legacyTiming,men:legacyTiming,women:legacyTiming,...setup?.roundTimingByCategory};
  categoryTeeTimes=Object.fromEntries(scheduleCategories.map(category=>[category,roundNames.map((_,round)=>
    setup?.groupOneTimesByCategory
      ? setup.groupOneTimesByCategory[category]?.[round]||''
      : setup?.groupOneTimes?.[round]||''
  )]));
  if(!setup?.groupOneTimesByCategory&&setup?.divisions?.some(d=>d.category==='men')&&setup?.divisions?.some(d=>d.category==='women')){
    const sharedRounds=setup.separateCategoryDates?[3]:[0,1,2,3];
    sharedRounds.forEach(round=>{
      const hasMen=setup.divisions.some(d=>d.category==='men'&&(round>0||d.seeds.length===16));
      if(hasMen)categoryTeeTimes.women[round]='';
    });
  }
  form.elements.title.value=saved?.name||'';
  form.elements.format.value=setup?.format||'scratch';
  form.elements.interval.value=setup?.interval??8;
  form.elements.dateMode.value=setup?.separateCategoryDates?'separate':'shared';
  const categories=[...new Set(setup?.divisions?.map(division=>division.category))];
  const savedStructure=setup?.structure??(categories.length===2?'both':categories[0]||'');
  form.elements.structure.value=setup?.format==='handicapped'&&savedStructure==='both'
    ?categories[0]||'':savedStructure;
  const messages=window.GolfMatchplaySession.newOrganiserMessages();
  for(const [key,defaults] of Object.entries(messages)){
    const enabled=form.elements[key+'Enabled'], text=form.elements[key+'Text'];
    const message=setup?.tvMessages?.[key]??defaults;
    enabled.value=message.enabled?'yes':'no';
    text.value=message.text;
    enabled.onchange=()=>{text.disabled=enabled.value==='no';};
    enabled.onchange();
  }
  options(form.elements.course,'Select an approved course',courses);
  form.elements.course.value=saved?.course1||(courses.length===1?courses[0].id:'');
  setupTimeZone(setup?.timeZone);
  $('GroupRoster').replaceChildren(...players.map(p=>new Option(p.label,p.label)));
  loadingDivisions=true;
  for(const division of setup?.divisions||[])addDivision(division.category,division);
  loadingDivisions=false;
  if(Array.isArray(setup?.teeOrder)){
    const ids=championshipDivisionIds(divisions);
    customTeeOrder=setup.teeOrder.map(id=>divisions[ids.indexOf(id)]).filter(Boolean);
  }
  selectStructure();
  form.hidden=false;
}
function previewTeeSchedule({partial=false}={}){
  const model=window.GolfMatchplay;
  const {ids,order}=teeOrder();
  const scratch=form.elements.format.value==='scratch';
  const course=form.elements.course.value;
  const timeZone=form.elements.timeZone.value;
  const interval=Number(form.elements.interval.value);
  const draws=Object.fromEntries(divisions.map((division,index)=>{
    const scheduled=Number(division.finalHoles.value);
    const state=model.sampleDivision(scheduled,division.seeds.length);
    const rounds=division.rounds;
    Object.assign(state.config,{
      division:division.name.value,format:form.elements.format.value,grade:{number:division.order,category:division.category},
      dates:rounds.map(round=>round.date.value),intervals:rounds.map(()=>interval),
      roundSettings:rounds.map(()=>({courseName:course,startHole:1,scheduled})),
      teeSchedule:{seededOpening:true,sharedRoundDates:true,timeZone,
        ...(scratch?{divisionOrder:order.indexOf(division)}:{}),anchors:rounds.map(round=>round.time.value||null)}
    });
    return [ids[index],state];
  }));
  if(!divisions.length)throw Error('Add a division first.');
  model.applyTeeSchedule(draws,{partial,categoryFirstTeeTime:(config,round)=>categoryTeeTimes[config.grade.category]?.[round]});
  return draws;
}
function showTeePreview(){
  const host=$('TeePreview');
  host.replaceChildren();
  const draws=Object.values(previewTeeSchedule());
  const table=document.createElement('table');
  table.setAttribute('aria-label','Tee-time preview');
  const headers=table.createTHead().insertRow();
  for(const heading of ['Round','Division','Playing date','First tee time','Second 18']){
    const cell=document.createElement('th');
    cell.scope='col';
    cell.textContent=heading;
    headers.append(cell);
  }
  for(const [round,label] of roundNames.entries()){
    const scheduled=draws.filter(state=>round>=window.GolfMatchplay.firstRound(state))
      .map(state=>state.config)
      .sort((a,b)=>a.dates[round].localeCompare(b.dates[round])||a.times[round].localeCompare(b.times[round]));
    if(!scheduled.length)continue;
    const body=table.createTBody();
    for(const config of scheduled){
      const row=body.insertRow();
      const date=config.dates[round].split('-').reverse().join('/');
      for(const value of [label,config.division,date,config.times[round],config.secondTimes[round]||'—'])
        row.insertCell().textContent=value;
    }
  }
  host.append(table);
}
function pendingPlan(publish){
  const organiserInformation=contactFromForm();
  if(!completeContact(organiserInformation))throw Error('Complete Organiser Sign-in before planning the event.');
  const values=new FormData(form);
  const name=values.get('title').trim();
  if(!name)throw Error('Enter an event name to save this draft.');
  const course=values.get('course'),format=values.get('format'),timeZone=values.get('timeZone').trim();
  if(!course)throw Error('Select an approved course to save this draft.');
  if(publish){
    if(!divisions.length)throw Error('Choose a play-off structure and add a draw.');
    if(format==='scratch'&&divisions.some(division=>division.category==='women'&&division.seeds.length!==8))
      throw Error('Set women’s championship draws to Round of 8 before publishing.');
    if(values.get('structure')==='both'&&new Set(divisions.map(division=>division.category)).size!==2)
      throw Error('Add both a men’s and a women’s draw for a combined event.');
    if(format==='handicapped'&&(divisions.length!==1||!handicapPlayoffSizes.includes(divisions[0].seeds.length)||
      divisions[0].category==='women'&&divisions[0].seeds.length!==8))
      throw Error('Use one handicap draw with 8 or 16 men or eight women.');
    try{new Intl.DateTimeFormat('en-AU',{timeZone});}
    catch{throw Error('Select a valid venue time zone.');}
    previewTeeSchedule();
  }
  function participant(fields,label){
    const name=fields.player.value.trim(),email=fields.email.value.trim(),score=fields.score.value.trim();
    const player=resolveParticipant(name,email);
    const participantKey=JSON.stringify([playerNameKey(name),emailKey(email)]);
    let id=player?.id;
    if(!id&&name){
      id=eventParticipantIds.get(participantKey)||crypto.randomUUID();
      eventParticipantIds.set(participantKey,id);
    }
    if(!publish)return {id,name,email,score,playingHcp:fields.handicap.value,...(id&&!player?{eventPlayer:true}:{})};
    if(!name||name.length>100)throw Error('Enter a name for each '+label+' (up to 100 characters).');
    if(email&&!emailLooksValid(email))throw Error('Check the email address for '+name+'.');
    return {id,name:player?.name||name,email,score,...(!player?{eventPlayer:true}:{}),
      ...(format==='handicapped'?{playingHcp:parseQualifyingPlayingHandicap(fields.handicap.value)}:{})};
  }

  const specs=divisions.map(d=>({
    category:d.category,name:d.name.value.trim(),tee:d.tee.value,finalHoles:Number(d.finalHoles.value),
    rounds:d.rounds.map(r=>({date:r.date.value,time:r.time.value})),
    seeds:d.seeds.map(seed=>participant(seed,'qualifier')),
    reserves:d.reserves.filter(reserve=>!publish||reserve.player.value||reserve.email.value||reserve.handicap.value)
      .map(reserve=>participant(reserve,'reserve')),
    ...(!publish&&d.pasteText.value?{pasteText:d.pasteText.value}:{})
  }));
  const confirmed=specs.flatMap(d=>d.seeds.map(seed=>seed.id)).filter(Boolean);
  if(publish){
    const listed=specs.flatMap(d=>[...d.seeds,...d.reserves]);
    const addresses=listed.map(p=>emailKey(p.email)).filter(Boolean);
    if(new Set(addresses).size!==addresses.length)
      throw Error('Each email address can hold only one qualifier or reserve place.');
    if(new Set(listed.map(p=>p.id)).size!==listed.length)throw Error('Choose a separate group player for each place.');
    const duplicate=window.GolfMatchplay.duplicatePlayerName(listed);
    if(duplicate)throw Error('Middle initial needed. Use distinct display names for '+duplicate+' in this event.');
    if(confirmed.length>96)throw Error('The championship draw supports up to 96 qualifiers in total.');
    if(confirmed.length>group.golfer_count)throw Error('This draw exceeds the group’s approved player limit.');
  }
  const date=specs.map(d=>d.rounds[d.seeds.length===8?1:0].date).filter(Boolean).sort()[0]||'';
  const fieldSize=specs.reduce((size,division)=>size+division.seeds.length,0);
  const tvMessages=Object.fromEntries(['opening','closing'].map(key=>[key,{
    enabled:form.elements[key+'Enabled'].value==='yes',
    text:form.elements[key+'Text'].value.trim()
  }]));
  const {ids,order}=teeOrder();
  const manualOrder=format==='scratch'&&customTeeOrder?{teeOrder:order.map(division=>ids[divisions.indexOf(division)])}:{};
  if(publish&&form.elements.organiserEmail.validity.typeMismatch)throw Error('Enter a valid organiser email address.');
  return {name,eventType:'matchplay',date,timeZone,days:4,fieldSize,organiserInformation,
    course1:course,course2:course,course3:course,course4:course,confirmed:[...new Set(confirmed)],competitions:[],
    matchplaySetup:{format,structure:values.get('structure'),...(format==='handicapped'?{singleHandicapPlayoff:true}:{}),timeZone,teeScheduling:'grouped',sharedRoundDates:true,...(separateCategoryDates()?{separateCategoryDates:true}:{}),tvMessages,...manualOrder,groupOneTimesByCategory:categoryTeeTimes,roundTimingByCategory:roundTimings,roundTiming:roundTimings.shared,interval:Number(values.get('interval')),divisions:specs}};
}
async function saveDraft(publish){
  const plan=pendingPlan(publish);
  // The event list requires a date and positive field size even while setup is incomplete.
  const event_date=plan.date||existing?.event_date||
    new Intl.DateTimeFormat('sv-SE',{timeZone:plan.timeZone,year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
  const field_size=Math.max(8,Math.min(96,group.golfer_count,plan.fieldSize));
  if(!existing){
    const id=await api.createMatchplayEvent(groupId,plan.name,event_date,field_size,plan.course1);
    existing={id,revision:1,event_date};
    setQuery({event:id});
  }
  const planning_data=draftPayload(existing.planning_data,plan,courses);
  const revision=await api.saveEvent({...existing,name:plan.name,event_date,field_size,planning_data});
  existing={...existing,revision,event_date,planning_data};
  if(!publish){draftFeedback('Match Play draft saved.');return;}
  publication=await request({action:'publish',draftId:existing.id,revision});
  let contactSaved=true;
  if(Object.values(plan.organiserInformation).some(Boolean)){
    try{
      await request({action:'sender_contact',eventId:publication.eventId,command:{organiser:plan.organiserInformation}});
    }catch{contactSaved=false;}
  }
  try{
    await showPublication(plan.name);
    if(!contactSaved)feedback('Match Play published. Save the organiser’s contact details in Player invitations and connections.');
  }catch{
    feedback('Match Play published. Reload this event to reopen the draw and invitations.',true);
  }
}

async function refreshConnections(){
  rosterRows=await request({action:'roster',eventId:publication.eventId});
  renderRoster();
  renderReleaseTargets();
}
async function roster(){
  await refreshConnections();
  senderReview=await request({action:'sender_contact',eventId:publication.eventId});
  renderInvitationReview();
}
function renderReleaseTargets(){
  const selector=$('ReleaseTarget'),selected=selector.value;
  selector.replaceChildren(new Option('Choose phones to release',''));
  releaseTargets.clear();
  const add=(host,key,label,rows)=>{
    if(!rows.length)return;
    host.append(new Option(label,key));
    releaseTargets.set(key,{label,ids:rows.map(row=>row.playerId)});
  };
  if(publication.playerCode)add(selector,'all','Release All',rosterRows);
  if(format==='scratch'&&publication.playerCode){
    for(const category of ['men','women']){
      const groups=new Map();
      for(const row of rosterRows){
        const position=rosterPositions.get(row.playerId);
        if(position?.category!==category)continue;
        if(!groups.has(position.divisionIndex))groups.set(position.divisionIndex,[]);
        groups.get(position.divisionIndex).push(row);
      }
      const host=document.createElement('optgroup');
      host.label='Release Division · '+categoryName(category);
      for(const [index,rows] of [...groups].sort(([a],[b])=>a-b))
        add(host,'division-'+index,rows[0].division,rows);
      if(host.children.length)selector.append(host);
    }
  }
  const host=document.createElement('optgroup');
  host.label='Individual players';
  for(const row of [...rosterRows].sort((a,b)=>a.name.localeCompare(b.name,'en-AU'))){
    const label=row.name+(format==='scratch'?' · '+row.division:'');
    add(host,row.playerId,label,[row]);
  }
  if(host.children.length)selector.append(host);
  if(releaseTargets.has(selected))selector.value=selected;
  $('ReleaseSubmit').disabled=!releaseTargets.has(selector.value);
}
$('ReleaseTarget').onchange=()=>{
  $('ReleaseSubmit').disabled=!releaseTargets.has($('ReleaseTarget').value);
};
$('ReleasePhones').onsubmit=event=>{
  event.preventDefault();
  void ui(async()=>{
    const key=$('ReleaseTarget').value,target=releaseTargets.get(key);
    if(!target)return;
    const scope=key==='all'?'all players in this event':target.label;
    if(!confirm((publication.playerCode?'Release phone access for ':'Disconnect and replace the personal code for ')+scope+'?'))return;
    const body={action:'release',eventId:publication.eventId};
    if(publication.playerCode)body.command={playerIds:target.ids};
    else body.playerId=target.ids[0];
    const result=await request(body);
    if(!result)throw Error('The phone could not be released. Refresh players and try again.');
    $('ReleaseTarget').value='';
    $('ReleaseSubmit').disabled=true;
    showStatus('ReleaseStatus',publication.playerCode
      ?(result.released===0?'No phones were connected for this selection.':result.released+' '+(result.released===1?'phone released.':'phones released.')+' Players can rejoin with the same code.')
      :'Phone released. The replacement personal code is in Player invitations and connections.');
    if(publication.playerCode)await refreshConnections();
    else await roster();
  },(message,error)=>showStatus('ReleaseStatus',message,error));
};
function renderInvitationReview(){
  const rows=rosterRows,pending=rows.filter(row=>row.mail!=='sent'&&emailLooksValid(row.email));
  const missing=rows.filter(row=>!emailLooksValid(row.email)).length;
  $('EmailSummary').textContent=rows.length+' players · '+rows.filter(row=>row.mail==='sent').length+' sent to provider · '+pending.length+' pending · '+missing+' need email';
  $('Send').disabled=!pending.length||!senderReview.ready||!!senderReview.pendingPlayerId;
  $('Send').textContent=senderReview.pending&&!senderReview.pendingPlayerId?'Check and retry invitation send':'Send All Player Invitations';
  $('SenderRole').value=senderReview.role;
  $('SenderRole').disabled=!!senderReview.pending;
  const contact=$('OrganiserContact');
  for (const field of ['name','phone','email']) contact.elements[field].value=senderReview.organiser[field]||'';
  contact.querySelector('button').disabled=!!senderReview.pending;
  $('SenderSummary').textContent=senderReview.ready?'Replies go to '+(senderReview.sender.preferred||senderReview.sender.replyTo||senderReview.sender.from||'the verified sender')+'.':
    senderReview.role==='organiser'?'Add the organiser’s email to send invitations.':'Add a course email or choose The Organiser.';
  const selector=$('PreviewPlayer'),selected=selector.value;
  const edit=$('EditEmail'),editor=$('EditEmailForm'),status=$('EditEmailStatus');
  const setEditorOpen=open=>{
    editor.hidden=!open;
    edit.setAttribute('aria-expanded',String(open));
  };
  const reportEdit=(message,error)=>{
    status.textContent=message;
    status.toggleAttribute('data-error',!!error);
  };
  $('CancelEditEmail').onclick=()=>{setEditorOpen(false);reportEdit('');edit.focus();};
  selector.replaceChildren(...rows.map(row=>new Option(row.name,row.playerId)));
  if(rows.some(row=>row.playerId===selected))selector.value=selected;
  selector.onchange=()=>{
    const row=rows.find(item=>item.playerId===selector.value);
    setEditorOpen(false);
    reportEdit('');
    edit.hidden=!row||publication.archived||!['ready','failed'].includes(row.mail);
    const sendSelected=$('SendSelected');
    const retrySelected=!!row&&senderReview.pendingPlayerId===row.playerId;
    sendSelected.disabled=!row||publication.archived||!senderReview.ready||!emailLooksValid(row.email)||
      /\.invalid$/i.test(row.email)||(senderReview.pending&&!retrySelected);
    sendSelected.textContent=retrySelected?'Check and Retry Selected Invitation':
      row?.mail==='sent'?'Resend Selected Invitation':'Send Selected Invitation';
    sendSelected.onclick=()=>ui(async()=>{
      if(!confirm(sendSelected.textContent+' for '+row.name+' at '+row.email+'?'))return;
      let result;
      try{
        result=await request({action:'send_invites',eventId:publication.eventId,command:{
          playerId:row.playerId,email:row.email,senderConfirmed:senderReview.sender
        }});
      }finally{await roster();}
      reportEdit(result.sent
        ?'Resend accepted the invitation to '+row.email+'.'
        :'The invitation was already submitted recently. Check the recipient’s inbox or try again in a moment.');
    },reportEdit);
    edit.onclick=()=>{
      editor.elements.email.value=row.email||'';
      setEditorOpen(true);
      reportEdit('');
      editor.elements.email.focus();
    };
    editor.onsubmit=event=>{
      event.preventDefault();
      return ui(async()=>{
        const email=editor.elements.email.value.trim();
        if(!emailLooksValid(email))throw Error('Enter a valid email address.');
        try{
          await request({action:'player_email',eventId:publication.eventId,command:{playerId:row.playerId,email}});
        }catch(error){
          if(error.code==='email_changed')throw Error('This invitation changed or has already been sent. Refresh players before editing.');
          throw error;
        }
        setEditorOpen(false);
        await roster();
        reportEdit('Email address saved for '+row.name+'.');
      },reportEdit);
    };
    const {from,replyTo}=senderReview.sender;
    $('EmailPreviewHeaders').textContent=row?[
      'To: '+row.email,'From: '+(from||'Verified sender required for live email'),
      ...(replyTo?['Reply-To: '+replyTo]:[])
    ].join('\n'):'';
    $('EmailPreview').hidden=!row;
    $('EmailPreview').srcdoc=row?invitationHtml({
      ...senderReview.sender,...row,intro:senderReview.intro,title:$('PublishedName').textContent,
      code:publication.playerCode||row.code,format,entryUrl:new URL('matchplay.html',location.href).href
    }):'';
  };
  selector.onchange();
}
async function updateSender(command){
  $('Send').disabled=true;
  $('SendSelected').disabled=true;
  $('SenderRole').disabled=true;
  $('OrganiserContact').querySelector('button').disabled=true;
  try {
    senderReview=await request({action:'sender_contact',eventId:publication.eventId,command});
  } finally { if(senderReview)renderInvitationReview(); }
}
function renderRoster(){
  const category=$('RosterCategory').value;
  const order=$('RosterOrder').value;
  const labels={ready:'Ready',sending:'Awaiting confirmation',sent:'Sent to provider',failed:'Failed'};
  const surname=row=>row.name.trim().split(/\s+/).at(-1);
  const byName=(a,b)=>surname(a).localeCompare(surname(b),'en-AU')||a.name.localeCompare(b.name,'en-AU');
  const byDivision=(a,b)=>a.divisionIndex-b.divisionIndex||a.division.localeCompare(b.division,'en-AU');
  const rows=rosterRows.map(row=>({...row,divisionIndex:Number.MAX_SAFE_INTEGER,seed:Number.MAX_SAFE_INTEGER,...rosterPositions.get(row.playerId)}))
    .filter(row=>!category||row.category===category)
    .sort((a,b)=>order==='surname'?byName(a,b):order==='seed'?a.seed-b.seed||byDivision(a,b)||byName(a,b):
      byDivision(a,b)||a.seed-b.seed||byName(a,b));
  $('Roster').replaceChildren(...rows.map(row=>{
    const item=document.createElement('li');
    if(format==='scratch'&&order==='division'&&row.category==='men'&&[2,4].includes(row.gradeNumber))
      item.classList.add('ges-matchplay-roster-division');
    const text=document.createElement('span');
    const name=document.createElement('strong');
    name.textContent=row.name;
    const context=document.createElement('span');
    context.className='ges-matchplay-roster-context';
    const seed=row.seed===Number.MAX_SAFE_INTEGER?'':' · Seed '+row.seed;
    context.textContent=` · ${row.division}${seed} · ${row.email||'Email to add'} · ${row.email?labels[row.mail]:'Invitation pending address'}${row.joined?' · Joined':''}`;
    text.append(name,context);
    const button=Object.assign(document.createElement('button'),{type:'button',className:'soft',textContent:publication.playerCode?'Release Phone':'Reissue code',disabled:publication.playerCode?!row.joined:row.mail==='sending'});
    button.onclick=()=>ui(async()=>{
      if(!confirm(publication.playerCode?'Release the phone for '+row.name+'?':'Replace the personal code and disconnect the phone for '+row.name+'?'))return;
      if(!await request({action:'release',eventId:publication.eventId,playerId:row.playerId}))
        throw Error('This invitation could not be reissued. Refresh the list and try again.');
      await roster();
    });
    item.append(text,button);
    if(!row.email&&!publication.archived){
      const email=input('','email');
      email.maxLength=254;
      const add=Object.assign(document.createElement('button'),{type:'button',className:'soft',textContent:'Save email'});
      add.onclick=()=>ui(async()=>{
        if(!emailLooksValid(email.value.trim()))throw Error('Enter a valid email address.');
        await request({action:'player_email',eventId:publication.eventId,command:{playerId:row.playerId,email:email.value.trim()}});
        await roster();
      });
      item.append(labelled('Email for '+row.name,email),add);
    }
    return item;
  }));
}
function renderTeeEditor(board){
  const host=$('TeeEditor');
  host.replaceChildren();
  const entries=Object.entries(board.draws);
  if(publication.archived||entries.some(([,draw])=>!draw.state.config.teeSchedule))return;
  const toggle=Object.assign(document.createElement('button'),{
    type:'button',className:'soft',textContent:'Edit Published Dates and Tee Times'
  });
  const form=Object.assign(document.createElement('form'),{
    id:'gesMatchplayPublishedSchedule',className:'ges-matchplay-published-schedule',hidden:true
  });
  toggle.setAttribute('aria-controls',form.id);
  toggle.setAttribute('aria-expanded','false');
  toggle.onclick=()=>{
    form.hidden=!form.hidden;
    toggle.setAttribute('aria-expanded',String(!form.hidden));
  };
  const fields=[], dates=[];
  const dateControls=new Map();
  const separate=entries.every(([,draw])=>draw.state.config.teeSchedule.separateCategoryDates);
  for(const [round,name] of roundNames.entries()){
    const eligible=entries.filter(([,draw])=>round>=window.GolfMatchplay.firstRound(draw.state));
    const categories=separate&&round<3?['men','women']:[undefined];
    for(const category of categories){
      const path=category?eligible.filter(([,draw])=>draw.state.config.grade.category===category):eligible;
      if(!path.length)continue;
      const [gradeId,lead]=path.find(([id])=>id==='men-1')||path[0];
      const date=lead.state.config.dates[round];
      const field=input('','date',date);
      dates.push({field,round,date,category});
      const label=category?categoryName(category)+' '+name:separate?'Shared final':name;
      field.setAttribute('aria-label',label+' new playing date');
      dateControls.set(gradeId+':'+round,{field,date});
    }
  }
  const teeSection=document.createElement('section'), headings=document.createElement('div');
  const teeTitle=document.createElement('h3'), dateTitle=document.createElement('h3');
  headings.className='ges-matchplay-published-headings';
  teeTitle.textContent='Change Tee Times';
  dateTitle.textContent='Change Playing Dates';
  headings.append(teeTitle,dateTitle);
  teeSection.append(headings);
  for(const [gradeId,{state}] of entries){
    const division=document.createElement('div');
    if(entries.length>1){
      const heading=document.createElement('h4');
      heading.textContent=state.config.division;
      division.append(heading);
    }
    for(let round=window.GolfMatchplay.firstRound(state);round<4;round++){
      const time=state.config.teeSchedule.anchors[round]||'';
      const field=teeTimeSelect(time);
      const roundName=roundNames[round];
      field.setAttribute('aria-label',roundName+' new tee time'+(entries.length>1?' for '+state.config.division:''));
      fields.push({field,gradeId,round,time});
      const row=document.createElement('div');
      row.className='ges-matchplay-published-round';
      const roundLabel=document.createElement('strong');
      roundLabel.textContent=roundName;
      const timeCell=document.createElement('div');
      timeCell.className='ges-matchplay-published-change';
      const scheduled=document.createElement('span');
      scheduled.textContent='From '+state.config.times[round];
      timeCell.append(scheduled,labelled('To',field));
      row.append(roundLabel,timeCell);
      const dateControl=dateControls.get(gradeId+':'+round);
      if(dateControl){
        const dateCell=document.createElement('div'), currentDate=document.createElement('span');
        dateCell.className='ges-matchplay-published-change';
        currentDate.textContent='From '+dateControl.date.split('-').reverse().join('/');
        dateCell.append(currentDate,labelled('To',dateControl.field));
        row.append(dateCell);
      }
      division.append(row);
    }
    teeSection.append(division);
  }
  form.append(teeSection);
  const help=document.createElement('p');
  help.textContent=separate
    ? 'Earlier dates apply to the men’s or women’s draws. The final date applies to both. Tell affected players if their schedule changes.'
    : 'Changing a date updates that round for every division. Tell affected players if their schedule changes.';
  form.append(help,Object.assign(document.createElement('button'),{type:'submit',textContent:'Save schedule',className:'primary'}));
  form.onsubmit=event=>{
    event.preventDefault();
    void ui(async()=>{
      const edits=fields.filter(row=>row.field.value!==row.time)
        .map(row=>({gradeId:row.gradeId,round:row.round,time:row.field.value}));
      const dateEdits=dates.filter(row=>row.field.value!==row.date)
        .map(row=>({round:row.round,date:row.field.value,category:row.category}));
      if(!edits.length&&!dateEdits.length)return;
      const revisions=Object.fromEntries(entries.map(([id,draw])=>[id,draw.revision]));
      await request({action:'reschedule_tees',eventId:publication.eventId,command:{edits,dateEdits,revisions}});
      await showPublication(board.name);
      feedback('Published schedule updated.');
    });
  };
  host.append(toggle,form);
}
async function showPublication(name){
  form.hidden=true;
  $('Published').hidden=false;
  $('PublishedName').textContent=name;
  const codes=$('PublishedCode');
  if(publication.archived){
    codes.textContent='This Event has been completed and the full draw and results for all matches are shown below.';
  }else{
    const spectatorCode=Object.assign(document.createElement('strong'),{textContent:publication.code});
    codes.replaceChildren('Spectator code ',spectatorCode);
    if(publication.playerCode){
      const playerCode=Object.assign(document.createElement('strong'),{textContent:publication.playerCode});
      codes.append(' · Player code ',playerCode);
    }
  }
  for(const id of ['PlayerEntry','PlayerLink','CopyLink','OpeningDivision','Open','Close','Attached','ReleasePhones'])$(id).hidden=publication.archived;
  $('ReplacePlayer').hidden=publication.archived;
  $('ReplacePlayer').setAttribute('aria-expanded','false');
  $('Replacement').hidden=true;
  $('ExitEvent').hidden=!publication.archived;
  $('PlayerLink').href=new URL('matchplay.html?watch='+encodeURIComponent(publication.code),location.href).href;
  const board=await mount(publication.eventId);
  format=board.plan.format;
  rosterPositions.clear();
  board.plan.grades.forEach(({id,category,number},divisionIndex)=>{
    board.draws[id]?.state.seats.forEach((playerId,index)=>{
      if(playerId)rosterPositions.set(playerId,{category,gradeNumber:number,divisionIndex,seed:index+1});
    });
  });
  renderTeeEditor(board);
  $('OpeningDivision').hidden=publication.archived||format!=='scratch';
  options($('OpenRound'),'Select division',board.plan.grades);
  if(board.plan.grades.length===1)$('OpenRound').value=board.plan.grades[0].id;
  if(!publication.archived)await roster();
}
$('ReplacePlayer').onclick=()=>{
  const panel=$('Replacement'),toggle=$('ReplacePlayer');
  panel.hidden=!panel.hidden;
  toggle.setAttribute('aria-expanded',String(!panel.hidden));
  if(panel.hidden)return;
  const editor=$('ReplacementForm'),outgoing=$('OutgoingPlayer'),reserve=$('ReplacementPlayer'),apply=$('ConfirmReplacement');
  const report=(message,error)=>showStatus('ReplacementStatus',message,error);
  editor.hidden=true;
  return ui(async()=>{
    const divisions=await request({action:'replace_player',eventId:publication.eventId});
    const choices=divisions.filter(division=>division.reserves.length);
    if(!choices.length){
      report(divisions.length?'No reserves are available in the divisions still open for replacement.':'Player replacements are closed once scoring opens.');
      return;
    }
    options(outgoing,'Select a player',choices.flatMap(division=>division.players.map(player=>({
      id:player.id,name:player.name+' · Seed '+player.seed+(choices.length>1?' · '+division.name:'')
    }))));
    outgoing.onchange=()=>{
      const division=choices.find(item=>item.players.some(player=>player.id===outgoing.value));
      const replacement=division?.reserves[0];
      reserve.hidden=!replacement;
      reserve.textContent=replacement?'Replaced by '+replacement.name:'';
      apply.disabled=!replacement;
    };
    outgoing.onchange();
    editor.hidden=false;
    outgoing.focus();
    editor.onsubmit=event=>{
      event.preventDefault();
      return ui(async()=>{
        const division=choices.find(item=>item.players.some(player=>player.id===outgoing.value));
        const player=division?.players.find(item=>item.id===outgoing.value);
        const replacement=division?.reserves[0];
        if(!player||!replacement)throw Error('Choose the player who withdrew.');
        if(!confirm('Replace '+player.name+' with '+replacement.name+' in seed '+player.seed+'?'))return;
        const saved=await request({action:'replace_player',eventId:publication.eventId,command:{
          outgoing:player.id,reserve:replacement.id
        }});
        await showPublication($('PublishedName').textContent);
        panel.hidden=false;
        toggle.setAttribute('aria-expanded','true');
        editor.hidden=true;
        report(saved.name+' now has seed '+saved.seed+'. Open Player invitations and connections to send their invitation.');
      },report);
    };
  },report);
};
async function organiser(){
  $('Back').href='groups.html?group='+encodeURIComponent(groupId);
  $('Back').textContent='Return to Home Page';
  $('Back').classList.add('soft','ges-matchplay-home-button');
  group=(await api.groups()).find(row=>row.id===groupId);
  if(!group?.enabled||group.archived_at||group.setup_status!=='active'||group.golfer_count<8)
    throw Error('Sign in through Group Event Planning with approved organiser access.');
  if(params.has('event')){
    existing=(await api.events(group.id)).find(row=>row.id===params.get('event'));
    if(!existing)throw Error('That event is unavailable in this group.');
    if(existing.planning_data?.event&&existing.planning_data.event.eventType!=='matchplay')
      throw Error('Open this event from its usual event planner.');
    ({publication}=await request({action:'publication',draftId:existing.id}));
    if(publication){await showPublication(existing.name);return;}
    if(existing.status==='archived')throw Error('Restore this draft from Group Event Planning to continue.');
  }
  const [roster,requests,library]=await Promise.all([api.players(group.id),api.courseRequests(group.id),api.courses()]);
  const active=roster.filter(row=>row.active);
  const counts=new Map();
  for(const p of active)counts.set(p.name,(counts.get(p.name)||0)+1);
  players=active.map(p=>({...p,label:window.GES_MATCHPLAY_SAMPLE_ROSTER||counts.get(p.name)===1?p.name:p.name+' ('+p.id.slice(-6)+')'}));
  courses=requestedCourseRows(requests,library).filter(row=>row.planningReady);
  if(!courses.length)throw Error('Confirm an approved course before setting up Match Play.');
  try{
    savedOrganisers=await organiserDirectory('list');
  }catch{
    showStatus('DetailsStatus','Saved organiser details could not be loaded.',true);
  }
  setupForm();
}
function showJoinForm(focus=false){
  connected?.stop();
  connected=null;
  entry=null;
  setQuery({event:null,role:null,join:null,watch:null,lookup:null});
  $('Board').replaceChildren();
  $('Compare').hidden=true;
  $('MyScorecard').hidden=true;
  $('Lookup').hidden=true;
  $('Invitation').hidden=true;
  joinForm.hidden=false;
  $('Resume').hidden=focus||!savedPlayerEvent();
  if(focus){
    feedback('Enter your Player code to reconnect to your scorecard.');
    joinForm.elements.code.focus();
  }
}
function savedPlayerEvent(){
  try{
    const last=JSON.parse(localStorage.getItem('gesMatchplayLastView'));
    const eventId=localStorage.getItem('gesMatchplayLastPlayer')||(last?.role==='player'?last.eventId:null);
    if(eventId&&localStorage.getItem(tokenKey(eventId,'player')))return eventId;
  }catch(_){}
  return null;
}
async function resumeEntry(eventId,role){
  const token=localStorage.getItem(tokenKey(eventId,role));
  if(token){
    entry={token,eventId,role};
    try{
      await mount(eventId,role);
      setQuery({event:eventId,role,join:null,watch:null});
      return;
    }catch(error){
      if(!['forbidden','unauthenticated','not_found'].includes(error.code))throw error;
    }
  }
  showJoinForm(true);
}
async function redeem(found,code,playerId){
  const key=tokenKey(found.eventId,found.role);
  const result=await request({action:'redeem',code,...(playerId?{playerId}:{})},localStorage.getItem(key));
  if(!result?.token)throw Error(found.role==='player'
    ?'This player may already be connected in another browser. Reopen the original browser or ask the organiser to release the scorecard.'
    :'This Spectator code is unavailable. Check it and try again.');
  localStorage.setItem(key,result.token);
  entry=result;
  if(result.role==='player')localStorage.setItem('gesMatchplayLastPlayer',result.eventId);
  const {eventId,role}=result;
  const name=result.name||found.name||'Match Play';
  localStorage.setItem('gesMatchplayLastView',JSON.stringify({eventId,role,name}));
  try{
    const saved=JSON.parse(localStorage.getItem('gesMatchplaySavedNames')||'{}');
    saved[eventId+':'+role]=name;
    localStorage.setItem('gesMatchplaySavedNames',JSON.stringify(saved));
  }catch{/* A saved entry still works without its display name. */}
  setQuery({event:result.eventId,role:result.role,join:null,watch:null});
  await mount(result.eventId,result.role);
}
async function findInvitation(){
  const code=joinForm.elements.code.value.trim().toUpperCase();
  $('Invitation').hidden=true;
  const found=await request({action:'inspect_code',code},null);
  if(!found)throw Error('This code is unavailable. Check it and try again.');
  if(found.role==='spectator'){await redeem(found,code);return;}
  $('InvitationName').textContent=found.name;
  const shared=Array.isArray(found.players);
  $('Qualifier').textContent=shared?'':found.player+' · '+found.division;
  const division=$('JoinDivision'),player=$('JoinName'),button=$('JoinPlayer');
  const chooseDivision=shared&&found.format==='scratch';
  division.parentElement.hidden=!chooseDivision;
  player.parentElement.hidden=!shared;
  button.disabled=shared;
  if(shared){
    const grades=[...new Map(found.players.map(row=>[row.gradeId,{id:row.gradeId,name:row.division}])).values()];
    options(division,'Select Division',grades);
    division.value='';
    const showNames=()=>{
      options(player,'Select your name',found.players.filter(row=>!chooseDivision||row.gradeId===division.value));
      player.disabled=chooseDivision&&!division.value;
      player.value='';
      button.disabled=true;
    };
    division.onchange=showNames;
    player.onchange=()=>{button.disabled=!player.value;};
    showNames();
  }
  button.onclick=()=>ui(()=>redeem(found,code,shared?player.value:null));
  $('Invitation').hidden=false;
}
async function loadLookup(){
  const code=$('LookupCode').value.trim().toUpperCase();
  if(!/^[0-9A-Z]{6}$/.test(code))throw Error('Enter the event’s public spectator code.');
  const result=await request({action:'redeem',code},null);
  if(result?.role!=='spectator')throw Error('Enter the event’s public spectator code.');
  const board=await request({action:'board',eventId:result.eventId},result.token);
  if(board.plan.format!=='scratch'||board.plan.grades.length<2)
    throw Error('Enter the Player code from your invitation to open your scorecard.');
  showEventMascots(board.plan.categories);
  lookupDraws=board.draws;
  options($('FindDivision'),'Select Division',board.plan.grades);
  $('FindDivision').onchange();
  $('LookupSelectors').hidden=false;
}

for(const [button,details] of [['DatesDone','RoundDates'],['GroupOneDone','GroupOneTees']]){
  $(button).onclick=()=>{
    const dropdown=$(details);
    dropdown.open=false;
    dropdown.querySelector('summary').focus();
  };
}
form.addEventListener('change',event=>{
  if(event.target instanceof HTMLSelectElement)$('TeePreview').replaceChildren();
});
$('PreviewTees').onclick=()=>ui(showTeePreview);
$('ResetOrder').onclick=()=>{
  customTeeOrder=null;
  renderTeeOrder();
  refreshSchedule();
  $('TeeOrder').querySelector('summary').focus();
  $('TeePreview').replaceChildren();
};
$('OrderDone').onclick=()=>{
  $('TeeOrder').open=false;
  $('TeeOrder').querySelector('summary').focus();
};
form.onsubmit=event=>{
  event.preventDefault();
  const publish=event.submitter?.value==='publish';
  draftFeedback('');
  ui(()=>saveDraft(publish),publish?feedback:draftFeedback);
};
form.elements.course.onchange=()=>{
  const zone=selectedCourseZone();
  if(zone)form.elements.timeZone.value=zone;
  draftDivisions.forEach(updateTees);
  refreshSchedule();
};
form.elements.format.onchange=()=>{
  const format=form.elements.format.value;
  const previous=format==='scratch'?'handicapped':'scratch';
  for(const {category,order,name,updatePasteFormat} of draftDivisions){
    if(name.value===defaultDivisionName(category,order,previous))
      name.value=defaultDivisionName(category,order,format);
    updatePasteFormat();
  }
  loadingDivisions=true;
  draftDivisions.forEach(division=>division.updateDrawSize());
  loadingDivisions=false;
  selectStructure();
};
const contactStatus=(message,error)=>showStatus('DetailsStatus',message,error);
$('OrganiserName').onclick=()=>showOrganiserChoices(true);
$('ToggleOrganisers').onclick=()=>{
  const open=$('OrganiserChoices').hidden;
  showOrganiserChoices(open);
  if(open)$('OrganiserChoices').firstElementChild?.focus();
};
$('OrganiserNameControl').onfocusout=event=>{
  if(!$('OrganiserNameControl').contains(event.relatedTarget))showOrganiserChoices(false);
};
$('OrganiserNameControl').onkeydown=event=>{
  if(event.key==='Escape'&&!$('OrganiserChoices').hidden){
    showOrganiserChoices(false);
    $('OrganiserName').focus();
  }else if(event.key==='ArrowDown'&&event.target===$('OrganiserName')){
    event.preventDefault();
    showOrganiserChoices(true);
    $('OrganiserChoices').firstElementChild?.focus();
  }else if(event.key==='Enter'&&event.target===$('OrganiserName')){
    event.preventDefault();
    showOrganiserChoices(false);
  }
};
$('OrganiserName').oninput=()=>{
  showOrganiserChoices(false);
  refreshPlanning();
};
form.elements.organiserPhone.oninput=event=>{
  const field=event.currentTarget;
  const formatted=formatOrganiserPhone(field.value);
  if(field.selectionStart===field.value.length&&formatted!==field.value.trim())field.value=formatted;
  refreshPlanning();
};
form.elements.organiserPhone.onblur=event=>{
  const field=event.currentTarget;
  field.value=formatOrganiserPhone(field.value);
};
form.elements.organiserEmail.oninput=refreshPlanning;
$('SaveDetails').onclick=()=>ui(async()=>{
  const details=contactFromForm();
  if(!completeContact(details))throw Error('Enter a name, phone number and valid email address.');
  const saved=await organiserDirectory('save',selectedContact()?.id??null,details);
  savedOrganisers=[...savedOrganisers.filter(contact=>contact.id!==saved.id),saved];
  selectedOrganiserId=saved.id;
  setContactFields(saved);
  renderOrganiserChoices();
  contactStatus('Details saved. Select this organiser by name for future events.');
},contactStatus);
$('DeleteDetails').onclick=()=>ui(async()=>{
  const selected=selectedContact();
  if(!selected||!confirm('Delete '+selected.name+' from the club’s saved organisers?'))return;
  await organiserDirectory('delete',selected.id);
  savedOrganisers=savedOrganisers.filter(contact=>contact.id!==selected.id);
  selectedOrganiserId=null;
  renderOrganiserChoices();
  setContactFields(null);
  contactStatus('Saved organiser deleted.');
},contactStatus);
$('GoMen').onclick=()=>goToDraw('men');
$('GoWomen').onclick=()=>goToDraw('women');
form.elements.structure.onchange=()=>selectStructure({addDraws:true});
form.elements.dateMode.onchange=refreshSchedule;
form.elements.interval.onchange=refreshSchedule;
form.elements.timeZone.onchange=refreshSchedule;
$('AddMen').onclick=()=>addDivision('men');
$('AddWomen').onclick=()=>addDivision('women');
joinForm.onsubmit=event=>{event.preventDefault();ui(findInvitation);};
$('ClearPlayers').onclick=()=>{
  if(!confirm('Clear all qualifiers, reserves and pasted lists from this draft?'))return;
  for(const division of draftDivisions)division.clearPlayers();
  eventParticipantIds.clear();refreshNameWarnings();
  draftFeedback('Player list cleared. Save Draft to keep this change.');
};
joinForm.elements.code.oninput=()=>{$('Invitation').hidden=true;};
$('MyScorecard').onclick=()=>connected?.openScorecard();
$('Resume').onclick=()=>ui(async()=>{
  const eventId=savedPlayerEvent();
  if(eventId)await resumeEntry(eventId,'player');
});
$('LoadDivisions').onclick=()=>ui(loadLookup);
$('FindDivision').onchange=()=>{
  const division=lookupDraws[$('FindDivision').value];
  options($('FindPlayer'),'Select Player Name',division?.state.players||[]);
  $('LookupResult').textContent='';
};
$('FindPlayer').onchange=()=>{
  $('LookupResult').textContent=$('FindPlayer').value?'Enter the Player code in your qualification email to open your scorecard.':'';
};
$('Compare').onclick=()=>ui(()=>connected.compare(window.confirm.bind(window)));
$('CopyLink').onclick=()=>ui(async()=>{
  await navigator.clipboard.writeText($('PlayerLink').href);
  feedback('Spectator link copied.');
});
$('RefreshRoster').onclick=()=>ui(roster);
$('RosterCategory').onchange=renderRoster;
$('RosterOrder').onchange=renderRoster;
$('SenderRole').onchange=()=>ui(()=>updateSender({sender:$('SenderRole').value}));
$('OrganiserContact').onsubmit=event=>{
  event.preventDefault();
  const values=new FormData(event.currentTarget);
  return ui(()=>updateSender({organiser:{name:values.get('name'),phone:values.get('phone'),email:values.get('email')}}));
};
$('Send').onclick=()=>ui(async()=>{
  if(!confirm('Send the prepared personal invitations to the pending recipients?'))return;
  try{
    const result=await request({action:'send_invites',eventId:publication.eventId,command:{senderConfirmed:senderReview.sender}});
    feedback(result.sent+' invitations accepted by the email provider.');
  }catch(error){
    await roster();
    throw error;
  }
  await roster();
});
$('Open').onclick=()=>ui(async()=>{
  const gradeId=format==='scratch'?$('OpenRound').value:undefined;
  if(format==='scratch'&&!gradeId)throw Error('Choose the division to open.');
  if(!confirm('Open scoring now for '+(gradeId?$('OpenRound').selectedOptions[0].textContent:'the play-offs')+'?'))return;
  await request({action:'open_scoring',eventId:publication.eventId,gradeId});
  await connected.refresh();
  feedback('Scoring is open for players with a confirmed opponent.');
});
$('Close').onclick=()=>ui(async()=>{
  if(!confirm('Close this Match Play event and keep the final results?'))return;
  await request({action:'close',eventId:publication.eventId});
  publication.archived=true;
  await showPublication($('PublishedName').textContent);
});
window.addEventListener('online',()=>connected?.refresh());
document.addEventListener('visibilitychange',()=>{if(!document.hidden)connected?.refresh();});
window.addEventListener('pagehide',event=>{if(!event.persisted)connected?.stop();});

await ui(async()=>{
  cfg=validateAccountConfig(window.GES_ACCOUNT_CONFIG);
  if(groupId){
    auth=window.supabase.createClient(cfg.url,cfg.key,{
      global:{fetch:window.GolfCloudRequest?.fetch},
      auth:{storageKey:'golfEventScorerGroupAuth',persistSession:true,detectSessionInUrl:false,autoRefreshToken:true}
    });
    api=createGroupApi(auth,cfg.url);
    await organiser();
    return;
  }
  if(params.has('lookup')){$('Lookup').hidden=false;return;}
  joinForm.hidden=false;
  const role=params.get('role'),eventId=params.get('event');
  if(eventId&&['player','spectator'].includes(role)){
    await resumeEntry(eventId,role);
    return;
  }
  $('Resume').hidden=!savedPlayerEvent();
  joinForm.elements.code.value=(params.get('watch')||params.get('join')||'').slice(0,playerCodeLength);
  if(joinForm.elements.code.value)await findInvitation();
});
