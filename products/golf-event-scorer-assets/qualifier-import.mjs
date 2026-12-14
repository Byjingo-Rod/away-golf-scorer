import {spreadsheetCells} from './player-list.mjs';

const normalized=value=>String(value??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase();
const aliases={
  seed:'seed',seedno:'seed',seednumber:'seed',rank:'seed',no:'seed',
  name:'name',fullname:'name',player:'name',playername:'name',qualifier:'name',
  firstname:'firstName',givenname:'firstName',lastname:'lastName',surname:'lastName',
  division:'division',grade:'division',email:'email',emailaddress:'email',
  qualifyinghandicap:'handicap',playinghandicap:'handicap',playinghandicaps:'handicap',playinghcp:'handicap',handicap:'handicap',handicaps:'handicap',hcp:'handicap',
  qualifyingscore:'score',qualifyingtotal:'score',score:'score',total:'score'
};
const qualifierLines=text=>String(text).split(/\r\n|[\r\n]/).filter(line=>line.trim());
const qualifierColumn=cell=>{
  if(cell==='#')return 'seed';
  const key=normalized(cell).replace(/[^a-z]/g,'');
  return Object.hasOwn(aliases,key)?aliases[key]:undefined;
};
const trainingColumns=['seed','firstName','lastName','score','email','handicap'];
const sameColumns=(left,right)=>left.length===right.length&&left.every((column,i)=>column===right[i]);
const qualifierCells=line=>!line.includes('\t')&&!line.includes(',')&&/\s{2,}/.test(line.trim())
  ?line.trim().split(/[^\S\r\n]{2,}/)
  :spreadsheetCells(line);
const hasQualifierHeadings=fields=>(fields.includes('name')&&
  (fields.length===1||fields.filter(field=>field&&!field.startsWith('unknown:')).length>=2))||
  (fields.includes('firstName')&&fields.includes('lastName'));

export function appendQualifierSheet(existing,incoming){
  const current=qualifierLines(existing),added=qualifierLines(incoming);
  if(!current.length)return incoming;
  if(!added.length)return existing;
  const signature=line=>qualifierCells(line).map(cell=>qualifierColumn(cell)??'unknown:'+normalized(cell));
  const before=signature(current[0]),after=signature(added[0]);
  const currentHeaded=hasQualifierHeadings(before),addedHeaded=hasQualifierHeadings(after);
  if(currentHeaded!==addedHeaded||(currentHeaded&&
    !sameColumns(before,after)))
    throw Error('To add rows, use the same column headings in the same order. For a corrected spreadsheet, choose Replace Existing Data.');
  return [...current,...added.slice(addedHeaded?1:0)].join('\n');
}

export const qualifierListKey=(user,group)=>'gesFirstMatchPlay:'+user+':'+group;
export function parseQualifierSheet(text,division=''){
  const lines=qualifierLines(text);
  let headings=null;
  const records=lines.flatMap((line,index)=>{
    const row=index+1,cells=qualifierCells(line),columns=cells.map(qualifierColumn);
    if(hasQualifierHeadings(columns)){
      if(index===0)headings=columns;
      else if(!headings||!sameColumns(headings,columns))
        throw Error('Row '+row+' contains different column headings. Use Clear paste box, then paste one qualifier list with one set of headings.');
      return [];
    }
    // Excel on a tablet can copy just the six selected columns without their header.
    const [seed,firstName,lastName,qualifyingScore,qualifierEmail,playingHandicap]=cells;
    const trainingRow=cells.length===trainingColumns.length&&/^\d+$/.test(seed)&&
      /[\p{L}]/u.test(firstName)&&/[\p{L}]/u.test(lastName)&&
      (!qualifyingScore||/^\d+(?:\.\d+)?$/.test(qualifyingScore))&&(!qualifierEmail||qualifierEmail.includes('@'))&&
      (!playingHandicap||/^[+-]?\d+$/.test(playingHandicap));
    if(!headings&&index===0&&trainingRow)headings=trainingColumns;
    if(headings){
      const fields=Object.fromEntries(headings.flatMap((heading,i)=>heading?[[heading,cells[i]||'']]:[]));
      return {...fields,name:fields.name||[fields.firstName,fields.lastName].filter(Boolean).join(' '),row};
    }
    const prefix=line.match(/^\s*(\d+)\s+/);
    const content=prefix?line.slice(prefix[0].length):line;
    const parts=spreadsheetCells(content);
    const emailAt=parts.findIndex(cell=>cell.includes('@'));
    const aligned=parts.length===1?content.match(/^(.+?)\s+([^\s]+@[^\s]+)(?:\s+(\S+))?$/)?.slice(1):null;
    const [name,email='',handicap='',score='']=emailAt>0
      ?[parts.slice(0,emailAt).filter(Boolean).join(' '),...parts.slice(emailAt)]
      :aligned||parts;
    return {seed:prefix?.[1],name,email,handicap,score,row};
  }).filter(row=>!division||!row.division||normalized(row.division)===normalized(division));
  if(!records.length&&lines.length)throw Error('No qualifier rows match this division. Check its name against the Division column.');
  const ranked=records.filter(row=>row.seed);
  if(ranked.some(row=>!/^\d+$/.test(row.seed)||Number(row.seed)<1))throw Error('Use positive whole numbers in the Seed column.');
  if(ranked.length===records.length){
    if(division&&new Set(ranked.map(row=>Number(row.seed))).size!==ranked.length)throw Error('A seed appears twice in this division. Use Clear paste box and paste the list once.');
    records.sort((a,b)=>Number(a.seed)-Number(b.seed)||a.row-b.row);
  }else if(ranked.length)throw Error('Enter a seed for every row or leave the Seed column blank to use sheet order.');
  return records;
}
