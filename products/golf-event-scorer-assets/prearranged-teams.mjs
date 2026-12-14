// Resolve a supplied draw against the selected field; never create or edit players.
const normal=value=>String(value??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase('en-AU');
const header=value=>normal(value).replace(/[^a-z0-9]/g,'');
const ids=new Set(['golflink','golflinknumber','golflinkno','golfid','golflinkid','gl','glnumber']);
const names=new Set(['name','player','playername','fullname','golfer','golfername']);
const firsts=new Set(['firstname','givenname']),lasts=new Set(['lastname','surname','familyname']);
export function formatGa(value){
 if(value==null||String(value).trim()===''||!Number.isFinite(Number(value)))return 'GA not entered';
 const n=Number(value);return n<0?'+'+String(Math.abs(n)):String(n);
}
export function parseTeamList(text,players,{noPartnerId='system-no-partner',ambrose=false}={}){
 if(!players.length)throw Error('Select players for this day before importing teams.');
 const lines=String(text??'').replace(/^\uFEFF/,'').split(/\r?\n/).map((text,i)=>({cells:text.split('\t').map(x=>x.trim().replace(/^"(.*)"$/,'$1')),line:i+1})).filter(row=>row.cells.some(Boolean));
 if(!lines.length)throw Error('Paste the players in team order first.');
 if(lines.length>200)throw Error('This list is too long. Paste only the selected day’s players.');
 const columns=lines[0].cells.map(header),hasHeader=columns.some(c=>names.has(c)||ids.has(c)||firsts.has(c)||lasts.has(c));
 const column=set=>columns.findIndex(c=>set.has(c));
 const layout=hasHeader?{name:column(names),golf:column(ids),first:column(firsts),last:column(lasts),team:column(new Set(["team","teamnumber","teamno"]))}:null;
 if(layout&&layout.name<0&&layout.golf<0&&(layout.first<0||layout.last<0))throw Error('Use Name, or First Name and Last Name, and optionally GolfLink column headings.');
 if(hasHeader)lines.shift();
 const roster=players.map(p=>({...p,id:String(p.id)})),ordered=[],numbered=new Map(),seen=new Set(),errors=[];
 const golfKey=value=>String(value??'').replace(/\s/g,'');
 for(const row of lines){
  const cells=row.cells;let name='',golf='';
  if(layout){name=layout.name>=0?cells[layout.name]||'':[cells[layout.first],cells[layout.last]].filter(Boolean).join(' ');golf=layout.golf>=0?cells[layout.golf]||'':'';}
  else if(cells.length===1){if(/^\d+$/.test(cells[0]))golf=cells[0];else name=cells[0];}
  else if(cells.length===2){if(/^\d+$/.test(cells[1]))[name,golf]=cells;else if(/^\d+$/.test(cells[0]))[golf,name]=cells;else name=cells.join(' ');}
  else {errors.push(`Row ${row.line}: include column headings when pasting more than two columns.`);continue;}
  let team;
  if(layout?.team>=0){
   const match=/^(?:team\s+)?(\d+)$/i.exec(cells[layout.team]||'');
   team=match?Number(match[1]):0;
   if(!Number.isSafeInteger(team)||team<1){errors.push(`Row ${row.line}: enter a team number such as Team 1.`);continue;}
  }
  if(team===undefined&&['no partner','missing player'].includes(normal(name))&&!golf){ordered.push(noPartnerId);continue;}
  const matches=roster.filter(p=>golf?golfKey(p.golfLink)&&golfKey(p.golfLink)===golfKey(golf):normal(p.name)===normal(name));
  const label=name||golf||'blank player';
  if(matches.length!==1){errors.push(`Row ${row.line}: ${label} ${matches.length?'matches more than one selected player; include GolfLink':'is not in the selected players for this day'}.`);continue;}
  const player=matches[0];
  if(golf&&name&&normal(name)!==normal(player.name)){errors.push(`Row ${row.line}: the name and GolfLink do not match the same selected player.`);continue;}
  if(seen.has(player.id)){errors.push(`Row ${row.line}: ${player.name} is listed twice.`);continue;}
  seen.add(player.id);
  if(team===undefined)ordered.push(player.id);
  else{
   if(!numbered.has(team))numbered.set(team,[]);
   numbered.get(team).push(player.id);
  }
 }
 const missing=roster.filter(p=>!seen.has(p.id));
 if(missing.length)errors.push(`Missing selected players: ${missing.map(p=>p.name).join(', ')}.`);
 if(errors.length)throw Error(errors.join('\n'));
 if(numbered.size){
  const groups=[...numbered].sort(([a],[b])=>a-b).map(([,group])=>group);
  if(groups.length!==Math.ceil(roster.length/4)||groups.some(g=>g.length<3||g.length>4))
   throw Error('Use three or four players per team and keep the planned number of teams.');
  return groups.map(g=>g.length===3&&!ambrose?[...g,noPartnerId]:g);
 }
 if(ordered.length%4===3)ordered.push(noPartnerId);
 if(ordered.length%4)throw Error('Each team needs four positions. For a three-player team, put No Partner in its missing position.');
 const groups=Array.from({length:ordered.length/4},(_,i)=>ordered.slice(i*4,i*4+4));
 if(groups.length!==Math.ceil(roster.length/4)||groups.some(g=>g.filter(id=>id!==noPartnerId).length<3))throw Error('Use groups of four, or three players and No Partner. Keep the planned number of teams.');
 return ambrose?groups.map(g=>g.filter(id=>id!==noPartnerId)):groups;
}
