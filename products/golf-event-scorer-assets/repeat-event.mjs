// Retain a repeat request before network I/O, so a lost response/reload reuses the same new draft.
export function prepareRepeatRequest(storage,userId,sourceId,name,date,newId=()=>crypto.randomUUID()) {
 name=String(name||'').trim();
 if(!name||name.length>120||!/^\d{4}-\d{2}-\d{2}$/.test(date)||Number.isNaN(Date.parse(date))||new Date(date).toISOString().slice(0,10)!==date)throw Error('Enter an event name and a valid start date (YYYY-MM-DD).');
 const key='gesRepeatIntent:'+userId+':'+sourceId;
 let prior;try{prior=JSON.parse(storage.getItem(key)||'null');}catch{throw Error('The saved next-event request could not be read. Keep the original saved data and reopen your event list.');}
 const request=prior?.name===name&&prior?.date===date&&prior?.requestId?prior:{name,date,requestId:newId()};
 try{storage.setItem(key,JSON.stringify(request));}catch{throw Error('The next-event request was not saved on this device. Keep this page open and retry.');}
 return request;
}
