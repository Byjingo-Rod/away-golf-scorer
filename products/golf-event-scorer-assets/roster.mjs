import {mountPlayerList,handicapLabel} from './player-list.mjs';
import {createGroupApi,validateAccountConfig} from './group-api.mjs';
import {states,streetTypes,playerDetails,matches,saveArguments} from './roster-model.mjs';
const $=id=>document.getElementById(id),esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let quickPlayers=null;
function closeQuickPlayers(){quickPlayers?.dispose();quickPlayers=null;$('quickPlayerPanel').hidden=true;}
let client,api,groups=[],selected='',players=[],editing=null,pendingInactive=null,busy=false,generation=0;
const rosterSelection=new Set();
let selectingRoster=false, pendingRosterRemoval=[];
function resetRosterSelection(){
 selectingRoster=false;
 rosterSelection.clear();
 pendingRosterRemoval=[];
 $('rosterRemovalDialog').close();
}
function updateRosterSelectionControls(){
 const toggle=$('toggleRosterSelection'), review=$('reviewRosterRemoval');
 toggle.setAttribute('aria-pressed',String(selectingRoster));
 toggle.textContent=selectingRoster?'Cancel Selection':'Select Players to Delete';
 $('selectMatchingRoster').hidden=!selectingRoster;
 review.hidden=!selectingRoster||!rosterSelection.size;
 review.textContent='Review Deletion ('+rosterSelection.size+')';
}
function rosterPlayerCheckbox(player){
 const box=document.createElement('input');
 box.type='checkbox';
 box.checked=rosterSelection.has(player.id);
 box.setAttribute('aria-label','Select '+player.name+' for deletion');
 box.onchange=()=>{
  if(box.checked)rosterSelection.add(player.id);
  else rosterSelection.delete(player.id);
  updateRosterSelectionControls();
 };
 return box;
}
function reviewRosterRemoval(rows){
 if(!rows.length)return;
 pendingRosterRemoval=rows;
 $('rosterRemovalSummary').textContent='Group: '+groups.find(group=>group.id===selected)?.name+' · '+rows.length+' selected';
 $('rosterRemovalNames').replaceChildren(...rows.map(player=>{
  const item=document.createElement('li');
  item.textContent=player.name+' · '+(player.active?'Active':'Inactive');
  return item;
 }));
 $('rosterRemovalDialog').showModal();
}
$('toggleRosterSelection').onclick=()=>{
 selectingRoster=!selectingRoster;
 rosterSelection.clear();
 render();
};
$('selectMatchingRoster').onclick=()=>{
 for(const player of players.filter(row=>matches(row,$('rosterSearch').value)))rosterSelection.add(player.id);
 render();
};
$('reviewRosterRemoval').onclick=()=>reviewRosterRemoval(players.filter(row=>rosterSelection.has(row.id)));
$('cancelRosterRemoval').onclick=()=>$('rosterRemovalDialog').close();
$('confirmRosterRemoval').onclick=()=>action(async()=>{
 const token=generation, group=selected, rows=pendingRosterRemoval;
 let count;
 try{count=await api.removeRosterPlayers(group,rows);}
 catch(error){$('rosterRemovalDialog').close();throw error;}
 if(token!==generation||selected!==group)return;
 const removed=new Set(rows.map(player=>player.id));
 players=players.filter(player=>!removed.has(player.id));
 resetRosterSelection();
 hideEditor();
 render();
 message(count+' player profiles removed. Customer details and historical results kept.');
});
function message(text,error=false){$('rosterMessage').textContent=text;$('rosterMessage').classList.toggle('error',error);}
function hideEditor(){editing=null;pendingInactive=null;$('onlineEditor').hidden=true;$('onlineEditor').replaceChildren();$('inactiveConfirmation').hidden=true;}
function clear(){resetRosterSelection();closeQuickPlayers();generation++;players=[];groups=[];selected='';hideEditor();['activeRoster','inactiveRoster','rosterGroup'].forEach(id=>$(id).replaceChildren());['rosterAccount','onlineRoster'].forEach(id=>$(id).hidden=true);}
async function action(fn){if(busy)return;busy=true;document.querySelectorAll('button').forEach(b=>b.disabled=true);try{await fn();}catch(e){message(e.message||'Unable to connect. Your form has been kept open. Please try again.',true);}finally{busy=false;document.querySelectorAll('button').forEach(b=>b.disabled=false);}}
function button(parent,label,fn){const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>action(fn);parent.append(b);}
function render(){updateRosterSelectionControls();const g=groups.find(g=>g.id===selected);if(g)$('rosterAllowance').textContent=players.filter(p=>p.active).length+' / '+g.golfer_count+' approved active golfers';const search=$('rosterSearch').value;['activeRoster','inactiveRoster'].forEach(id=>$(id).replaceChildren());for(const active of [true,false]){const list=$(active?'activeRoster':'inactiveRoster'),rows=players.filter(p=>p.active===active&&matches(p,search));if(!rows.length){list.textContent=search?'No matching players.':'No players yet.';continue;}for(const p of rows){const row=document.createElement('div');row.className='roster-entry';const name=document.createElement('div');const open=document.createElement('button');open.type='button';open.className='player-name-link';open.textContent=[p.name,p.details?.nickname?`(${p.details.nickname})`:''].filter(Boolean).join(' ');open.onclick=()=>edit(p);const detail=document.createElement('small');detail.textContent=handicapLabel(p.details||{})+(p.details?.gaCategory==='women'?' · F':p.details?.gaCategory==='men'?' · M':' · Sex not set');if(selectingRoster)name.append(rosterPlayerCheckbox(p));name.append(open,detail);const controls=document.createElement('div');button(controls,'Player Details',()=>edit(p));if(active)button(controls,'Move to Inactive Player List',()=>askInactive(p));else button(controls,'Reactivate',()=>setActive(p,true));button(controls,'Delete Player',()=>deletePlayer(p));row.append(name,controls);list.append(row);}}}
async function refresh(){closeQuickPlayers();const token=++generation;hideEditor();$('onlineRoster').hidden=true;players=[];render();const {data,error}=await client.auth.getUser();if(token!==generation)return;if(error||!data.user||data.user.is_anonymous){clear();message('Sign in through Groups & Organiser Accounts to access your online players.');return;}
 const next=await api.groups();if(token!==generation)return;groups=next.filter(g=>g.enabled&&g.setup_status==='active');$('rosterGroup').replaceChildren();groups.forEach(g=>{const o=document.createElement('option');o.value=g.id;o.textContent=g.name;$('rosterGroup').append(o);});$('rosterAccount').hidden=false;
 const desired=selected||new URL(location.href).searchParams.get('group')||sessionStorage.getItem('gesSelectedGroup');selected=groups.some(g=>g.id===desired)?desired:groups[0]?.id||'';
 if(!selected){message('There are no activated groups available. The owner must approve access and activate your setup first.');return;}$('rosterGroup').value=selected;await loadPlayers();}
