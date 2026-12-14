import {spreadsheetCells, validatePlayers} from './player-list.mjs';

const columns = [
  ['gaCategory','Sex'], ['name','Full Name'], ['ga','GA'], ['stated','Stated Hcp'], ['email','Email']
];
const knownColumns = {sex:'Sex',firstName:'First Name',lastName:'Last Name',name:'Full Name',ga:'GA',handicap:'Stated Hcp',email:'Email',registration:'GolfLink Number',teamNumber:'Team Number',company:'Company',other:'Other'};
const options = {optionalId:true};
export const strokeIntakeKey = (user,group) => 'gesStrokeIntake:'+user+':'+group;
const validEmail = value => /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value);
const clean = value => String(value??'').trim().replace(/\s+/g,' ').toLowerCase();

export const strokeIntakeModes = {
  members: "Oatlands Event with Oatlands’ Members",
  all: "Corporate Event with All GAs available",
  mixed: "Corporate event with a mix of GAs provided with non-Handicap players",
  statedAll: "Corporate Event with All Handicaps provided",
  statedMixed: "Corporate Event with some Handicaps provided and some Non-Handicap players",
  unknown: "Corporate event with handicap information NOT provided",
};
export const allowsGenericHandicap = mode => ['mixed','statedMixed','unknown'].includes(mode);
export const suppliedColumns = {
  ...knownColumns,
  player1:"Player 1", player2:"Player 2", player3:"Player 3", player4:"Player 4",
  hole:"Starting hole", division:"Division", team:"Team name",
};

function suppliedHeader(cell, selected) {
  const key=clean(cell).replace(/[^a-z0-9]/g,'');
  if (/^(?:name|fullname|player|players|playername|player[1-4])$/.test(key)) return 'name';
  if (['firstname','givenname','first'].includes(key)) return 'firstName';
  if (['lastname','surname','familyname','last'].includes(key)) return 'lastName';
  if (['email','emailaddress'].includes(key)) return 'email';
  if (['golfid','golflink','golflinkno','golflinknumber','golfregistrationno','registration'].includes(key)) return 'registration';
  if (['hole','startinghole','startingslot'].includes(key)) return 'hole';
  if (['teamnumber','teamno'].includes(key) || (key==='team' && selected!=='team')) return 'teamNumber';
  if (['team','teamname','teamtitle'].includes(key)) return 'team';
  if (key==='secondname') return 'lastName';
  if (['sex','gender'].includes(key)) return 'sex';
  if (['ga','gahandicap'].includes(key)) return 'ga';
  if (['handicap','hcp','playinghandicap','playinghcp','statedhcp','statedhandicap'].includes(key)) return 'handicap';
  return Object.hasOwn(suppliedColumns,key)?key:'';
}

const includesName = columns => columns.includes('name') ||
  (columns.includes('firstName') && columns.includes('lastName'));

function parseStated(value) {
  const text=String(value??'').trim().replace(/^−/,'-');
  if (!text || /^(?:no (?:official )?(?:hcp|handicap)|none)$/i.test(text)) return undefined;
  const numeric=text.startsWith('+')?-Number(text.slice(1)):Number(text);
  if (!/^[+-]?\d{1,2}$/.test(text)||numeric< -20||numeric>54)
    throw Error('Enter a whole playing handicap from +20 to 54.');
  return numeric||0;
}

export function parseKnownPlayerData(text, limit, order=[]) {
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(line=>line.trim()).map(spreadsheetCells);
  const header=lines[0]?.map((cell,i)=>suppliedHeader(cell,order[i]))||[];
  const hasHeader=includesName(header);
  if (hasHeader) order.forEach((key,i)=>{if(key==='other')header[i]='other';});
  const fields=hasHeader?header:order.length?order:['name'];
  if (!includesName(fields)) throw Error('Tick Full Name, or tick both First Name and Last Name.');
  const labelledFields=header.filter(key=>Object.hasOwn(suppliedColumns,key));
  if (hasHeader&&order.length&&order.join('|')!==labelledFields.join('|')) {
    if (labelledFields.includes('teamNumber')&&order.includes('team')&&!order.includes('teamNumber'))
      throw Error('Your spreadsheet has a Team Number column. Untick the headings, then tick Team Number instead of Team name, in spreadsheet order. Your pasted rows are still here.');
    throw Error('Tick the headings in the same order as the pasted spreadsheet: '+labelledFields.map(key=>suppliedColumns[key]).join(' → ')+'.');
  }
  const rows=lines.slice(hasHeader?1:0).map((cells,i)=>{
    if(cells.slice(fields.length).some(Boolean))throw Error('Row '+(i+(hasHeader?2:1))+': tick each column in spreadsheet order.');
    const values=Object.fromEntries(fields.map((field,j)=>[field,cells[j]||'']));
    const parts=(values.name||'').split(/\s+/);
    const firstName=values.firstName||parts.slice(0,-1).join(' ');
    const lastName=values.lastName||parts.at(-1);
    if(!firstName||!lastName)throw Error('Row '+(i+(hasHeader?2:1))+': include both first and last names.');
    return {firstName,lastName,gaCategory:values.sex,ga:values.ga,email:values.email,registration:values.registration,teamNumber:values.teamNumber,team:values.team,division:values.division,company:values.company,stated:parseStated(values.handicap)};
  });
  return validateEventRows(rows,limit);
}

