export const rosterSnapshot=players=>players.map(p=>({id:p.id,revision:p.revision,active:p.active})).sort((a,b)=>a.id<b.id?-1:a.id>b.id?1:0);
export function checkReplacement(incoming,saved){
 const active=saved.filter(p=>p.active);if(active.length!==incoming.length)throw Error('The replacement count could not be confirmed online. Keep this page open and check again.');
 for(const row of incoming){const matches=active.filter(p=>row.registration?String(p.details?.registration||'')===row.registration:!p.details?.registration&&p.name.trim().toLowerCase()===(row.firstName+' '+row.lastName).trim().toLowerCase());if(matches.length!==1||row.gaCategory&&matches[0].details?.gaCategory!==row.gaCategory||row.ga!=null&&(matches[0].ga==null||Number(matches[0].ga)!==row.ga))throw Error('The saved player could not be confirmed: '+row.firstName+' '+row.lastName+'. Your entered list is retained.');}
 return active.length;
}

const nameKey=value=>value.trim().replace(/\s+/g,' ').toLowerCase();
const registrationKey=value=>String(value??'').replace(/\s/g,'').toLowerCase();

export function savedPlayerForReplacement(row,baseline){
 const name=nameKey(row.firstName+' '+row.lastName),registration=registrationKey(row.registration);
 const byRegistration=registration?baseline.filter(player=>registrationKey(player.details?.registration)===registration):[];
 const matches=byRegistration.length?byRegistration:baseline.filter(player=>nameKey(player.name)===name&&(!registration||!registrationKey(player.details?.registration)));
 if(matches.length>1)throw Error(row.firstName+' '+row.lastName+' matches multiple saved players. Check Golf IDs.');
 const match=matches[0];
 if(match&&byRegistration.length&&nameKey(match.name)!==name)throw Error('Golf ID '+row.registration+' is already saved under a different name.');
 return match;
}
