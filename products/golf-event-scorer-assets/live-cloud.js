(() => {
 'use strict';
 const cfg=window.GES_ACCOUNT_CONFIG;
 const guestRoute=Boolean(/\/guest(?:\.html)?\/?$/.test(window.location?.pathname||''));
 window.GES_GUEST_ROUTE=guestRoute;
 const participantRoute=/\/player(?:\.html)?\/?$/.test(window.location?.pathname||'');
 window.GES_PARTICIPANT_ROUTE=participantRoute;
 const connectionsKey=participantRoute?'gesParticipantConnections':'gesLiveConnections';
 const auth=window.supabase.createClient(cfg.url,cfg.publishableKey,{global:{fetch:window.GolfCloudRequest?.fetch},auth:{storageKey:guestRoute?'golfEventScorerGuestAuth':participantRoute?'golfEventScorerParticipantAuth':'golfEventScorerGroupAuth',persistSession:true,detectSessionInUrl:guestRoute,autoRefreshToken:true}});
 const revisions=new Map(),scores=new Map(),knownCodes=new Map();
 const token=id=>{try{return JSON.parse(localStorage.getItem(connectionsKey)||'{}')[id]||null;}catch{return null;}};
 const keepToken=(id,value)=>{let saved={};try{saved=JSON.parse(localStorage.getItem(connectionsKey)||'{}');}catch{}saved[id]=value;localStorage.setItem(connectionsKey,JSON.stringify(saved));};
 function organiserAccessError(){const error=new Error('Organiser access could not be confirmed. Open Groups & Organiser Accounts, sign in with the approved organiser account, then return and retry. Your saved event has not been changed.');error.code='GES_ORGANISER_ACCESS_REQUIRED';return error;}
 async function rpc(action,args={}){const {data,error}=await auth.rpc('ges_live',{p_action:action,p_args:args});if(error){if(error.code==='42501'||error.status===401)throw organiserAccessError();throw error;}return data;}
 async function spectatorPresence(id,active=true){const {error}=await auth.rpc('ges_spectator_presence',{p_event_id:id,p_token:token(id),p_active:active});if(error)throw error;}
 async function loadEvent(id,spectator=false){if(spectator&&!document.hidden)await spectatorPresence(id);const bundle=await rpc('load',{event_id:id,token:token(id)});revisions.set(id,bundle.event.revision);for(const s of bundle.scores||[])scores.set(`${id}:${s.day}:${s.scorer_player_id}`,s.revision);return bundle;}
 async function list(archived=false){const {data,error}=await auth.auth.getUser();if(error||!data?.user||data.user.is_anonymous)throw organiserAccessError();return rpc('list',{group_id:window.GES_PLANNER_CONTEXT?.group.id,archived});}
 async function createEvent(name,payload,playerRows,sourcePlan){const ctx=window.GES_PLANNER_CONTEXT;if(!ctx)throw new Error('Open your approved group planner to publish.');if(!sourcePlan?.workspaceId||sourcePlan.publicationId!==payload.event?.publicationId)throw new Error('The organiser plan is missing or changed. Reopen this event from My Events before publishing.');if(String(sourcePlan.workspaceId)!==String(ctx.selectedWorkspaceId)||String(ctx.event?.planning_data?.event?.workspaceId)!==String(sourcePlan.workspaceId)||ctx.event.planning_data.event.publicationId!==sourcePlan.publicationId)throw new Error('The organiser draft is not saved for this event. Reopen it from My Events before publishing.');const row=await rpc('create',{draft_id:ctx.event.id,payload,player_rows:playerRows});revisions.set(row.event_id,row.revision);if(row.draft_revision)ctx.event.revision=row.draft_revision;return row;}
 async function updateEvent(id,payload,status,expectedRevision){if(status==='archived')return rpc('archive',{event_id:id});if(!revisions.has(id))await loadEvent(id);const row=await rpc('update',{event_id:id,payload,expected_revision:expectedRevision??revisions.get(id)});revisions.set(id,row.revision);if(window.GES_PLANNER_CONTEXT?.event&&row.draft_revision)window.GES_PLANNER_CONTEXT.event.revision=row.draft_revision;return row;}
 async function ownerAccount(){const {data}=await auth.auth.getUser();const user=data?.user;return {id:user?.id||'',email:user?.email||'',confirmed:!!user?.email_confirmed_at,permanent:!!user?.email_confirmed_at&&!user?.is_anonymous,anonymous:!user||!!user.is_anonymous,pending:false};}
 async function guest(action,args){const {data,error}=await auth.rpc('ges_guest',{p_action:action,p_args:args});if(error)throw error;return data;}
 async function ensureGuestSession(){const {data}=await auth.auth.getSession();if(!data.session)throw Error('Sign in on the Guest Organiser page first.');return data.session;}
 function annualRpc(name,args){
  const context=window.GES_PLANNER_CONTEXT;
  if(!context?.annualRpc)throw Error('Open your signed-in group planner first.');
  return context.annualRpc(name,args);
 }
 const unavailable=async()=>{throw new Error('Manage organiser access through Groups & Organiser Accounts.');};
 window.AwayCloud={
  client:{removeChannel:async channel=>channel?.unsubscribe?.()},
  ensureSignedIn:async()=>{if(guestRoute)return ensureGuestSession();const {data}=await auth.auth.getSession();return data.session||{user:{id:'',is_anonymous:true}};},ownerAccount,
  guestSession:async()=>{const {data}=await auth.auth.getSession();return data.session;},
  sendGuestSignInLink:async email=>{const {error}=await auth.auth.signInWithOtp({email,options:{emailRedirectTo:new URL('guest.html',window.location.href).href}});if(error)throw error;},
  storageEventMetadata:async ids=>{const {data,error}=await auth.rpc('golf_storage_event_metadata',{p_event_ids:ids});if(error)throw error;return data||[];},
  annualSeason:(year,action='load',revision=0,settings={})=>annualRpc('golf_annual_season',{p_year:year,p_action:action,p_expected_revision:revision,p_settings:settings}),
  awardedHistory:()=>annualRpc('golf_awarded_history',{}),
  finishAwardedEvent:async(id,snapshot,revision)=>{const {data,error}=await auth.rpc('golf_finish_awarded_event',{p_event_id:id,p_snapshot:snapshot,p_expected_revision:revision});if(error)throw error;return data;},
  pollsEvents:true,createEvent,updateEvent,loadEvent,isOrganiserAccessError:error=>error?.code==='GES_ORGANISER_ACCESS_REQUIRED',
  confirmEvent:async(id,payload,expectedRevision,scoreRevisions)=>{const r=await rpc("confirm",{event_id:id,payload,expected_revision:expectedRevision,score_revisions:scoreRevisions});revisions.set(id,r.revision);return r;},
  loadRound:async(id,day,playerId)=>rpc("load_round",{event_id:id,day,player_id:playerId,token:token(id)}),
  saveImportedPlayer:async p=>{
    const ctx=window.GES_PLANNER_CONTEXT;if(!ctx?.group?.id)throw Error('Open your approved group planner before importing players.');
    const old=ctx.players.find(row=>String(row.id)===String(p.id));
    const details={...(old?.details||{}),firstName:p.firstName,lastName:p.lastName,registration:p.golfLink||'',noOfficialHandicap:!!p.noOfficialHandicap,gaCategory:p.gaCategory};
    if(p.gaUpdatedAt)details.gaUpdatedAt=p.gaUpdatedAt;
    let data,error;
    try{({data,error}=await auth.rpc('ges_save_player_details',{p_group_id:ctx.group.id,p_player_id:p.id,p_expected_revision:old?.revision||0,p_details:details,p_ga:p.noOfficialHandicap?null:p.ga??null,p_active:true}));}catch(e){error=e;}
    if(error&&ctx.api?.players){
      try{
        const saved=(await ctx.api.players(ctx.group.id)).find(row=>String(row.id)===String(p.id));
        const canonical=value=>JSON.stringify(value,(_,v)=>v&&typeof v==='object'&&!Array.isArray(v)?Object.fromEntries(Object.keys(v).sort().map(k=>[k,v[k]])):v);
        const content=record=>Object.fromEntries(Object.entries(record||{}).filter(([key])=>key!=='gaUpdatedAt'));
        if(saved&&saved.active===true&&saved.ga===(p.noOfficialHandicap?null:p.ga??null)&&canonical(content(saved.details))===canonical(content(details))){data=saved;error=null;}
      }catch{/* Preserve the original error when online acknowledgement cannot be verified. */}
    }
    if(error)throw error;const row=Array.isArray(data)?data[0]:data;
    if(!row||String(row.id)!==String(p.id)||String(row.group_id)!==String(ctx.group.id))throw Error('The player save was not acknowledged for this group. Reopen the group before continuing.');
    const index=ctx.players.findIndex(saved=>String(saved.id)===String(row.id));if(index<0)ctx.players.push(row);else ctx.players[index]=row;
    if(window.GES_PLANNER_CONTEXT!==ctx)throw Error('The active group changed. Players were saved only to the original group.');return row;
  },
  saveSharedPlayer:async p=>{const group=window.GES_PLANNER_CONTEXT?.group?.id;if(!group)throw Error('Open the organiser event planner first.');const {data,error}=await auth.rpc('ges_save_player_details',{p_group_id:group,p_player_id:p.id,p_expected_revision:0,p_details:{firstName:p.firstName,lastName:p.lastName,registration:p.golfLink||'',noOfficialHandicap:!!p.noOfficialHandicap},p_ga:p.ga,p_active:false});if(error)throw error;return data;},
  syncEventPlayers:async(id)=>rpc('sync_players',{event_id:id}),
  organiserDirectory:async(action,id=null,details=null)=>{
    const group=window.GES_PLANNER_CONTEXT?.group?.id;
    if(!group)throw Error('Open your approved group before managing organiser details.');
    const {data,error}=await auth.rpc('ges_matchplay_organiser_directory',{
      p_group:group,p_action:action,p_contact:id,p_details:details
    });
    if(error)throw error;
    return data;
  },
  strokeInvitationRequest:async body=>{
    const {data}=await auth.auth.getSession();
    if(!data.session)throw organiserAccessError();
    const response=await fetch(cfg.url+'/functions/v1/stroke-invitations',{
      method:'POST',headers:{apikey:cfg.publishableKey,Authorization:'Bearer '+data.session.access_token,'Content-Type':'application/json'},
      body:JSON.stringify(body),signal:AbortSignal.timeout(body.action==='send_player_invitations'?25000:15000)
    });
    const result=await response.json();
    if(!response.ok)throw new Error(result.error||'Stroke Play invitations are unavailable.');
    return result;
  },
  roleCodeLookup:async code=>{const {data,error}=await auth.rpc('ges_role_code_lookup',{p_code:code});if(error)throw error;return data;},
  organiserRoleCodes:async id=>{const {data,error}=await auth.rpc('ges_organiser_role_codes',{p_event:id});if(error)throw error;return data;},
  invitation:async code=>{const rows=await rpc('invitation',{code});if(rows[0]?.event_id)knownCodes.set(code,rows[0].event_id);return rows;},
  joinEvent:async(code,playerId)=>{const id=knownCodes.get(code),r=await rpc('join',{code,player_id:playerId,token:id?token(id):null});keepToken(r.event_id,r.token);return r.event_id;},
  spectateEvent:async code=>{const id=knownCodes.get(code);if(id&&token(id))try{return await loadEvent(id,true);}catch{}const r=await rpc('spectate',{code});knownCodes.set(code,r.event_id);keepToken(r.event_id,r.token);return loadEvent(r.event_id,true);},
  safeControl:async(action,args)=>rpc("safe_"+action,{...args,token:token(args.event_id)}),
  saveRound:async(id,day,playerId,scoreData,options={})=>{const key=`${id}:${day}:${playerId}`,r=await rpc(options.correction?'correct_score':'save_score',{event_id:id,day,player_id:playerId,score_data:scoreData,token:token(id),expected_revision:options.expectedRevision??null,reason:options.reason||null});scores.set(key,r.revision);return r;},
  releasePlayer:async(id,playerId)=>rpc('release',{event_id:id,player_id:playerId}),
  subscribe:(id,onChange,options={})=>{let latest='',busy=false,stopped=false;
   async function refresh(){
    if(document.hidden||busy||stopped)return;
    busy=true;
    try{
     const b=await loadEvent(id,!!options.spectator);
     if(stopped)return;
     const stamp=JSON.stringify([b.event.revision,b.players.map(p=>[p.player_id,p.joined_at]),b.scores.map(s=>[s.day,s.scorer_player_id,s.revision]),b.spectatorCount]);
     if(stamp===latest)options.onUnchanged?.();
     else {
      if(await onChange(b)===false||stopped)return;
      latest=stamp;
     }
     window.GolfSafeCloud?.reportStatus(`Cloud checked ${new Date().toLocaleTimeString('en-AU',{hour:'numeric',minute:'2-digit'})}`,id);
    }catch(error){if(!stopped){window.GolfSafeCloud?.reportStatus(error?.code==='GES_ORGANISER_ACCESS_REQUIRED'?'Organiser access needed — sign in through Groups & Organiser Accounts, then retry':'Cloud refresh delayed · saved scores will retry',id);await onChange(null,error);}}finally{busy=false;}
   }
   const timer=setInterval(refresh,5000);
   window.addEventListener?.('focus',refresh);
   document.addEventListener?.('visibilitychange',refresh);
   return {unsubscribe:async()=>{
    stopped=true;clearInterval(timer);
    window.removeEventListener?.('focus',refresh);
    document.removeEventListener?.('visibilitychange',refresh);
    if(options.spectator)try{await spectatorPresence(id,false);}catch{}
   }};
  },
  saveWorkspace:async()=>{},loadWorkspace:async()=>null,
  loadLatestOwnedEvent:async()=>(await list())[0]||null,loadRecentOwnedEvents:async limit=>(await list()).slice(0,limit||5),loadPastOwnedEvents:async limit=>(await list(true)).slice(0,limit||50),
  deleteEvent:async(id,name)=>{const {data,error}=await auth.rpc('ges_manage_record',{p_kind:'live_event',p_id:id,p_action:'delete',p_confirmation:name});if(error)throw error;return data;},archiveEvent:async id=>{const {data,error}=await auth.rpc('ges_manage_record',{p_kind:'live_event',p_id:id,p_action:'archive'});if(error)throw error;return data;},archiveAllOwnedEvents:async()=>{const out=[];for(const e of await list())out.push(await rpc('archive',{event_id:e.id}));return out;},
  protectOwnerAccount:unavailable,resendOwnerVerification:unavailable,sendOwnerSignInLink:unavailable,createOrganiserKey:unavailable,claimOrganiserAccess:unavailable,createGuestOrganiserKey:async id=>guest('create',{event_id:id}),claimGuestOrganiserAccess:async(code,access)=>{if(!guestRoute)throw Error('Open Guest Organiser from the app entry page.');await ensureGuestSession();const id=await guest('claim',{code,access});window.GES_GUEST_EVENT=id;return id;},revokeGuestOrganiser:async id=>guest('revoke',{event_id:id}),guestOrganiserActive:async id=>guest('active',{event_id:id}),
 };
})();