async function loadPlayers(){resetRosterSelection();closeQuickPlayers();const token=++generation,group=selected;hideEditor();players=[];render();$('onlineRoster').hidden=true;const rows=await api.players(group);if(token!==generation||selected!==group)return;players=rows;sessionStorage.setItem('gesSelectedGroup',group);document.querySelectorAll('.back-planning').forEach(link=>link.href='groups.html?group='+encodeURIComponent(group)+'#organiserHome');const g=groups.find(g=>g.id===group);$('rosterHeading').textContent=g.name+' · Group Players';$('onlineInstructions').textContent=(g.golfer_count?`You have indicated you have ${g.golfer_count} players in your golf group. `:'')+'Record each golfer’s name and Golf ID / GolfLink Number, or choose No Official Handicap. Tap a player’s name to reopen their saved details.';$('onlineRoster').hidden=false;const used=players.filter(p=>p.active).length;$('rosterAllowance').textContent=used+' / '+g.golfer_count+' approved active golfers';render();message('Players loaded from your group’s online records.');const target=new URL(location.href).searchParams.get('player'),row=players.find(p=>p.id===target);if(row)edit(row);}
function field(label,id,value='',attributes=''){return `<label>${label}<input id="${id}" value="${esc(value)}" ${attributes}></label>`;}
function retainedIndividualScores(result){
 if(Array.isArray(result.individualScores))return result.individualScores;
 const rounds=result.rounds||[];
 const scores=rounds.filter(round=>round.eligible).flatMap(round=>
  round.players.map(p=>({...p,day:round.day,date:round.date,score:p.points,scoring:'Stableford points'})));
 const grossScores=new Map();
 for(const competition of result.competitions||[]){
  if(!['strokeGross','strokeNet'].includes(competition.type))continue;
  const round=rounds.find(r=>r.day===competition.day);
  if(!round||round.cancelled)continue;
  for(const row of competition.rows||[]){
   if(row.thru!==18||!Number.isFinite(row.grossTotal))continue;
   const id=round.players.find(p=>String(p.sourceId)===String(row.id))?.id??row.id;
   grossScores.set(round.day+':'+id,{id,day:round.day,date:round.date,score:row.grossTotal,scoring:'Gross strokes',handicap:row.handicap});
  }
 }
 return scores.filter(p=>!grossScores.has(p.day+':'+p.id)).concat([...grossScores.values()]);
}
function attachPlayerHistory(playerId){
 const panel=document.createElement('details');
 const summary=document.createElement('summary');
 summary.textContent='Past individual results';
 const body=document.createElement('div');
 panel.append(summary,body);
 $('onlineEditor').append(panel);
 const group=selected;
 panel.ontoggle=async()=>{
  if(!panel.open||panel.dataset.loaded)return;
  panel.dataset.loaded='true';
  body.textContent='Loading finished results…';
  try{
   const results=await api.awardedHistory(group);
   if(!panel.isConnected||selected!==group)return;
   const history=(results||[]).filter(result=>result?.finishedAt&&!result.referenceOnly).flatMap(result=>
    retainedIndividualScores(result).filter(score=>String(score.id)===String(playerId)&&Number.isFinite(score.score))
     .map(score=>({...score,eventName:result.name})));
   body.replaceChildren();
   if(!history.length){body.textContent='No retained individual scores for this player.';return;}
   const list=document.createElement('ul');
   for(const score of history.sort((a,b)=>String(b.date).localeCompare(String(a.date)))){
    const line=document.createElement('li');
    const date=String(score.date||'');
    const handicap=typeof score.handicap==='number'?(score.handicap<0?'+'+Math.abs(score.handicap):score.handicap):'';
    line.textContent=[score.eventName,date.split('-').reverse().join('/'),'Day '+score.day,score.score+' '+score.scoring.toLowerCase(),handicap!==''?'Playing hcp '+handicap:''].filter(Boolean).join(' · ');
    list.append(line);
   }
   body.append(list);
  }catch{delete panel.dataset.loaded;body.textContent='Could not load past results. Close and reopen this section to retry.';}
 };
}
function edit(row){closeQuickPlayers();pendingInactive=null;$('inactiveConfirmation').hidden=true;editing=structuredClone(row||{id:crypto.randomUUID(),revision:0,active:true,ga:null});const p=playerDetails(editing),a=p.addressDetails;const state=states.find(([c,n])=>[c.toLowerCase(),n.toLowerCase()].includes(String(a.state||'').toLowerCase()))?.[0]||a.state||'';
 $('onlineEditor').innerHTML=`<h2>Player Details</h2><p>Enter the player’s name and add other details as they become available.</p><form id="saveOnlinePlayer"><div class="gesNameFields">${field('First Name','onlineFirst',p.firstName,'required maxlength="80" autocomplete="given-name"')}${field('Last Name','onlineLast',p.lastName,'required maxlength="80" autocomplete="family-name"')}</div><label>Male/Female<select id="onlineGaCategory"><option value="">Choose</option><option value="men" ${p.gaCategory==='men'?'selected':''}>Male</option><option value="women" ${p.gaCategory==='women'?'selected':''}>Female</option></select></label>${field('Nick Name','onlineNick',p.nickname,'maxlength="80"')}<label>Golf ID / GolfLink Number<select id="onlineHandicapStatus"><option value="">Unknown</option><option value="insert" ${p.registration?'selected':''}>Insert</option><option value="none" ${p.noOfficialHandicap===true?'selected':''}>No Official Handicap</option></select><input id="onlineRegistration" value="${esc(p.registration)}" maxlength="80" inputmode="numeric" pattern="[0-9]+"></label><label>GA Handicap<input id="onlineGa" type="number" min="0" max="54" step="0.1" inputmode="decimal" value="${editing.ga != null ? esc(Math.abs(editing.ga)) : ''}"></label><label class="plusCheck"><input id="onlineGaPlus" type="checkbox" ${editing.ga < 0 ? 'checked' : ''}> Plus GA Handicap</label>${field('Stated playing handicap','onlineStated',p.stated??'','type="number" min="-20" max="54" step="1"')}${field('Cell Phone No','onlinePhone',p.cellPhone,'type="tel" maxlength="80" autocomplete="tel"')}${field('Email Address','onlineEmail',p.email,'type="email" maxlength="254" autocomplete="email"')}<fieldset class="gesAddressFields"><legend>Address</legend><div class="gesHouseNumber">${field('House/Apt No','onlineHouse',a.houseNo,'maxlength="80"')}</div><div class="gesStreetRow">${field('Street Name','onlineStreet',a.streetName,'maxlength="160"')}<label>Street Type<select id="onlineType"><option value="">Choose</option>${streetTypes.map(t=>`<option ${a.streetType===t?'selected':''}>${t}</option>`).join('')}</select></label></div><label id="onlineOtherLabel" hidden>Other — please insert<input id="onlineOther" maxlength="80" value="${esc(a.otherStreetType)}"></label>${field('Suburb','onlineSuburb',a.suburb,'maxlength="160" autocomplete="address-level2"')}<div class="gesStateRow"><label>State<select id="onlineState"><option value="">Choose</option>${states.map(([c,n])=>`<option value="${c}" ${state===c?'selected':''}>${c} — ${n}</option>`).join('')}${state&&!states.some(([c])=>c===state)?`<option value="${esc(state)}" selected>${esc(state)} (saved)</option>`:''}</select></label>${field('Post Code','onlinePostCode',a.postCode,'maxlength="20" inputmode="numeric" autocomplete="postal-code"')}</div>${a.legacyAddress?`<label>Previously saved address<textarea id="onlineLegacy" maxlength="1000">${esc(a.legacyAddress)}</textarea></label>`:''}</fieldset><label>Notes<textarea id="onlineNotes" rows="4" maxlength="10000">${esc(p.notes)}</textarea></label><details><summary>Handicap & club details</summary>${field('Home club','onlineClub',p.homeClub,'maxlength="160"')}</details><div class="rowBtns"><button type="submit">Save Player</button><button type="button" class="secondary" id="cancelOnlineEdit">Cancel</button>${editing.revision?'<button type="button" class="danger" id="editDeletePlayer">Delete Player</button><button type="button" class="secondary" id="editMoveInactive">Move to Inactive Player List</button>':''}</div></form>`;
 if(row)attachPlayerHistory(row.id);
 const setGolfId=()=>{const insert=$('onlineHandicapStatus').value==='insert';$('onlineRegistration').hidden=!insert;$('onlineRegistration').required=insert;$('onlineGa').disabled=$('onlineHandicapStatus').value==='none';$('onlineGaPlus').disabled=$('onlineHandicapStatus').value==='none';};$('onlineHandicapStatus').onchange=setGolfId;setGolfId();
 $('onlineOtherLabel').hidden=a.streetType!=='Other';$('onlineOther').required=a.streetType==='Other';$('onlineType').onchange=()=>{$('onlineOtherLabel').hidden=$('onlineType').value!=='Other';$('onlineOther').required=$('onlineType').value==='Other';};$('cancelOnlineEdit').onclick=hideEditor;if($('editDeletePlayer'))$('editDeletePlayer').onclick=()=>action(()=>deletePlayer(editing));if($('editMoveInactive'))$('editMoveInactive').onclick=()=>askInactive(editing);
 $('saveOnlinePlayer').onsubmit=e=>{e.preventDefault();action(async()=>{const val=id=>$(id).value.trim(),details={...p,firstName:val('onlineFirst'),lastName:val('onlineLast'),gaCategory:val('onlineGaCategory'),nickname:val('onlineNick'),registration:$('onlineHandicapStatus').value==='none'?'':val('onlineRegistration'),noOfficialHandicap:$('onlineHandicapStatus').value==='none',cellPhone:val('onlinePhone'),email:val('onlineEmail'),notes:val('onlineNotes'),homeClub:val('onlineClub'),addressDetails:{houseNo:val('onlineHouse'),streetName:val('onlineStreet'),streetType:val('onlineType'),otherStreetType:val('onlineOther'),suburb:val('onlineSuburb'),state:val('onlineState'),postCode:val('onlinePostCode'),legacyAddress:$('onlineLegacy')?val('onlineLegacy'):''}};if(!details.gaCategory)delete details.gaCategory;const stated=val('onlineStated');if(stated==='')delete details.stated;else details.stated=Number(stated);const raw=val('onlineGa');const ga=details.noOfficialHandicap?null:raw===''?(editing.ga??null):($('onlineGaPlus').checked?-1:1)*Number(raw);if(ga!=null&&(!Number.isFinite(ga)||Math.abs(ga)>54))throw Error('Enter a GA handicap from 0 to 54.');if(raw!==''&&!details.noOfficialHandicap)details.gaUpdatedAt=new Date().toISOString();const token=generation,group=selected;const row=await api.savePlayerDetails(saveArguments(group,editing,details,ga,editing.active));if(token!==generation||selected!==group)return;players=players.filter(p=>p.id!==row.id).concat(row);hideEditor();render();message(row.name+' saved online.');});};$('onlineEditor').hidden=false;$('onlineEditor').scrollIntoView({behavior:'smooth'});$('onlineFirst').focus();}
