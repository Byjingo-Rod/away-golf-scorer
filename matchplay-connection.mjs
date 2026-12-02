import {resultBasis} from './matchplay-command-basis.mjs';
export function createMatchplayConnection({request,storage,key,playerSide,onState=()=>{},onStatus=()=>{}}){
 let saved=JSON.parse(storage.getItem(key)||'{"revision":null,"queue":[]}'),busy=false,stopped=false,work=null;
 const persist=()=>storage.setItem(key,JSON.stringify(saved));
 function field(c,state){const side=playerSide?.(state,c.key);return !side?null:c.kind==='own'?(side==='a'?'selfA':'selfB'):(side==='a'?'markerB':'markerA');}
 function projected(){
  const state=structuredClone(saved.state);
  for(const command of saved.queue){
   const match=state.matches[command.key];
   if(!match)continue;
   if(command.operation==='score'){
    const target=field(command,state);
    const row=match.holes[command.hole]??={};
    if(target&&!row.concededTo&&!row.pendingConcession)row[target]=command.value;
   }else if(command.operation==='concede_hole'){
    const row=match.holes[command.hole]??={};
    if(!row.concededTo&&!row.pendingConcession){
     const by=command.by;
     row.pendingConcession={by,to:by==='a'?'b':'a',recordedBy:by};
    }
   }
  }
  return state;
 }
 function publish(){if(saved.state)onState({revision:saved.revision,state:projected(),pending:saved.queue.length});}
 function install(snapshot){saved.revision=snapshot.revision;saved.state=snapshot.state;persist();publish();}
 async function refresh(){if(busy||stopped||saved.queue.length)return false;busy=true;try{work=request('read');install(await work);return true;}finally{busy=false;work=null;}}
 async function flush(){
  if(stopped)return;if(busy){try{await work;}catch{}if(busy)await Promise.resolve();return flush();}
  busy=true;
  try{while(saved.queue.length&&!stopped){
   const entry=saved.queue[0];onStatus('sending');
   if(entry.expectedRevision==null){entry.expectedRevision=saved.revision;persist();}
   let result;
   try{work=request('command',entry);result=await work;}
   catch(error){
    switch(error.code){
     case 'unauthenticated':onStatus('signin');break;
     case 'scoring_not_open':onStatus('pending',error.code);break;
     case 'server_error':
     case undefined:onStatus('pending');break;
     default:onStatus('conflict');
    }
    throw error;
   }
   saved.queue.shift();install(result);onStatus(saved.queue.length?'pending':'connected');
  }}finally{busy=false;work=null;}
 }
 return {refresh,flush,restore:publish,
  matchConcessionPending:key=>saved.queue.some(c=>c.key===key&&c.operation==='concede_match'),
  async enqueue(command,{background=false,defer=false}={}){
   if(saved.revision==null)throw Error('Load the current match before entering scores.');
   const item={...command,requestId:crypto.randomUUID()},state=projected();
   if(item.operation==='score'){const f=field(item,state);if(f)item.baseValue=state.matches[item.key].holes[item.hole]?.[f]??null;}
   if(item.operation==='confirm_result')item.basis=resultBasis(state,item.key);
   if(item.operation==='confirm_concession')item.basis=JSON.stringify(state.matches[item.key].holes[item.hole]?.pendingConcession||null);
   saved.queue.push(item);try{persist();}catch(error){saved.queue.pop();throw error;}
   publish();if(defer)return;onStatus('pending');
   if(background){if(!busy)void flush().catch(()=>{});return;}
   await flush();
  },
  async reviewConflict(){if(busy)throw Error('Wait for the current save to finish.');return {pending:structuredClone(saved.queue),latest:await request('read')};},
  async discardPendingAndReload(requestId){
   if(busy)throw Error('Wait for the current save to finish.');
   if(!requestId||saved.queue[0]?.requestId!==requestId)
    throw Error('Compare the current unsent entry before removing it.');
   busy=true;
   try{
    work=request('read');
    const latest=await work,previous=structuredClone(saved);
    saved.queue.shift();
    try{install(latest);}catch(error){saved=previous;throw error;}
    onStatus(saved.queue.length?'pending':'connected');
   }finally{busy=false;work=null;}
  },
  stop(){stopped=true;},get pending(){return saved.queue.length;},get revision(){return saved.revision;}
 };
}
