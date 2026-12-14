// Match the roster import's identity rules without replacing saved Golf IDs.
const nameKey=v=>String(v||'').trim().replace(/\s+/g,' ').toLocaleLowerCase();
const idKey=v=>String(v||'').replace(/\s+/g,'').toLocaleLowerCase();
export function rosterSignature(rows){
 const entries=rows.map(p=>[nameKey(p.firstName),nameKey(p.lastName),idKey(p.registration),!!p.noOfficialHandicap,p.gaCategory||'',String(p.email??'').trim(),String(p.ga??'').trim()]);
 return JSON.stringify(entries.filter(entry=>entry.some(Boolean)).sort((a,b)=>JSON.stringify(a).localeCompare(JSON.stringify(b))));
}
export function playerSavePlan(incoming,saved,limit){
 const pool=saved.map(p=>({id:p.id,name:p.name,registration:p.details?.registration||'',active:p.active!==false}));let added=0;const conflicts=[];
 for(const row of incoming){const name=[row.firstName,row.lastName].join(' '),registration=row.registration||'';
  const byId=registration?pool.filter(p=>idKey(p.registration)===idKey(registration)):[];
  const candidates=byId.length?byId:pool.filter(p=>nameKey(p.name)===nameKey(name)&&(!registration||!p.registration));
  if(candidates.length>1)throw Error(name+' matches more than one saved player. Check their Golf IDs in Group Players.');
  if(candidates.length===1){if(!candidates[0].active)throw Error(name+' is inactive. Reactivate them in Group Players first.');if(!candidates[0].registration&&registration)candidates[0].registration=registration;continue;}
  const sameName=pool.filter(p=>nameKey(p.name)===nameKey(name)&&p.registration&&registration&&idKey(p.registration)!==idKey(registration));
  if(sameName.length)conflicts.push(name+' (entered '+registration+'; saved '+sameName.map(p=>p.registration).join(', ')+')');
  pool.push({name,registration,active:true});added++;
 }
 const total=pool.filter(p=>p.active).length;
 if(total>limit)throw Error('Not saved: this list would leave '+total+' active players, above the approved '+limit+'. The group currently has '+saved.filter(p=>p.active!==false).length+' saved players. '+(conflicts.length?'Different Golf IDs would add separate players: '+conflicts.join('; ')+'. Check these entries against Group Players.':'Some saved players are not in this list. Move any no-longer-needed players to inactive, or request a higher allowance.')+' Your entered list is retained on this device.');
 return {total,added};
}
export function verifyPlayerSave(incoming,saved){
 for(const row of incoming){const match=saved.filter(p=>p.active!==false&&(row.registration?idKey(p.details?.registration)===idKey(row.registration):nameKey(p.name)===nameKey(row.firstName+' '+row.lastName)&&(!row.noOfficialHandicap||!p.details?.registration)));
 if(match.length!==1||row.gaCategory&&match[0].details?.gaCategory!==row.gaCategory||row.email&&match[0].details?.email!==row.email||row.ga!=null&&Number(match[0].ga)!==row.ga)throw Error('The online save could not be confirmed for '+row.firstName+' '+row.lastName+'. Keep this page open and retry Save Player List.');}
 return saved.filter(p=>p.active!==false).length;
}

export function saveNamedPlayerGroup(storage,groupId,name,playerIds){
 const key='golfEventScorer13:'+groupId;
 const state=JSON.parse(storage.getItem(key)||'null')||{players:[],courses:[],event:null,template:null};
 const lists=Array.isArray(state.playerLists)?state.playerLists:[];
 const existing=lists.find(list=>nameKey(list.name)===nameKey(name));
 const sortedIds=ids=>JSON.stringify([...ids].map(String).sort());
 if(existing){
  if(sortedIds(existing.playerIds||[])===sortedIds(playerIds))return existing;
  throw Error('A Player’s Group with that name already exists. Choose a different name or edit it in Players.');
 }
 const now=new Date().toISOString();
 const list={id:crypto.randomUUID(),name,playerIds,createdAt:now,updatedAt:now};
 storage.setItem(key,JSON.stringify({...state,playerLists:[...lists,list]}));
 return list;
}
