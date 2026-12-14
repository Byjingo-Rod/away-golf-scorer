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
    const columns=header(input[0].cells),hasHeader=columns.includes('golfLink')&&(columns.includes('name')||columns.includes('firstName'));
    const starts=hasHeader?columns.map((v,i)=>v==='category'?i:-1).filter(i=>i>=0):[];
    if(starts.length>1){return starts.flatMap((start,k)=>{const end=starts[k+1]??columns.length;const block=input.map(r=>r.cells.slice(start,end));return parseRoster(block.map(r=>r.map(v=>'\"'+v.replace(/\"/g,'\"\"')+'\"').join(',')).join('\n'));});}
    const list=input.slice(hasHeader?1:0).map(({cells:f,line})=>{
      try{
        let p={};if(hasHeader){if(f.length>columns.length)throw Error('More columns than the heading row.');columns.forEach((name,i)=>{if(name)p[name]=f[i]||'';});}
        else if(/^(?:m|f|male|female|men|women)$/i.test(f[0])&&f.length===4){p={category:f[0],firstName:f[1],lastName:f[2],golfLink:f[3]};}
        else if(f.length>=3 && (/^\d+$/.test(f[1])||noOfficial(f[1]))){if(f.length>4)throw Error('Use Full Name, GolfLink, GA and optional Category.');p={name:f[0],golfLink:f[1],ga:f[2],category:f[3]};}
        else if(f.length>=3){if(f.length>5)throw Error('Use First Name, Last Name, GolfLink, optional GA and Category.');p={firstName:f[0],lastName:f[1],golfLink:f[2],ga:f[3],category:f[4]};}
        else if(f.length===2)p={name:f[0],golfLink:f[1]};else throw Error('Copy the name and GolfLink columns together.');
        if(p.name){const parts=p.name.trim().split(/\s+/);p.firstName=parts.slice(0,-1).join(' ');p.lastName=parts.at(-1);}
        p.firstName=String(p.firstName||'').trim();p.lastName=String(p.lastName||'').trim();if(!p.firstName||!p.lastName||p.firstName.length+p.lastName.length>119)throw Error('Enter a first name and last name (up to 120 characters together).');
        p.name=p.firstName+' '+p.lastName;p.noOfficialHandicap=noOfficial(p.golfLink);p.golfLink=p.noOfficialHandicap?'':String(p.golfLink||'').trim();if(!p.noOfficialHandicap&&!/^\d{1,80}$/.test(p.golfLink))throw Error('GolfLink must contain digits, or No Official Handicap. Keep the spreadsheet column as Text to preserve leading zeroes.');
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
        const compatible=byName.filter(p=>row.golfLink?(!p.golfLink||p.noOfficialHandicap):(!p.golfLink||p.noOfficialHandicap));
        if(compatible.length>1 || (!row.golfLink&&byName.length!==1))throw Error('Line '+row.line+': '+row.name+' is ambiguous. Add a middle initial or GolfLink number.');
        if(!row.golfLink&&byName.some(p=>p.golfLink&&!p.noOfficialHandicap))throw Error('Line '+row.line+': the saved '+row.name+' has a GolfLink number. Include it to match this player.');
        existing=compatible[0];
      }
      const token=existing?'id:'+existing.id:row.golfLink?'gl:'+row.golfLink:'name:'+key(row.name);if(seen.has(token))throw Error('Line '+row.line+': the same player appears twice.');seen.add(token);
      const prior=names.get(key(row.name))||[];if(prior.some(p=>!p.golfLink||!row.golfLink||p.golfLink===row.golfLink))throw Error('Line '+row.line+': repeated name without distinct GolfLink numbers. Add middle initials.');prior.push(row);names.set(key(row.name),prior);
      return {...row,existingId:existing?.id||null,gaCategory:row.gaCategory||existing?.gaCategory||defaultCategory,action:existing?'Use saved player':'Add player'};
    });
  }
  function planGa(text,orderedPlayers,{allowNewOfficialGa=false}={}){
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
        if(match.noOfficialHandicap&&!allowNewOfficialGa){skipped.push({line,name:match.name});return;}
        const ga=parseGa(gaValue);if(ga===null)return;
        if(seen.has(String(match.id)))throw Error('This player appears twice.');seen.add(String(match.id));changes.push({id:String(match.id),name:match.name,ga,oldGa:match.ga??null});
      }catch(e){throw Error('Line '+line+': '+e.message);}
    });
    if(!changes.length)throw Error(skipped.length?'No official GAs to update. No Official Handicap players need an event handicap estimate; use the estimate controls in Handicaps.':'No GA values were found to update.');
    return {changes,byOrder:oneColumn,skipped};
  }
  function planDeemedHandicaps(text, players) {
    const nameKey = name => key(String(name??'').normalize('NFKC').replace(/[‘’]/g,"'"));
    const names = new Map();
    for (const player of players) {
      const name = nameKey(player.name);
      names.set(name, [...(names.get(name)||[]),player]);
    }
    const input = rows(text).filter(row=>row.cells.some(Boolean));
    if (/^(?:full name|name|player(?: name)?)$/.test(key(input[0]?.cells[0])) &&
        /^(?:(?:deemed |playing |stated )?h(?:cp|andicap))$/.test(key(input[0]?.cells[1]))) input.shift();
    const errors=[], candidates=new Map(), seen=new Set();
    for (const {line,cells:fields} of input) {
      const [name,raw] = fields;
      const handicap = String(raw??'').replace(/−/g,'-');
      if (fields.length<2 || fields.slice(2).some(Boolean) || !name) {
        errors.push(`Row ${line}: paste Full Name and Handicap in two columns.`);
        continue;
      }
      if (!handicap || /^(?:no (?:official )?(?:hcp|handicap)|none)$/i.test(handicap)) continue;
      const matches = names.get(nameKey(name)) || [];
      const player = matches[0];
      if (matches.length!==1) {
        errors.push(`Row ${line}: ${matches.length ? 'More than one player matches' : 'No player matches'} “${name}”.`);
        continue;
      }
      const id=String(player.id);
      if (seen.has(id)) {
        candidates.delete(id);
        errors.push(`Row ${line}: ${player.name} appears more than once. Check their handicap and paste one row.`);
        continue;
      }
      seen.add(id);
      if (!player.eligible) {
        errors.push(`Row ${line}: ${player.name} already has an official GA.`);
        continue;
      }
      const value=handicap.startsWith('+') ? -Number(handicap.slice(1)) : Number(handicap);
      if (!/^[+-]?\d{1,2}$/.test(handicap) || value< -54 || value>54) {
        errors.push(`Row ${line}: enter a whole handicap from plus 54 to 54 for ${player.name}.`);
        continue;
      }
      candidates.set(id,{id,name:player.name,value:value||0});
    }
    return {changes:[...candidates.values()],errors};
  }
  function parseProvidedDraw(paste, players) {
    const input=rows(paste).filter(row=>row.cells.some(Boolean));
    const header=key(input[0]?.cells[0])==='hole'?input.shift().cells:null;
    const hasTitle=!header||['team','teamtitle','teamname'].includes(key(header[1]).replace(/\s+/g,''));
    if (!input.length) throw Error('Paste at least one team.');
    const names=new Map(), registrations=new Map(), slots=new Set(), used=new Set();
    for (const player of players) {
      const name=key(player.name), id=String(player.golfLink||'').trim();
      names.set(name,[...(names.get(name)||[]),player]);
      if(id) registrations.set(id,[...(registrations.get(id)||[]),player]);
    }
    const draw=input.map(({line,cells:fields})=>{
      const [slotText,...data]=fields;
      const name=hasTitle?data.shift():'';
      const [division,...members]=data;
      const slot=String(slotText).trim().replace(/^hole\s+/i,'').toUpperCase();
      if (!/^(?:[1-9]|1[0-8])[ABC]$/.test(slot)) throw Error('Row '+line+': enter a starting slot from 1A to 18C.');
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
  async function readHandicapFile(file) {
    const limit = 2 * 1024 * 1024;
    if (file.size > limit) throw Error("Choose a spreadsheet under 2 MB.");
    if (/\.csv$/i.test(file.name)) return file.text();
    if (!/\.xlsx$/i.test(file.name)) throw Error("Choose an Excel .xlsx or CSV file.");
    try {
      const bytes = await file.arrayBuffer();
      const zip = new DataView(bytes), decoder = new TextDecoder();
      const u16 = offset => zip.getUint16(offset, true);
      const u32 = offset => zip.getUint32(offset, true);
      let end = zip.byteLength - 22;
      while (end >= Math.max(0, zip.byteLength - 65557) &&
             (u32(end) !== 0x06054b50 || end + 22 + u16(end + 20) !== zip.byteLength)) end--;
      if (end < Math.max(0, zip.byteLength - 65557) || u16(end + 4) || u16(end + 6)) throw Error();
      const entries = new Map();
      let central = u32(end + 16);
      for (let index = 0; index < u16(end + 10); index++) {
        if (u32(central) !== 0x02014b50) throw Error();
        const length = u16(central + 28);
        const name = decoder.decode(new Uint8Array(bytes, central + 46, length));
        entries.set(name, {flags:u16(central + 8), method:u16(central + 10), size:u32(central + 20),
          expanded:u32(central + 24), offset:u32(central + 42)});
        central += 46 + length + u16(central + 30) + u16(central + 32);
      }
      const xml = async name => {
        const {flags, method, size, expanded, offset} = entries.get(name);
        if ((flags & 1) || expanded > limit || u32(offset) !== 0x04034b50 || ![0, 8].includes(method)) throw Error();
        const data = new Uint8Array(bytes, offset + 30 + u16(offset + 26) + u16(offset + 28), size);
        let text;
        if (method === 0) {
          if (data.length !== expanded) throw Error();
          text = decoder.decode(data);
        } else {
          const stream = new Blob([data]).stream().pipeThrough(new DecompressionStream("deflate-raw"));
          const reader = stream.getReader();
          const output = new Uint8Array(expanded);
          let length = 0;
          for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
            if (length + chunk.value.length > expanded) { await reader.cancel(); throw Error(); }
            output.set(chunk.value, length);
            length += chunk.value.length;
          }
          if (length !== expanded) throw Error();
          text = decoder.decode(output);
        }
        const document = new DOMParser().parseFromString(text, "application/xml");
        if (document.querySelector("parsererror")) throw Error();
        return document;
      };
      const workbook = await xml("xl/workbook.xml");
      const firstSheet = workbook.getElementsByTagNameNS("*", "sheet")[0];
      const relationshipId = [...firstSheet.attributes].find(attribute => attribute.localName === "id").value;
      const relationships = await xml("xl/_rels/workbook.xml.rels");
      const sheetLink = [...relationships.getElementsByTagNameNS("*", "Relationship")]
        .find(link => link.getAttribute("Id") === relationshipId && link.getAttribute("Type").endsWith("/worksheet"));
      if (!sheetLink || sheetLink.getAttribute("TargetMode") === "External") throw Error();
      const sheetPath = new URL(sheetLink.getAttribute("Target"), "https://workbook.invalid/xl/workbook.xml");
      if (sheetPath.origin !== "https://workbook.invalid") throw Error();
      const sheet = await xml(sheetPath.pathname.slice(1));
      const richText = node => [...node.getElementsByTagNameNS("*", "t")].map(part => part.textContent).join("");
      const strings = entries.has("xl/sharedStrings.xml")
        ? [...(await xml("xl/sharedStrings.xml")).getElementsByTagNameNS("*", "si")].map(richText) : [];
      const sheetRows = [...sheet.getElementsByTagNameNS("*", "row")];
      if (sheetRows.length > 2001) throw Error();
      return sheetRows.map(row => {
        const values = [];
        for (const cell of row.getElementsByTagNameNS("*", "c")) {
          const column = cell.getAttribute("r")?.match(/^[A-Z]{1,3}/)?.[0];
          if (!column) throw Error();
          const index = [...column].reduce((sum, letter) => sum * 26 + letter.charCodeAt(0) - 64, 0) - 1;
          if (index >= 40) throw Error();
          const type = cell.getAttribute("t");
          const raw = cell.getElementsByTagNameNS("*", "v")[0]?.textContent ?? "";
          const value = type === "s" ? strings[Number(raw)] : type === "inlineStr" ? richText(cell) : raw;
          if (value === undefined) throw Error();
          values[index] = value.replace(/[\r\n\t]+/g, " ");
        }
        return Array.from(values, value => '"' + (value ?? "").replace(/"/g, '""') + '"').join(",");
      }).join("\n");
    } catch {
      throw Error("Could not read the first worksheet. Save the handicap sheet as .xlsx or CSV, or paste the columns from Excel.");
    }
  }
  const api={cells,parseGa,parseRoster,planRoster,planGa,planDeemedHandicaps,parseProvidedDraw,readHandicapFile};if(typeof module!=='undefined'&&module.exports)module.exports=api;root.GolfSpreadsheetImport=api;
})(typeof window!=='undefined'?window:globalThis);