function deletePlayer(row){reviewRosterRemoval([row]);}
function askInactive(row){pendingInactive=structuredClone(row);$('inactiveQuestion').textContent=`Move ${row.name} to the Inactive Player List?`; $('inactiveConfirmation').hidden=false;$('inactiveConfirmation').scrollIntoView({behavior:'smooth'});}
async function setActive(row,active){if(active&&!row.active){const g=groups.find(g=>g.id===selected);if(players.filter(p=>p.active).length>=g.golfer_count)throw new Error('Approved active-player limit reached. Move a player to inactive first.');}if(!row.details?.firstName||!row.details?.lastName){edit(row);message('Please complete First Name and Last Name and save before changing the player’s status.');return;}const token=generation,group=selected;const result=await api.savePlayerDetails(saveArguments(group,row,row.details,row.ga,active));if(token!==generation||selected!==group)return;players=players.filter(p=>p.id!==result.id).concat(result);hideEditor();render();message(active?'Player reactivated.':'Player moved to the Inactive Player List. All details have been retained.');}
$('addPlayerList').onclick=()=>{hideEditor();const g=groups.find(g=>g.id===selected),active=players.filter(p=>p.active).map(p=>({firstName:p.details?.firstName||p.name.split(' ')[0]||'',lastName:p.details?.lastName||p.name.split(' ').slice(1).join(' '),registration:p.details?.registration||'',noOfficialHandicap:p.details?.noOfficialHandicap===true}));quickPlayers?.dispose();quickPlayers=mountPlayerList($('quickPlayers'),active,{optionalId:true,limit:()=>g.golfer_count});$('quickPlayerPanel').hidden=false;$('quickPlayerPanel').scrollIntoView({block:'center',behavior:'smooth'});};$('cancelPlayerList').onclick=closeQuickPlayers;$('savePlayerList').onclick=()=>action(async()=>{const token=generation,group=selected,g=groups.find(g=>g.id===group),list=quickPlayers.read(g.golfer_count);if(!list.length)throw new Error('Enter at least one player.');const result=await api.importPlayers(group,list);if(token!==generation||selected!==group)return;await loadPlayers();message(`${result.added} new players saved online; ${result.existing} existing players retained. Open Player Details to add more information.`);});
$('confirmInactive').onclick=()=>action(()=>setActive(pendingInactive,false));$('cancelInactive').onclick=()=>{pendingInactive=null;$('inactiveConfirmation').hidden=true;};$('newOnlinePlayer').onclick=()=>{const g=groups.find(g=>g.id===selected);if(players.filter(p=>p.active).length>=g.golfer_count){message('Your approved limit is '+g.golfer_count+' active golfers. Move a player to inactive or request an increased allowance.',true);return;}edit(null);};$('rosterSearch').oninput=render;$('reloadRoster').onclick=()=>action(()=>refresh());$('rosterGroup').onchange=()=>action(async()=>{selected=$('rosterGroup').value;await loadPlayers();});$('signOutRoster').onclick=()=>action(async()=>{clear();const {error}=await client.auth.signOut();if(error)throw error;sessionStorage.removeItem('gesSelectedGroup');message('Signed out.');});
try{const cfg=validateAccountConfig(window.GES_ACCOUNT_CONFIG);client=window.supabase.createClient(cfg.url,cfg.key,{global:{fetch:window.GolfCloudRequest?.fetch},auth:{storageKey:'golfEventScorerGroupAuth',persistSession:true,detectSessionInUrl:false,autoRefreshToken:true}});api=createGroupApi(client,cfg.url);client.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){clear();message('Signed out. Sign in through Groups & Organiser Accounts.');}});await action(refresh);}catch(e){clear();message(e.message,true);}
