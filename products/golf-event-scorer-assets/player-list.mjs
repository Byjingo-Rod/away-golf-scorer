const emailLooksValid=value=>value.length<=254&&/^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(value);

function gaHandicap(value) {
  if(typeof value==='number'&&Number.isFinite(value)&&value>=-10&&value<=54)return value;
  const text=String(value??'').trim().replace(/^−/,'-');
  if(!text)return null;
  if(!/^[+-]?\d+(?:\.\d+)?$/.test(text))throw Error('Enter a numeric GA handicap.');
  const ga=text.startsWith('+')?-Number(text.slice(1)):Number(text);
  if(ga < -10 || ga > 54)throw Error('GA handicap must be between +10 and 54.');
  return ga||0;
}
const sexCategory = value => { const v=String(value??'').trim().toLowerCase();if(!v)return '';if(['m','male','men','man'].includes(v))return 'men';if(['f','female','women','woman'].includes(v))return 'women';throw new Error('Sex must be M or F.'); };
export const handicapLabel = row => row.noOfficialHandicap === true ? 'No Official Handicap' : (row.registration || 'Golf ID not set');
const key = value => value.normalize("NFKC").trim().replace(/\s+/g, ' ').toLocaleLowerCase();
const idKey = value => value.replace(/\s+/g, '').toLocaleLowerCase();
export function groupPlayerForIntake(player) {
  const details=player.details||{};
  const clean=value=>String(value??'').trim().replace(/\s+/g,' ');
  const name=clean(player.name);
  let firstName=clean(details.firstName);
  let lastName=clean(details.lastName);
  if(firstName&&!lastName&&name.startsWith(firstName+' ')){
    lastName=name.slice(firstName.length+1);
  }else if(lastName&&!firstName&&name.endsWith(' '+lastName)){
    firstName=name.slice(0,-lastName.length-1);
  }else if((!firstName||firstName===name)&&(!lastName||lastName===name)&&!(firstName&&lastName)){
    const words=name.split(' ');
    lastName=words.length>1?words.pop():'';
    firstName=words.join(' ');
  }
  return {
    firstName,lastName,registration:details.registration||'',email:details.email||'',
    ga:player.ga??null,stated:Number.isInteger(details.stated)?details.stated:undefined,noOfficialHandicap:details.noOfficialHandicap===true,
    gaCategory:details.gaCategory||'',
  };
}
export function validatePlayers(rows, limit = 10000, {optionalId=false}={}) {
  const result = rows.map(row => ({...Object.fromEntries(['firstName','lastName','registration'].map(k => [k,String(row[k] ?? '').trim()])),noOfficialHandicap:row.noOfficialHandicap===true,...(String(row.email??'').trim()?{email:String(row.email).trim()}:{}),...(String(row.ga??'').trim()?{ga:gaHandicap(row.ga)}:{}),...(row.gaCategory ? {gaCategory:sexCategory(row.gaCategory)} : {})})).filter(row => row.firstName||row.lastName||row.registration||row.noOfficialHandicap||row.email||row.ga!=null);
  if (result.length > limit) throw new Error(`More than the approved number of players. Please select a total of ${limit} names for your Player List.`);
  const ids = new Set(), names = new Map();
  result.forEach((p,i) => {
    if (!p.firstName || !p.lastName) throw new Error(`Player ${i+1}: enter both First Name and Last Name.`);
    if ([p.firstName,p.lastName,p.registration].some(v=>v.length>80) || (p.firstName+' '+p.lastName).length>120) throw new Error(`Player ${i+1}: name or Golf ID is too long.`);
    if(p.noOfficialHandicap){if(p.registration)throw new Error(`Player ${i+1}: choose a Golf ID or No Official Handicap, not both.`);}else if((!optionalId||p.registration)&&!/^\d+$/.test(p.registration))throw new Error(`Player ${i+1}: insert a Golf ID number or choose No Official Handicap.`);
    const id=idKey(p.registration), name=key(p.firstName+' '+p.lastName), previous=names.get(name)||[];
    if (id && ids.has(id)) throw new Error(`Golf ID ${p.registration} appears more than once. Check the list.`);
    if (previous.some(v=>!v||!id)) {
      const resolution=optionalId
        ? 'Is this a duplicate or are they different players? Remove the duplicate, enter distinct GolfLink numbers, or add a middle initial to distinguish the players.'
        : 'Give different players their Golf IDs or remove the repeat.';
      throw new Error(`${p.firstName} ${p.lastName} appears more than once. ${resolution}`);
    }
    if(id)ids.add(id);previous.push(id);names.set(name,previous);
  });
  return result;
}
export function mergePastedPlayers(existing,incoming,limit=10000,options={}){
  const players=validatePlayers(existing,10000,options),existingCount=players.length,ids=new Set(players.map(p=>idKey(p.registration)).filter(Boolean));let skipped=0;
  for(const candidate of incoming){const id=idKey(String(candidate.registration||'')),name=key(`${candidate.firstName} ${candidate.lastName}`);if(id&&ids.has(id)){const saved=players.find(p=>idKey(p.registration)===id);for(const field of ['gaCategory','ga','email'])if(candidate[field]!=null)saved[field]=candidate[field];skipped++;continue;}
    const named=players.filter(p=>key(`${p.firstName} ${p.lastName}`)===name&&(!p.registration||!id));
    if(named.length>1)throw Error(`${candidate.firstName} ${candidate.lastName} matches multiple players. Enter their GolfLink number or use a distinct name.`);
    const sameName=named[0];
    if(sameName){for(const field of ['gaCategory','ga','email'])if(candidate[field]!=null)sameName[field]=candidate[field];if(!sameName.registration&&id){sameName.registration=candidate.registration;sameName.noOfficialHandicap=false;ids.add(id);}skipped++;continue;}
    players.push(candidate);if(id)ids.add(id);
  }
  return {players:validatePlayers(players,limit,options),skipped,added:players.length-existingCount};
}
export function spreadsheetCells(line) {
  const delimiter=line.includes('\t')?'\t':',';let quoted=false, cell='', result=[];
  for(let i=0;i<line.length;i++){const c=line[i];if(c==='"'){if(quoted&&line[i+1]==='"'){cell+='"';i++;}else quoted=!quoted;}else if(c===delimiter&&!quoted){result.push(cell.trim());cell='';}else cell+=c;}
  if(quoted)throw new Error('A pasted line has an unfinished quotation mark.');result.push(cell.trim());return result;
}
export function parsePlayers(text,options={}) {
  const lines=text.split(/\r?\n/).filter(line=>line.trim());let rows=[];
  const alias=v=>({sex:'gaCategory',gender:'gaCategory',category:'gaCategory',first:'firstName',firstname:'firstName',givenname:'firstName',last:'lastName',lastname:'lastName',familyname:'lastName',surname:'lastName',fullname:'name',playername:'name',name:'name',golfid:'registration',golflink:'registration',golflinkno:'registration',golflinknumber:'registration',gl:'registration',glnumber:'registration',ga:'ga',gahandicap:'ga',golfauhandicap:'ga',email:'email',emailaddress:'email'})[v.toLowerCase().replace(/[^a-z]/g,'')]||'';
  let headings=null;
  lines.forEach((line,i)=>{let f=spreadsheetCells(line);const h=f.map(alias);
    if((h.includes('firstName')&&h.includes('lastName'))||(h.includes('name')&&h.filter(Boolean).length>=f.filter(Boolean).length/2&&h.filter(Boolean).length>=1)){headings=h;return;}
    if(headings){
      // Each repeated Sex/First Name heading begins a separate spreadsheet block.
      const sexColumns=headings.map((v,j)=>v==='gaCategory'?j:-1).filter(j=>j>=0),blocks=sexColumns.length>1?sexColumns:[0];
      blocks.forEach((start,k)=>{const end=blocks[k+1]??headings.length,obj={};for(let j=start;j<end;j++)if(headings[j])obj[headings[j]]=f[j]||'';if(!Object.values(obj).some(Boolean))return;if(obj.name){const n=obj.name.trim().split(/\s+/);obj.firstName=n.slice(0,-1).join(' ');obj.lastName=n.at(-1);}if(obj.gaCategory)obj.gaCategory=sexCategory(obj.gaCategory);rows.push(obj);});return;
    }
    let gaCategory='';if(/^(m|f|male|female|men|women)$/i.test(f[0])){gaCategory=sexCategory(f.shift());}
    if(f.length===1){const spaced=f[0].match(/^(.+?)\s+(\d+|No Official Handicap)\s*$/i);if(spaced)f=[spaced[1].trim(),spaced[2]];}
    if(options.showGa&&f.length===3&&(/^\d+$/.test(f[1])||/^no official handicap$/i.test(f[1]))){
      const name=f[0].trim().split(/\s+/);
      rows.push({firstName:name.slice(0,-1).join(' '),lastName:name.at(-1)||'',registration:f[1],ga:f[2],gaCategory});
      return;
    }
    if(options.showGa&&f.length===4){
      rows.push({firstName:f[0],lastName:f[1],registration:f[2],ga:f[3],gaCategory});
      return;
    }
    if(f.length>3)throw new Error(`Line ${i+1}: use Sex, First Name, Last Name, Golf ID. Use column headings to add GA handicap and email.`);
    if(options.optionalId&&f.length===2&&f.every(cell=>/^[\p{L}][\p{L}\p{M} .’'-]*$/u.test(cell))&&!/^no official handicap$/i.test(f[1])){
      rows.push({firstName:f[1],lastName:f[0],registration:'',...(gaCategory?{gaCategory}:{})});
    }
    else if(f.length===3)rows.push({firstName:f[0],lastName:f[1],registration:f[2],...(gaCategory?{gaCategory}:{})});
    else {const name=f[0].trim().split(/\s+/);rows.push({firstName:name.slice(0,-1).join(' '),lastName:name.at(-1)||'',registration:f[1]||'',...(gaCategory?{gaCategory}:{})});}
  });
  rows=rows.map(p=>/^no official handicap$/i.test(p.registration)?{...p,registration:'',noOfficialHandicap:true}:p);
  return validatePlayers(rows,10000,options);
}
export function sortPlayersByLastName(players) {
  const compare=(a,b)=>String(a||'').trim().localeCompare(String(b||'').trim(),'en-AU',{sensitivity:'base',numeric:true});
  return [...players].sort((a,b)=>compare(a.lastName,b.lastName)||compare(a.firstName,b.firstName)||compare(a.registration,b.registration));
}
export function mountPlayerList(parent, initial=[], options={}) {
  parent.replaceChildren();const list=document.createElement('div');list.className='quick-player-list';
  const count=document.createElement('p');count.setAttribute('role','status');
  const add=document.createElement('button');add.type='button';add.textContent='Add another player';
  const paste=document.createElement('details'),summary=document.createElement('summary');summary.textContent='Paste a player list';
  const advanced=options.optionalId===true,showGa=advanced||options.showGa;const help=document.createElement('p');help.textContent=advanced?'Paste columns with headings such as Full Name, GolfLink, GA Handicap, Email and Sex. You can use First Name and Last Name instead of Full Name. GolfLink, GA, email and player category may be blank. Pasting adds new players and updates matching rows. Review the list before saving.':options.showGa?'Paste Full Name, GolfLink and optional GA, or First Name, Last Name, GolfLink and optional GA. You can include Sex with column headings. New players use the pasted GA. Matched players keep their saved GA.': 'Paste Sex (M/F), First Name, Last Name, Golf ID with those column headings, or use the older formats: Full Name, Golf ID; or three columns: First Name, Last Name, Golf ID. Separate columns with commas or tabs. Full Name followed by a Golf ID or No Official Handicap also accepts spaces, including text copied through an email. For a player without an official handicap, put No Official Handicap in the Golf ID column. Check names and M/F before saving. Enter GA separately using Paste GA Handicaps in event setup.';
  const label=document.createElement('label');label.textContent='Player list to paste';const input=document.createElement('textarea');input.rows=5;input.placeholder='Jane Smith, 0001234567\nAlex Brown, No Official Handicap';label.append(input);
  const importButton=document.createElement('button');importButton.type='button';importButton.textContent='Add pasted players';
  const feedback=document.createElement('p');feedback.setAttribute('role','alert');
  paste.append(summary,help,label,importButton,feedback);parent.append(list,count,add,paste);
  let rows=[],ready=false;const changed=()=>{if(ready)options.onChange?.();};input.value=options.pasteText||'';input.oninput=changed;
  const raw=()=>rows.map(row=>({...Object.fromEntries(Object.entries(row.inputs).map(([k,v])=>[k,v.value])),registration:row.mode.value==='none'?'':row.inputs.registration.value,noOfficialHandicap:row.mode.value==='none'}));
  const update=()=>{rows.forEach(r=>r.mode.required=!advanced&&!!(r.inputs.firstName.value.trim()||r.inputs.lastName.value.trim()||r.inputs.registration.value.trim()||r.mode.value));const n=raw().filter(p=>p.firstName.trim()||p.lastName.trim()||p.registration.trim()||p.noOfficialHandicap).length,maximum=typeof options.limit==='function'?Number(options.limit()):Number(options.limit),limit=Number.isInteger(maximum)&&maximum>0?maximum:10000;count.textContent=n+' player'+(n===1?'':'s')+' entered';add.disabled=rows.length>=limit;if(n>limit)feedback.textContent=`More than the approved number of players. Please select a total of ${limit} names for your Player List.`;else if((feedback.textContent||'').startsWith('More than the approved number of players.'))feedback.textContent='';changed();};
  function addRow(p={},focus=false,restoring=false){const maximum=typeof options.limit==='function'?Number(options.limit()):Number(options.limit),limit=Number.isInteger(maximum)&&maximum>0?maximum:10000;if(rows.length>=limit&&!restoring){feedback.textContent=`More than the approved number of players. Please select a total of ${limit} names for your Player List.`;return false;}const row=document.createElement('div');row.className='quick-player-row';const inputs={};
    const sexLabel=document.createElement('label');sexLabel.textContent='Sex';const sex=document.createElement('select');sex.setAttribute('aria-label','Sex M or F');for(const [value,text] of [['','Choose'],['men','M'],['women','F']]){const o=document.createElement('option');o.value=value;o.textContent=text;sex.append(o);}sex.value=p.gaCategory||'';sex.onchange=update;sexLabel.append(sex);row.append(sexLabel);inputs.gaCategory=sex;
    for(const [field,text] of [['firstName','First Name'],['lastName','Last Name'],['registration','Choose — Has Golf ID? Yes or No']]){const l=document.createElement('label');l.textContent=text;const box=document.createElement('input');box.type='text';box.maxLength=80;box.value=p[field]||'';box.autocomplete='off';if(field==='registration')box.setAttribute('aria-label','Golf ID number');box.oninput=update;inputs[field]=box;l.append(box);row.append(l);}
    const mode=document.createElement('select');mode.required=true;mode.setAttribute('aria-label','Golf ID choice');for(const [value,text] of [['','Choose'],['insert','Insert Golf ID No'],['none','No Official Handicap']]){const option=document.createElement('option');option.value=value;option.textContent=text;mode.append(option);}mode.value=p.handicapMode!==undefined?p.handicapMode:p.noOfficialHandicap?'none':p.registration?'insert':'';const idInput=inputs.registration;const idLabel=idInput.parentElement;idLabel.replaceChildren();idLabel.textContent=advanced?'GolfLink number (optional)':'Choose — Has Golf ID? Yes or No';idLabel.append(mode,idInput);const changed=()=>{idInput.hidden=mode.value!=='insert';idInput.required=!advanced&&mode.value==='insert';idInput.pattern='[0-9]+';idInput.inputMode='numeric';update();};mode.onchange=changed;idInput.hidden=mode.value!=='insert';
    if(showGa){
      row.className+=' quick-player-intake';
      const fields=[['ga','GA Handicap']];if(advanced)fields.push(['email','Email address']);
      for(const [field,title] of fields){
        const label=document.createElement('label'),box=document.createElement('input');
        label.textContent=title;box.type='text';box.value=field==='ga'&&p.ga!=null&&Number(p.ga)<0?'+'+Math.abs(p.ga):p[field]??'';
        box.maxLength=field==='ga'?12:254;box.inputMode=field==='ga'?'decimal':'email';
        box.oninput=update;inputs[field]=box;label.append(box);row.append(label);
      }
    }
    const remove=document.createElement('button');remove.type='button';remove.className='secondary';remove.textContent='Remove';remove.setAttribute('aria-label','Remove player row');row.append(remove);
    const record={row,inputs,mode};rows.push(record);remove.onclick=()=>{rows=rows.filter(r=>r!==record);row.remove();update();};
    const boxes=[inputs.firstName,inputs.lastName,inputs.registration];boxes.forEach((box,i)=>box.onkeydown=e=>{if(e.key==='Enter'){e.preventDefault();if(i===0)boxes[1].focus();else if(i===1)mode.focus();else{const next=rows[rows.indexOf(record)+1];if(next)next.inputs.firstName.focus();else addRow({},true);}}});
    list.append(row);update();if(focus)inputs.firstName.focus();return true;
  }
  sortPlayersByLastName(initial).forEach(p=>addRow(p,false,true));if(!initial.length)addRow();add.onclick=()=>{feedback.textContent='';addRow({},true);};
  importButton.onclick=()=>{try{const incoming=parsePlayers(input.value,options);if(!incoming.length)throw new Error('Paste a player list first.');const maximum=typeof options.limit==='function'?Number(options.limit()):Number(options.limit);const limit=Number.isInteger(maximum)&&maximum>0?maximum:10000;const result=mergePastedPlayers(raw(),incoming,limit,options);const preview=options.preparePaste?.(result.players)??result.players;list.replaceChildren();rows=[];sortPlayersByLastName(preview).forEach(p=>addRow(p));input.value='';const notices=advanced?[
    incoming.filter(p=>!p.email).length+' without email',
    incoming.filter(p=>p.email&&!emailLooksValid(p.email)).length+' with an email to check',
    incoming.filter(p=>p.ga==null).length+' without GA'
  ].join(' · '):'';feedback.textContent=advanced?result.added+' new, '+result.skipped+' matched. Review before saving. '+notices+'.':result.skipped?`${result.added} new player${result.added===1?'':'s'} added. ${result.skipped} player${result.skipped===1?' was':'s were'} already on the list and skipped. Check the names and Golf IDs.`:'Players added to the list. Check their names and Golf IDs.';changed();}catch(e){feedback.textContent=e.message;}};
  ready=true;return {draft:()=>({players:raw().map((p,i)=>({...p,handicapMode:rows[i].mode.value})),playerPaste:input.value}),read:limit=>{if(!advanced&&rows.some(r=>!r.mode.value&&(r.inputs.firstName.value.trim()||r.inputs.lastName.value.trim()||r.inputs.registration.value.trim())))throw new Error('Choose Insert or No Official Handicap for every player.');return validatePlayers(raw(),limit,options).map(row=>row.email&&!emailLooksValid(row.email)?Object.fromEntries(Object.entries(row).filter(([field])=>field!=='email')):row);},clear:()=>{list.replaceChildren();rows=[];addRow();input.value='';feedback.textContent='';},dispose:()=>parent.replaceChildren()};
}