function validateEventRows(rows,limit) {
  const active=rows.filter(row=>row.firstName||row.lastName||row.gaCategory||row.ga||row.email||row.stated!==undefined);
  const players=validatePlayers(active,limit,options);
  if(players.some(player=>player.email&&!validEmail(player.email)))throw Error('Check the email addresses in the player list.');
  return players.map((row,i)=>{
    const {stated,teamNumber,company,hole,team,division}=active[i];
    return {...row,...(stated===undefined?{}:{stated}),...(teamNumber?{teamNumber}:{}),...(company?{company}:{}),...(hole?{hole}:{}),...(team?{team}:{}),...(division?{division}:{})};
  });
}

export function parseStrokeIntake(text, mode, limit, order, {defaultSex=true}={}) {
  if (!includesName(order)) throw Error('Tick Full Name, or both First Name and Last Name, in spreadsheet order.');
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).filter(line=>line.trim()).map(spreadsheetCells);
  const hasDraw=order.includes('hole'), teams=new Map(), roster=[];
  const first=lines[0]?.map((cell,i)=>suppliedHeader(cell,order[i]))||[];
  const header=includesName(first)&&first.length>=order.length;
  const width=header ? lines[0].length : null;
  if (header) lines.shift();
  if (!lines.length) throw Error('Paste at least one player.');
  for (const [i,cells] of lines.entries()) {
    const namesWidth=hasDraw?Math.max(1,(width??cells.length)-order.length+1):1;
    const expanded=order.flatMap(key=>key==='name'?Array(namesWidth).fill('name'):[key]);
    const rowNumber=i+(header?2:1);
    if (namesWidth>4||cells.length>expanded.length||
        (header&&expanded.some((key,j)=>key!=='other'&&key!==first[j])))
      throw Error('Row '+rowNumber+': tick the columns in the same order as the spreadsheet.');
    const values={},names=[];
    expanded.forEach((key,j)=>{
      const value=cells[j]||'';
      if (key==='name') { if(value)names.push(value); }
      else values[key]=value;
    });
    const {sex,ga,handicap,firstName,lastName,email,registration}=values;
    if (!names.length&&firstName&&lastName) names.push(firstName+' '+lastName);
    const missing=value=>/^(?:no (?:official )?(?:hcp|handicap)|none)?$/i.test(value||'');
    if (!names.length) throw Error('Row '+rowNumber+': enter at least one player name.');
    if (names.length>1 && (!missing(ga)||!missing(handicap)||registration))
      throw Error('Row '+rowNumber+': use one player per row to supply an individual handicap or GolfLink number.');
    const noOfficialHandicap=missing(ga);
    if (noOfficialHandicap&&['members','all'].includes(mode))
      throw Error(names[0]+' needs a GA for this event type.');
    let stated;
    try { stated=parseStated(handicap); } catch(error) { throw Error(names[0]+': '+error.message); }
    if (mode==='statedAll'&&noOfficialHandicap&&stated===undefined)
      throw Error(names[0]+' needs a GA or Stated Hcp for this event type.');
    for (const name of names) {
      const parts=name.split(/\s+/), surname=parts.pop();
      const useSplitName=names.length===1&&firstName&&lastName;
      roster.push({gaCategory:sex,firstName:useSplitName?firstName:parts.join(' '),lastName:useSplitName?lastName:surname,
        ga:noOfficialHandicap?'':ga,email,registration,teamNumber:values.teamNumber,company:values.company,hole:values.hole,team:values.team,division:values.division,noOfficialHandicap:noOfficialHandicap&&!registration,stated:noOfficialHandicap?stated:undefined,sexSupplied:Boolean(sex)});
    }
    if (!hasDraw) continue;
    const slot=(values.hole||'').replace(/^hole\s+/i,'').toUpperCase();
    if (!/^(?:[1-9]|1[0-8])[ABC]?$/.test(slot))
      throw Error('Row '+rowNumber+': enter a starting hole such as 1A.');
    const hole=/[ABC]$/.test(slot)?slot:slot+'A';
    const team=values.team||'', division=values.division||'';
    const saved=teams.get(hole)||{team,division,names:[]};
    if ((saved.team&&team&&team!==saved.team)||(saved.division&&division&&division!==saved.division))
      throw Error(hole+': use the same team name and division for all players at that starting slot.');
    saved.team ||= team;
    saved.division ||= division;
    saved.names.push(...names.map(name=>name.replace(/\s+/g,' ')));
    if (saved.names.length>4) throw Error(hole+': enter at most four players.');
    teams.set(hole,saved);
  }
  const rows=validateEventRows(roster,limit);
  return {rows:rows.map(row=>({...row,gaCategory:row.gaCategory||(defaultSex?'men':'')})),draw:formatDraw(teams),sexMissing:roster.some(row=>!row.sexSupplied)};
}

