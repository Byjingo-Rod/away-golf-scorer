import {startUpdateCheck} from './app-update.mjs';
import {mountPlayerList} from './player-list.mjs';
import {createGroupApi,validateAccountConfig} from './group-api.mjs';
import {rosterSnapshot,checkReplacement,savedPlayerForReplacement} from './corporate-roster-model.mjs';
startUpdateCheck();
const $=id=>document.getElementById(id),params=new URLSearchParams(location.search);
let editor,group,api,baseline=[],userId='',draftKey='',saving=false,writeVersion=0;
function status(text,error=false){$('corporateSaveStatus').textContent=text;$('corporateSaveStatus').classList.toggle('error',error);$('corporateSaveStatus').setAttribute('role',error?'alert':'status');}
function saveDraft(){if(!editor||!draftKey)return;try{localStorage.setItem(draftKey,JSON.stringify({...editor.draft(),writeVersion}));}catch{status('This device could not retain your new list. Keep this page open until it is saved online.',true);}}
async function refreshBaseline(){baseline=await api.players(group.id);$('currentRosterSummary').textContent=baseline.filter(p=>p.active).length+' current active players; allowance '+group.golfer_count+'. Your new list below starts empty. Changes apply only when Save New Player List succeeds.';}
try{
 const cfg=validateAccountConfig(window.GES_ACCOUNT_CONFIG),client=window.supabase.createClient(cfg.url,cfg.key,{global:{fetch:window.GolfCloudRequest?.fetch},auth:{storageKey:'golfEventScorerGroupAuth',persistSession:true,detectSessionInUrl:false,autoRefreshToken:true}});api=createGroupApi(client,cfg.url);
 const {data,error}=await client.auth.getUser();if(error||!data.user||data.user.is_anonymous)throw Error('Sign in through Groups & Organiser Accounts first.');userId=data.user.id;
 group=(await api.groups()).find(g=>g.id===params.get('group')&&g.enabled&&!g.archived_at&&g.setup_status==='active');if(!group)throw Error('Select an active group with organiser access.');
 $('backToGroup').href='planner.html?group='+encodeURIComponent(group.id);$('corporateHeading').textContent=group.name+' — New Player List';draftKey='gesCorporateRoster.v1:'+userId+':'+group.id;
 await refreshBaseline();let draft=null;try{draft=JSON.parse(localStorage.getItem(draftKey)||'null');}catch{throw Error('Your saved new-player draft could not be read. Keep it for recovery before starting again.');}
 writeVersion=draft?.writeVersion||0;editor=mountPlayerList($('corporatePlayers'),draft?.players||[],{optionalId:true,limit:group.golfer_count,showGa:true,preparePaste:rows=>rows.map(row=>{
  const saved=savedPlayerForReplacement(row,baseline);
  return saved?{...row,ga:saved.ga??null}:row;
 }),pasteText:draft?.playerPaste||'',onChange:()=>{writeVersion++;$('continueCorporateEvent').hidden=true;saveDraft();status('New list entered on this device. Save it online before event planning.');}});
 $('corporateEditor').hidden=false;$('corporateStatus').textContent=draft?'Your unfinished new-player list has been restored.':'Your existing group remains unchanged until you save this new list.';
 $('refreshCorporateCheck').onclick=async()=>{if(saving)return;try{await refreshBaseline();status('Saved-player check refreshed. Your new entries are retained; retry Save New Player List.');}catch(e){status(e.message,true);}};
 $('saveCorporatePlayers').onclick=async()=>{if(saving)return;saving=true;$('saveCorporatePlayers').disabled=true;$('refreshCorporateCheck').disabled=true;$('corporatePlayers').inert=true;const version=writeVersion;
  try{const list=editor.read(group.golfer_count).map(row=>{
   if(!savedPlayerForReplacement(row,baseline))return row;
   const {ga,...identity}=row;
   return identity;
  });if(!list.length)throw Error('Enter or paste the new player list first.');saveDraft();status('Saving the new active list and preserving earlier players…');await api.replacePlayers(group.id,list,rosterSnapshot(baseline));const saved=await api.players(group.id),count=checkReplacement(list,saved);baseline=saved;if(version===writeVersion)localStorage.removeItem(draftKey);status('Saved and checked online: '+count+' active players. Earlier player profiles and events are retained.');$('continueCorporateEvent').href='planner.html?group='+encodeURIComponent(group.id)+'&new=1&rosterReady=1';$('continueCorporateEvent').hidden=false;
  }catch(e){saveDraft();status((e.message||'Unable to save.')+' Your new list is retained on this device.',true);}finally{saving=false;$('corporatePlayers').inert=false;$('saveCorporatePlayers').disabled=false;$('refreshCorporateCheck').disabled=false;}
 };
}catch(e){$('corporateStatus').textContent=e.message;$('corporateEditor').hidden=true;}
