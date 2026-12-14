// Check the installed app against the served release without reloading an editor
// or a scorecard. A saved draft/score remains available while an update waits.
function waitForWorker(worker, states) {
 return new Promise((resolve,reject)=>{
  let timer;
  const finish=error=>{clearTimeout(timer);worker.removeEventListener('statechange',changed);error?reject(error):resolve();};
  const changed=()=>{if(worker.state==='redundant')finish(new Error('The release download did not complete.'));else if(states.includes(worker.state))finish();};
  worker.addEventListener('statechange',changed);
  timer=setTimeout(()=>finish(new Error('The update is still downloading. Try again shortly.')),30000);
  changed();
 });
}
export async function activateInstalledUpdate(registration){
 await registration.update();
 const worker=registration.waiting||registration.installing;
 if(!worker)return false;
 await waitForWorker(worker,['installed','activated']);
 if(worker.state==='activated')return true;
 const activated=waitForWorker(worker,['activated']);
 worker.postMessage({type:'ACTIVATE_UPDATE'});
 await activated;
 return true;
}
export function startUpdateCheck({beforeJoin=false}={}){
 let busy=false;
 async function check(activateBeforeJoin=false){
  if(busy||document.hidden||!navigator.onLine)return;busy=true;
  try{
   const response=await fetch('./build-info.json',{cache:'no-store',signal:AbortSignal.timeout(5000)});if(!response.ok)return;
   const latest=(await response.json()).productVersion,current=document.querySelector('meta[name="app-version"]')?.content||document.querySelector('.ges-release-version')?.textContent?.replace('Version ','').trim();
   if(!latest||!current||latest===current)return;
   let panel=document.getElementById('gesUpdateNotice');if(panel)return;
   panel=document.createElement('aside');panel.id='gesUpdateNotice';panel.setAttribute('role','status');panel.style.cssText='padding:12px;background:#fff1c2;color:#17324d;font-size:16px';
   const note=document.createElement('span');note.textContent='App update '+latest+' is available. Save your work before loading it. ';
   const updateBlocked=(manual=false)=>document.getElementById('wizardShade')?.classList.contains('open')||
    document.querySelector('.playerScorecard')||window.GES_UPDATE_BLOCKED?.({manual});
   const showBlocked=reason=>{
    note.textContent=(typeof reason==='string'?reason:'Finish saving your draft or scorecard, then return here to load the update.')+' ';
   };
   const button=document.createElement('button');button.type='button';button.textContent='Load update';button.onclick=async()=>{
    const blocked=updateBlocked(true);
    if(blocked){showBlocked(blocked);return;}
    button.disabled=true;
    try{
     const registration=await navigator.serviceWorker?.getRegistration?.('./');
     const beforeActivation=updateBlocked(true);
     if(beforeActivation){showBlocked(beforeActivation);return;}
     if(registration)await activateInstalledUpdate(registration);
     const beforeReload=updateBlocked(true);
     if(beforeReload){showBlocked(beforeReload);return;}
     location.reload();
    }catch(error){note.textContent=(error.message||'The update could not load. Reconnect and try again.')+' ';}
    finally{button.disabled=false;}
   };
   panel.append(note,button);document.body.prepend(panel);
   if(activateBeforeJoin&&!updateBlocked()){
    const registration=await navigator.serviceWorker?.getRegistration?.('./');
    if(registration&&!updateBlocked()&&await activateInstalledUpdate(registration)){
     // Keep the invitation URL and its code while switching the cached release.
     if(!updateBlocked()){location.reload();return true;}
    }
   }
  }catch{/* Offline use keeps the current app and local changes. */}finally{busy=false;}
 }
 setInterval(()=>void check(),60000);
 document.addEventListener('visibilitychange',()=>{if(!document.hidden)void check();});
 return check(beforeJoin);
}