const playerPosition = field => /^player[1-4]$/.test(field);
const shotgunSlot = value => /^(?:hole\s+)?(?:[1-9]|1[0-8])[ABC]$/i.test(value);

export function parseEventPlayerPaste(text, limit, order=[]) {
  const lines=text.replace(/^\uFEFF/,'').split(/\r?\n/).map((line,index)=>({line,index:index+1}))
    .filter(row=>row.line.trim()).map(row=>({...row,cells:spreadsheetCells(row.line)}));
  if(!lines.length)throw Error('Paste an Excel player list first.');
  const header=lines[0].cells.map(cell=>{
    const key=clean(cell).replace(/[^a-z0-9]/g,'');
    return playerPosition(key)?key:suppliedHeader(cell);
  });
  const hasHeader=includesName(header)||header.some(playerPosition);
  // Recognised headings describe the pasted data. Checkbox order is for headerless rows.
  const fields=hasHeader?header.map(key=>key||'other'):order.length?[...order]:['name'];
  const rows=hasHeader?lines.slice(1):lines;
  const positions=fields.filter(playerPosition).sort();
  if(new Set(fields.filter(key=>key!=='other')).size!==fields.filter(key=>key!=='other').length)
    throw Error('Use each column heading once.');
  if(positions.length&&fields.some(key=>['name','firstName','lastName','ga','handicap','registration','sex','email'].includes(key)))
    throw Error('Use one player per row to include individual details such as GA, Stated Hcp or email.');
  if(!positions.length&&!includesName(fields))throw Error('Use Full Name, First Name and Last Name, or Player 1–4.');
  const teamIndex=fields.indexOf('teamNumber');
  const teamValues=rows.map(row=>row.cells[teamIndex]).filter(Boolean);
  if(hasHeader&&teamIndex>=0&&clean(lines[0].cells[teamIndex])==='team'&&!fields.includes('hole')&&
      teamValues.length&&teamValues.every(shotgunSlot))fields[teamIndex]='hole';
  const autoTeam=positions.length&&!fields.some(key=>['teamNumber','hole'].includes(key));
  const outFields=positions.length?fields.filter(key=>!playerPosition(key)).concat('name'):fields;
  if(autoTeam)outFields.unshift('teamNumber');
  const output=[], counts=new Map();
  let previous={};
  const encode=value=>'"'+String(value??'').replaceAll('"','""')+'"';
  for(const {cells,index} of rows){
    if(hasHeader&&cells.length===lines[0].cells.length&&cells.every((cell,j)=>clean(cell)===clean(lines[0].cells[j])))continue;
    if(cells.slice(fields.length).some(Boolean))throw Error('Row '+index+': paste each player in a separate column.');
    const values=Object.fromEntries(fields.map((key,j)=>[key,cells[j]||'']));
    if(autoTeam)values.teamNumber=String(counts.size+1);
    const groupKey=outFields.includes('hole')?'hole':outFields.includes('teamNumber')?'teamNumber':outFields.includes('team')?'team':'';
    if(groupKey&&!positions.length){
      const group=values[groupKey];
      if(group&&clean(group)!==clean(previous[groupKey]))previous={};
      values[groupKey] ||= previous[groupKey];
      for(const key of ['teamNumber','team','division','company','hole'])if(key!==groupKey&&fields.includes(key))values[key] ||= previous[key];
      previous=values;
    }
    const names=positions.length?positions.map(key=>values[key]).filter(Boolean):[values.name||[values.firstName,values.lastName].filter(Boolean).join(' ')];
    if(!names.some(Boolean))throw Error('Row '+index+': enter at least one player name.');
    if(groupKey&&!values[groupKey])throw Error('Row '+index+': enter '+suppliedColumns[groupKey]+'.');
    if(groupKey){
      const group=clean(values[groupKey]);
      const count=(counts.get(group)||0)+names.length;
      if(count>4)throw Error(values[groupKey]+': enter at most four players.');
      counts.set(group,count);
    }
    for(const name of names){
      const row=positions.length?{...values,name}:values;
      output.push(outFields.map(key=>encode(row[key])).join('\t'));
    }
  }
  if(!output.length)throw Error('Paste at least one player.');
  const paste=output.join('\n');
  const parsed=outFields.includes('hole')
    ? parseStrokeIntake(paste,'unknown',limit,outFields,{defaultSex:false}).rows
    : parseKnownPlayerData(paste,limit,outFields);
  return {rows:parsed,teamCount:counts.size,fields:outFields};
}

