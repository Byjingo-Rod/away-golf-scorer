(function(root){
  'use strict';
  const key=v=>String(v??'').trim().replace(/\s+/g,' ').toLowerCase();
  function cells(line){
    const sep=line.includes('\t')?'\t':',',out=[];let value='',quoted=false;
    for(let i=0;i<line.length;i++){const ch=line[i];if(ch==='"'){if(quoted&&line[i+1]==='"'){value+='"';i++;}else quoted=!quoted;}else if(ch===sep&&!quoted){out.push(value.trim());value='';}else value+=ch;}
    if(quoted)throw Error('An unfinished quotation mark was found. Copy complete spreadsheet cells.');out.push(value.trim());return out;
  }
  function rows(text){if(String(text).length>1000000)throw Error('Paste no more than 1 MB at a time.');const value=String(text).replace(/^\uFEFF/,'').replace(/\r\n?/g,'\n').replace(/\n$/,'');return value.split('\n').map((line,i)=>({line:i+1,cells:cells(line)}));}
  function parseGa(value){
    const text=String(value??'').trim().replace(/\u2212/g,'-');if(!text)return null;
    if(!/^[+-]?\d{1,2}(?:\.\d)?$/.test(text))throw Error('GA must be a number with at most one decimal place.');
    const number=text.startsWith('+')?-Number(text.slice(1)):Number(text);
    if(number < -10 || number > 54)throw Error('GA must be between plus 10 and 54.');return number;
  }
  const aliases={firstname:'firstName',first:'firstName',lastname:'lastName',surname:'lastName',last:'lastName',fullname:'name',playername:'name',name:'name',player:'name',golflink:'golfLink',golflinknumber:'golfLink',golflinkno:'golfLink',golfid:'golfLink',golfidnumber:'golfLink',registration:'golfLink',ga:'ga',gahandicap:'ga',handicap:'ga',category:'category',gender:'category',sex:'category'};
  const header=values=>values.map(v=>aliases[key(v).replace(/[^a-z]/g,'')]||'');
  const noOfficial=v=>/^(?:no official handicap|no g\/?l(?: number| no)?|no golflink(?: number)?|none)$/i.test(String(v).trim());
  function category(value){if(!String(value??'').trim())return '';if(/^(?:m|male|men|man)$/i.test(value))return 'men';if(/^(?:f|female|women|woman)$/i.test(value))return 'women';throw Error('Category must be Men or Women.');}
  function parseRoster(text){
    const input=rows(text).filter(r=>r.cells.some(v=>v!==''));if(!input.length)throw Error('Paste the player rows first.');if(input.length>2001)throw Error('Paste no more than 2,000 players.');
    const columns=header(input[0].cells),hasHeader=(columns.includes('name')&&(input[0].cells.filter(Boolean).length===1||columns.filter(Boolean).length>1))||
      (columns.includes('firstName')&&columns.includes('lastName'));
    const starts=hasHeader?columns.map((v,i)=>v==='category'?i:-1).filter(i=>i>=0):[];
    if(starts.length>1){return starts.flatMap((start,k)=>{const end=starts[k+1]??columns.length;const block=input.map(r=>r.cells.slice(start,end));return parseRoster(block.map(r=>r.map(v=>'\"'+v.replace(/\"/g,'\"\"')+'\"').join(',')).join('\n'));});}
    const list=input.slice(hasHeader?1:0).map(({cells:f,line})=>{
      try{
        let p={};if(hasHeader){if(f.length>columns.length)throw Error('More columns than the heading row.');columns.forEach((name,i)=>{if(name)p[name]=f[i]||'';});}
        else if(/^(?:m|f|male|female|men|women)$/i.test(f[0])&&f.length===4){p={category:f[0],firstName:f[1],lastName:f[2],golfLink:f[3]};}
        else if(f.length>=3 && (/^\d+$/.test(f[1])||noOfficial(f[1])||(!f[1]&&/\s/.test(f[0])))){if(f.length>4)throw Error('Use Full Name, GolfLink, GA and optional Category.');p={name:f[0],golfLink:f[1],ga:f[2],category:f[3]};}
        else if(f.length>=3){if(f.length>5)throw Error('Use First Name, Last Name, GolfLink, optional GA and Category.');p={firstName:f[0],lastName:f[1],golfLink:f[2],ga:f[3],category:f[4]};}
        else if(f.length===2){
          p=/^\d+$/.test(f[1])||noOfficial(f[1])||!f[1]||/\s/.test(f[0]) ? {name:f[0],golfLink:f[1]} : {firstName:f[0],lastName:f[1]};
        }else p={name:f[0]};
        if(p.name){const parts=p.name.trim().split(/\s+/);p.firstName=parts.slice(0,-1).join(' ');p.lastName=parts.at(-1);}
        p.firstName=String(p.firstName||'').trim();p.lastName=String(p.lastName||'').trim();if(!p.firstName||!p.lastName||p.firstName.length+p.lastName.length>119)throw Error('Enter a first name and last name (up to 120 characters together).');
        p.name=p.firstName+' '+p.lastName;p.noOfficialHandicap=noOfficial(p.golfLink);p.golfLink=p.noOfficialHandicap?'':String(p.golfLink||'').trim();if(p.golfLink&&!/^\d{1,80}$/.test(p.golfLink))throw Error('GolfLink must contain digits, or No Official Handicap. Keep the spreadsheet column as Text to preserve leading zeroes.');
        p.ga=parseGa(p.ga);if(p.noOfficialHandicap&&p.ga!==null)throw Error('Leave GA blank for No Official Handicap; set the event estimate in Set GA & Tee Hcps.');p.gaCategory=category(p.category);return {...p,line};
      }catch(e){throw Error('Line '+line+': '+e.message);}
    });if(!list.length)throw Error('No player rows were found below the headings.');return list;
  }
  function planRoster(incoming,profiles,defaultCategory='men'){
    const pool=profiles.filter(p=>!p.system&&!p.demoBatch&&!p.deleted),seen=new Set(),names=new Map();
    return incoming.map(row=>{
      const byId=row.golfLink?pool.filter(p=>String(p.golfLink||'').trim()===row.golfLink):[],byName=pool.filter(p=>key(p.name)===key(row.name));
      if(byId.length>1)throw Error('Line '+row.line+': this GolfLink number belongs to more than one saved profile. Correct the database first.');
      let existing=byId[0];if(existing&&key(existing.name)!==key(row.name))throw Error('Line '+row.line+': GolfLink matches '+existing.name+', but the pasted name is '+row.name+'. Correct the spreadsheet or saved profile.');
      if(!existing&&byName.length>1)throw Error('Line '+row.line+': name matches more than one saved player. Use an existing GolfLink number or add a middle initial.');
      if(!existing&&byName.length){
        const saved=byName[0];
        if(row.noOfficialHandicap&&saved.golfLink)throw Error('Line '+row.line+': '+row.name+' already has a GolfLink number. Update their profile if their status has changed.');
        if(!row.golfLink||!saved.golfLink)existing=saved;
      }
      const token=existing?'id:'+existing.id:row.golfLink?'gl:'+row.golfLink:'name:'+key(row.name);if(seen.has(token))throw Error('Line '+row.line+': the same player appears twice.');seen.add(token);
      const prior=names.get(key(row.name))||[];if(prior.some(p=>!p.golfLink||!row.golfLink||p.golfLink===row.golfLink))throw Error('Line '+row.line+': repeated name without distinct GolfLink numbers. Add middle initials.');prior.push(row);names.set(key(row.name),prior);
      return {...row,golfLink:row.golfLink||existing?.golfLink||'',
        noOfficialHandicap:row.noOfficialHandicap||(!row.golfLink&&row.ga===null&&existing?.noOfficialHandicap===true),
        existingId:existing?.id||null,gaCategory:row.gaCategory||existing?.gaCategory||defaultCategory,action:existing?'Use saved player':'Add player'};
    });
  }
  function planGa(text,orderedPlayers){
    const input=rows(text);if(!input.some(r=>r.cells.some(Boolean)))throw Error('Paste the GA rows first.');const columns=header(input[0].cells),hasHeader=columns.includes('ga');
    const values=input.slice(hasHeader?1:0),oneColumn=values.every(r=>r.cells.length===1),seen=new Set();
    const golfKey=v=>String(v??'').trim().replace(/^(\d+)\.0+$/,'$1'),isGolf=v=>/^\d+(?:\.0+)?$/.test(String(v??'').trim());
    if(oneColumn&&values.length!==orderedPlayers.length)throw Error('A GA-only column needs exactly '+orderedPlayers.length+' rows in the displayed player order. Include blank cells for players without a GA, or paste names/GolfLink numbers with the GAs.');
    const changes=[],skipped=[];
    values.forEach(({cells:f,line},i)=>{
      try{
        if(!oneColumn&&!f.some(Boolean))return;let gaValue,match;
        if(oneColumn){match=orderedPlayers[i];gaValue=f[0];}
        else{
          let identity='',golfLink='',name='';
          if(hasHeader){const obj={};columns.forEach((k,j)=>{if(k)obj[k]=f[j]||'';});gaValue=obj.ga;golfLink=obj.golfLink;name=obj.name||[obj.firstName,obj.lastName].filter(Boolean).join(' ');}
          else{
            if(f.length===2){identity=f[0];gaValue=f[1];}
            else if(f.length===3){if(isGolf(f[1])||noOfficial(f[1])){name=f[0];golfLink=f[1];}else name=f[0]+' '+f[1];gaValue=f[2];}
            else if(f.length===4){name=f[0]+' '+f[1];golfLink=f[2];gaValue=f[3];}
            else throw Error('Use GolfLink + GA, Full Name + GA, or First Name + Last Name + GolfLink + GA.');
          }
          if(noOfficial(identity)||noOfficial(golfLink)){skipped.push({line,name:name||'No Official Handicap'});return;}
          if(!String(gaValue??'').trim())return;
          if(identity){if(isGolf(identity))golfLink=identity;else name=identity;}
          golfLink=golfKey(golfLink);
          if(!golfLink&&!name)throw Error('A name or GolfLink number is required.');
          const matches=orderedPlayers.filter(p=>golfLink?golfKey(p.golfLink)===golfLink:key(p.name)===key(name));
          if(matches.length!==1)throw Error(matches.length?'Name is ambiguous. Include GolfLink numbers or middle initials.':'No selected player matches '+(golfLink||name)+'.');
          match=matches[0];if(golfLink&&name&&key(name)!==key(match.name))throw Error('GolfLink and name identify different players.');
        }
        if(match.noOfficialHandicap){skipped.push({line,name:match.name});return;}
        const ga=parseGa(gaValue);if(ga===null)return;
        if(seen.has(String(match.id)))throw Error('This player appears twice.');seen.add(String(match.id));changes.push({id:String(match.id),name:match.name,ga,oldGa:match.ga??null});
      }catch(e){throw Error('Line '+line+': '+e.message);}
    });
    if(!changes.length)throw Error(skipped.length?'No official GAs to update. No Official Handicap players need an event handicap estimate; use the estimate controls in Handicaps.':'No GA values were found to update.');
    return {changes,byOrder:oneColumn,skipped};
  }
  function parseProvidedDraw(paste, players) {
    const input=rows(paste).filter(row=>row.cells.some(Boolean));
    if (key(input[0]?.cells[0])==='hole') input.shift();
    if (!input.length) throw Error('Paste at least one team.');
    const names=new Map(), registrations=new Map(), slots=new Set(), used=new Set();
    for (const player of players) {
      const name=key(player.name), id=String(player.golfLink||'').trim();
      names.set(name,[...(names.get(name)||[]),player]);
      if(id) registrations.set(id,[...(registrations.get(id)||[]),player]);
    }
    const draw=input.map(({line,cells:fields})=>{
      const [slotText,name,division,...members]=fields;
      const slot=String(slotText).trim().replace(/^hole\s+/i,'').toUpperCase();
      if (!/^(?:[1-9]|1[0-8])[AB]$/.test(slot)) throw Error('Row '+line+': enter a starting slot from 1A to 18B.');
      if (slots.has(slot)) throw Error('Starting slot '+slot+' appears twice.');
      slots.add(slot);
      if (String(name||'').length>120 || String(division||'').length>60 || members.slice(4).some(Boolean)) throw Error(slot+': use Hole, Team, Division and up to four player columns.');
      const ids=members.slice(0,4).filter(Boolean).map(member=>{
        const tagged=member.match(/^(.*?)\s*\[(\d+)\]$/);
        const matches=tagged ? (registrations.get(tagged[2])||[]).filter(player=>!tagged[1]||key(tagged[1])===key(player.name)) : names.get(key(member))||[];
        if(matches.length!==1) throw Error(slot+': '+member+(matches.length?' matches multiple players. Add their GolfLink in square brackets.':' does not match a player selected for this day.'));
        const id=String(matches[0].id);
        if(used.has(id)) throw Error(slot+': '+member+' is already assigned to a team.');
        used.add(id);
        return id;
      });
      if(ids.length<3) throw Error(slot+': enter three or four players.');
      return {slot,hole:Number(slot.slice(0,-1)),name:name||'',division:division||'',ids};
    });
    const missing=players.filter(player=>!used.has(String(player.id)));
    if(missing.length) throw Error('Selected players missing from the list: '+missing.map(player=>player.name).join(', ')+'.');
    return draw.sort((a,b)=>a.hole-b.hole || a.slot.localeCompare(b.slot));
  }
  const api={cells,parseGa,parseRoster,planRoster,planGa,parseProvidedDraw};if(typeof module!=='undefined'&&module.exports)module.exports=api;root.GolfSpreadsheetImport=api;
})(typeof window!=='undefined'?window:globalThis);