function formatDraw(teams){
  const csvCell=value=>/[",]/.test(value)?'"'+value.replaceAll('"','""')+'"':value;
  return teams.size ? [
    ['Hole','Team Title','Division','Player 1','Player 2','Player 3','Player 4'],
    ...[...teams].map(([hole,{team,division,names}])=>[hole,team,division,...names]),
  ].map(row=>row.map(csvCell).join(',')).join('\n') : '';
}

export function eventPlayerRows(rows, permanent=[]){
  return rows.map(row=>{
    const name=row.firstName+' '+row.lastName;
    const matches=row.registration
      ? permanent.filter(p=>p.active&&p.details?.registration===row.registration)
      : permanent.filter(p=>p.active&&clean(p.name)===clean(name));
    if(matches.length>1)throw Error(name+' matches multiple permanent players. Enter their GolfLink number or use a distinct name.');
    const id=matches.length===1?matches[0].id:crypto.randomUUID();
    return {id,name,ga:row.ga??null,active:true,details:row};
  });
}

export function mountEventPlayerList(host,limit){
  const grid=host.querySelector('tbody'), paste=host.querySelector('#standardStrokeList textarea')||host.querySelector('textarea');
  const status=host.querySelector('[role=status]');
  const saveShortcut=host.querySelector('#jumpToPlayerSave');
  const headings=host.querySelector('thead tr');
  const keyFor={sex:'gaCategory',handicap:'stated'};
  const visibleColumns=()=>{
    const fields=importFields||order;
    if(!fields.length)return columns;
    return [...new Set(fields.filter(key=>key!=='other').map(key=>playerPosition(key)?'name':key))]
      .map(key=>[keyFor[key]||key,suppliedColumns[key]]);
  };
  const menu=host.querySelector('#knownPlayerData'), checkboxes=[...menu.querySelectorAll('input')], metadata=new WeakMap();
  let order=[],importFields=null;
  const showOrder=()=>{
    paste.placeholder=(order.length?order:['name']).map(field=>suppliedColumns[field]).join('  ·  ');
    const fields=[...visibleColumns(),['actions','Actions']];
    headings.replaceChildren(...fields.map(([key,label])=>{const th=document.createElement('th');th.scope='col';th.dataset.field=key;th.textContent=label;return th;}));
    grid.closest('table').style.minWidth=fields.length*105+'px';
  };
  for(const box of checkboxes)box.onchange=()=>{
    const values=[...grid.rows].map(rowValues);
    importFields=null;
    order=box.checked?[...order,box.value]:order.filter(field=>field!==box.value);
    showOrder();
    grid.replaceChildren();
    values.forEach(row);
  };
  for(const box of checkboxes)box.checked=false;
  menu.open=false;
  showOrder();
  function row(values={}){
    const tr=grid.insertRow();
    metadata.set(tr,values);
    for(const [field,label] of visibleColumns()){
      const input=document.createElement('input');
      input.type='text';
      input.dataset.field=field;
      input.autocomplete='off';
      input.setAttribute('aria-label',label);
      input.value=values[field]??'';
      tr.insertCell().append(input);
    }
    const remove=document.createElement('button');
    remove.type='button';
    remove.className='secondary';
    remove.textContent='Remove';
    remove.onclick=()=>{
      tr.remove();
      if(!grid.rows.length){row();saveShortcut.hidden=true;}
    };
    tr.insertCell().append(remove);
  }
  function replace(players){
    grid.replaceChildren();
    for(const p of players)row({
      gaCategory:p.gaCategory==='women'?'F':p.gaCategory==='men'?'M':'',
      name:[p.firstName,p.lastName].filter(Boolean).join(' '),
      firstName:p.firstName,lastName:p.lastName,registration:p.registration,teamNumber:p.teamNumber,company:p.company,hole:p.hole,team:p.team,division:p.division,
      noOfficialHandicap:p.noOfficialHandicap,
      ga:p.ga<0?'+'+Math.abs(p.ga):p.ga,stated:p.stated<0?'+'+Math.abs(p.stated):p.stated,email:p.email
    });
    if(!grid.rows.length)row();
    paste.value='';
    saveShortcut.hidden=!players.length;
  }
  function rowValues(tr){
    const prior=metadata.get(tr)||{};
    const values={...prior};
    for(const input of tr.querySelectorAll('input'))values[input.dataset.field]=input.value.trim();
    const fields=visibleColumns().map(([key])=>key);
    if(fields.includes('firstName')||fields.includes('lastName')){
      values.name=[values.firstName,values.lastName].filter(Boolean).join(' ');
    }else if(clean(values.name)!==clean(prior.name)){
      const parts=String(values.name||'').split(/\s+/);
      values.lastName=parts.length>1?parts.pop():'';
      values.firstName=parts.join(' ');
    }
    if(clean(values.name)!==clean(prior.name)){
      if(!fields.includes('registration'))values.registration='';
      values.noOfficialHandicap=false;
    }
    return values;
  }
  function read(){
    if(paste.value.trim())throw Error('Click Add pasted players to load the Excel rows first.');
    return validateEventRows([...grid.rows].map(tr=>{
      const values=rowValues(tr);
      return {...values,noOfficialHandicap:!values.ga&&!values.registration&&values.noOfficialHandicap,stated:parseStated(values.stated)};
    }),limit);
  }
  function eventIntake(mode){
    const rows=read();
    const sexMissing=rows.some(p=>!p.gaCategory);
    const hasDraw=rows.some(p=>p.hole);
    for(const p of rows){
      p.sexSupplied=Boolean(p.gaCategory);
      if(['members','all'].includes(mode)&&p.ga==null)throw Error(p.firstName+' '+p.lastName+' needs a GA for this event type.');
      if(mode==='statedAll'&&p.ga==null&&p.stated===undefined)throw Error(p.firstName+' '+p.lastName+' needs a GA or Stated Hcp for this event type.');
      if(mode){p.gaCategory ||= 'men';p.noOfficialHandicap=p.ga==null&&!p.registration;if(p.ga!=null)delete p.stated;}
    }
    const draw=hasDraw?parseStrokeIntake(rows.map(p=>[p.firstName,p.lastName,p.hole,p.team,p.division].join('\t')).join('\n'),'unknown',limit,['firstName','lastName','hole','team','division']).draw:'';
    return {rows,draw,sexMissing};
  }
  host.querySelector('[data-add-player]').onclick=()=>{
    if(grid.rows.length>=limit){status.textContent='The approved limit is '+limit+' players.';return;}
    row();
    grid.lastElementChild.querySelector('input').focus();
  };
  host.querySelector('[data-import-players]').onclick=()=>{
    try{
      const {rows:parsed,teamCount,fields}=parseEventPlayerPaste(paste.value,limit,order);
      if([...grid.querySelectorAll('input')].some(input=>input.value.trim())&&!confirm('Replace the current event player list with the pasted rows?'))return;
      importFields=fields;
      showOrder();
      replace(parsed);
      status.textContent=parsed.length+' players'+(teamCount?' across '+teamCount+' teams':'')+' added to this event list.';
    }catch(error){status.textContent=error.message;}
  };
  replace([]);
  return {read,replace,eventIntake,clear:()=>{
    replace([]);
    order=[];
    importFields=null;
    for(const box of checkboxes)box.checked=false;
    menu.open=false;
    showOrder();
  }};
}
