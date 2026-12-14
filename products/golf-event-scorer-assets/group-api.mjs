const courseNameKey=name=>String(name||'').trim().toLowerCase().replace(/\s+/g,' ').replace(/\s+(golf club|golf course|country club|gc|cc)$/,'');
export function validateAccountConfig(config) {
  if (!config) throw new Error('Group accounts have not been connected yet.');
  const url = new URL(config.url);
  if (url.protocol !== 'https:' || !url.hostname.endsWith('.supabase.co') || url.pathname !== '/' || url.username || url.password || url.search || url.hash)
    throw new Error('Use the HTTPS address of the new Supabase project.');
  if (url.hostname === 'qlxcpsbyfhgatujrqxkd.supabase.co')
    throw new Error('Golf Event Scorer must use its own database.');
  if (!/^sb_publishable_[A-Za-z0-9_-]+$/.test(config.publishableKey || ''))
    throw new Error('Use a publishable key, not a secret or service-role key.');
  return {url: url.origin, key: config.publishableKey};
}

export function createGroupApi(client, projectUrl) {
  const toAwayId=id=>String(id).startsWith('away-')?String(id).slice(5):'ges-'+id;
  const toGesId=id=>String(id).startsWith('ges-')?String(id).slice(4):'away-'+id;
  async function rpc(name, args = {}) {
    const {data, error} = await client.rpc(name, args);
    if (error) throw error;
    return data;
  }
  async function master(action,args={}){
    if(!projectUrl)throw new Error('The master course gateway is not configured for this build.');
    const masterUrl=new URL('/functions/v1/master-courses',projectUrl).href;
    const {data:{session}}=await client.auth.getSession();if(!session)throw new Error('Sign in to use the master course catalogue.');
    const response=await fetch(masterUrl,{method:'POST',headers:{Authorization:'Bearer '+session.access_token,'Content-Type':'application/json'},body:JSON.stringify({action,args}),signal:AbortSignal.timeout(30000)});
    const result=await response.json();if(!response.ok||result.error)throw Object.assign(new Error(result.error||'Master course request did not complete'),{code:result.code});return result.data;
  }
  const courseRow=row=>{if(!row)return null;const id=toGesId(row.id),details={...row.data,id};return {...row,id,name:details.name,details,revision:row.reference_revision??row.revision,masterRevision:row.revision,updated_at:row.updated_at};};
  async function masterCourses(){const [library,confirmed]=await Promise.all([master('load'),rpc('ges_master_course_confirmations')]);const checks=new Map((confirmed||[]).map(c=>[String(c.course_id),c]));return library.courses.map(row=>{const course=courseRow(row),check=checks.get(course.id);return {...course,planning_confirmed:!!check?.confirmed&&+check.revision===+course.masterRevision};});}
  async function saveMasterCourse(course,name,details){return courseRow(await master('save',{id:toAwayId(course.id),data:{...details,id:toAwayId(course.id),name},revision:course.masterRevision??course.revision}));}
  async function rows(table, groupId, sort) {
    let query = client.from(table).select('*');
    if (groupId) query = query.eq('group_id', groupId);
    const {data, error} = await query.order(sort);
    if (error) throw error;
    return data;
  }
  async function allPlayers(groupId){
    const all=[],size=500;
    for(let offset=0;;offset+=size){const {data,error}=await client.from('ges_players').select('*').eq('group_id',groupId).order('name').order('id').range(offset,offset+size-1);if(error)throw error;all.push(...(data||[]));if((data||[]).length<size)return all;}
  }
  return {
    readyInvitationCourses: () => rpc('ges_ready_invitation_courses'),
    prepareInvitation: async body => {const {data,error}=await client.functions.invoke('customer-invitation',{body});if(error){let detail;try{detail=await error.context?.json();}catch{}throw new Error(detail?.error||error.message);}if(data?.error)throw new Error(data.error);return data;},
    publicationForDraft: (groupId,draftId) => rpc('ges_publication_for_draft',{p_group:groupId,p_draft:draftId}),
    removeRosterPlayers: (id, players) => rpc('ges_remove_roster_players', {p_group_id:id,p_players:players.map(({id,revision})=>({id,revision}))}),
    manageRecord: (kind, row, action, confirmation = null) => rpc('ges_manage_record', {p_kind:kind,p_id:row.id,p_action:action,p_revision:row.revision??row.setup_revision??null,p_confirmation:confirmation}),
    helpRequests: () => rows('ges_help_requests',null,'created_at'),
    requestHelp: (event,description,snapshot={}) => rpc('ges_request_help',{p_event_id:event,p_description:description,p_device_snapshot:snapshot}),
    updateHelp: (id,status,resolution='') => rpc('ges_update_help',{p_id:id,p_status:status,p_resolution:resolution}),
    isOwner: () => rpc('ges_is_owner'),
    locations: async () => (await master('load')).locations,
    addLocation: (country,region) => master('location',{country,region}),
    courseCorrections: async () => {const {data,error}=await client.from('golf_course_corrections').select('*').eq('reviewed',false).order('created_at');if(error)throw error;return data;},
    reviewCorrection: id => rpc('golf_review_correction',{p_id:id}),
    courseReviews: async () => (await master('reviews')).map(r=>({...r,course_id:toGesId(r.course_id),current:r.current?{...r.current,id:toGesId(r.course_id)}:r.current,incoming:r.incoming?{...r.incoming,id:toGesId(r.course_id)}:r.incoming})),
    resolveCourse: (id,accept) => master('resolve',{proposal_id:id,accept}),
    courses: masterCourses,
    courseOptions: async () => (await rpc('golf_master_catalogue')).map(row=>{
      const rawId=String(row.id||'');
      const id=rawId.startsWith('away-')?rawId:'away-'+rawId;
      const details={...(row.details||{}),id,name:row.name};
      return {...row,id,name:row.name,details,revision:row.revision,masterRevision:row.master_revision??row.revision};
    }),
    courseRequests: id => rpc('ges_course_requests',{p_group_id:id}),
    reviewRequestedCourse: async (g,r,c,confirm) => {
      const revision=await rpc('ges_refresh_away_course_reference',{p_course_id:c.id,p_name:c.name,p_details:c.details,p_master_revision:c.masterRevision??c.revision});
      return rpc('ges_review_requested_course',{p_group_id:g.id,p_key:r.key,p_course_id:c.id,p_confirm:confirm,p_expected_revision:g.setup_revision,p_course_revision:revision});
    },
    createRequestedCourse: async (g,r) => {
      if(r.course_id)return r.course_id;
      const name=String(r.requested_name||r.name||'').trim(),normal=courseNameKey(name);
      if(!name)throw Error('Course name is required.');
      const library=await master('load'),matches=library.courses.filter(c=>courseNameKey(c.data.name)===normal&&![false,'false'].includes(c.data.available));
      if(matches.length>1)throw Error('More than one matching master course. Choose the correct course from the list.');
      let row=matches[0];
      if(!row){
        const digest=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(normal)),id='ges-request-'+Array.from(new Uint8Array(digest),n=>n.toString(16).padStart(2,'0')).join('');
        row=await master('get',{id});
        if(row&&courseNameKey(row.data.name)!==normal)throw Error('Course identity changed. Ask the owner to review it.');
        if(!row)try{row=await master('save',{id,data:{name,country:'Australia',available:true},revision:null});}catch(error){if(!['40001','PT409'].includes(error.code))throw error;row=await master('get',{id});if(!row)throw error;}
      }
      const course=courseRow(row),revision=await rpc('ges_refresh_away_course_reference',{p_course_id:course.id,p_name:course.name,p_details:course.details,p_master_revision:course.masterRevision});
      await rpc('ges_review_requested_course',{p_group_id:g.id,p_key:r.key,p_course_id:course.id,p_confirm:false,p_expected_revision:g.setup_revision,p_course_revision:revision});
      return course.id;
    },
    saveConfirmedCourse: async (course,name,details,confirm) => {const saved=await saveMasterCourse(course,name,details);if(!saved.pending_approval)await rpc('ges_set_master_course_confirmation',{p_course_id:saved.id,p_revision:saved.masterRevision,p_confirm:confirm});return {...saved,planning_confirmed:!saved.pending_approval&&confirm};},
    saveCourse: saveMasterCourse,
    renameGroup: (id, name, revision) => rpc('ges_rename_group', {p_group_id:id,p_name:name,p_expected_revision:revision}),
    submitSetup: (id, revision, count, courses, additional, players, groupName) => rpc('ges_submit_named_setup', {p_group_id:id,p_expected_revision:revision,p_group_name:groupName,p_golfer_count:count,p_course_ids:courses,p_additional_courses:additional,p_players:players}),
    replacePlayers: (id, players, expected) => rpc('ges_replace_player_list', {p_group_id:id,p_players:players,p_expected:expected}),
    importPlayers: (id, players) => rpc('ges_import_player_list', {p_group_id:id,p_players:players}),
    activateGroup: (id, revision, courses, additional) => rpc('ges_activate_group', {p_group_id:id,p_expected_revision:revision,p_checked_course_ids:courses,p_additional_checked:additional}),
    groups: () => rows('ges_groups', null, 'name'),
    players: id => allPlayers(id),
    events: id => rows('ges_events', id, 'event_date'),
    publishedStrokeEvents: id => rpc('ges_live',{p_action:'list',p_args:{group_id:id,archived:false}}),
    awardedHistory: id => rpc('golf_awarded_history',{p_group_id:id}),
    organisers: id => rpc('ges_list_organisers', {p_group_id: id}),
    createGroup: name => rpc('ges_create_group', {p_name: name}),
    setGroupEnabled: (id, enabled) => rpc('ges_set_group_enabled', {p_group_id: id, p_enabled: enabled}),
    approveOrganiser: (id, email) => rpc('ges_approve_organiser', {p_group_id: id, p_email: email}),
    setOrganiserEnabled: (group, user, enabled) => rpc('ges_set_organiser_enabled', {p_group_id: group, p_user_id: user, p_enabled: enabled}),
    savePlayerDetails: args => rpc('ges_save_player_details', args),
    savePlayer: (group, name, ga, player = null) => rpc('ges_save_player', {
      p_group_id: group, p_name: name, p_ga: ga, p_player_id: player?.id ?? null,
      p_expected_revision: player?.revision ?? null, p_active: player?.active ?? true,
    }),
    repeatEvent: (event,name,date,requestId) => rpc('ges_repeat_event',{p_event_id:event.id,p_expected_revision:event.revision,p_name:name,p_date:date,p_request_id:requestId}),
    createEvent: (group, name, date, size) => rpc('ges_create_event', {
      p_group_id: group, p_name: name, p_date: date, p_field_size: size,
    }),
    createMatchplayEvent: (group,name,date,size,course) => rpc('ges_create_matchplay_event', {
      p_group_id:group,p_name:name,p_date:date,p_field_size:size,p_course:course
    }),
    saveEvent: event => rpc('ges_save_event', {
      p_event_id: event.id, p_expected_revision: event.revision, p_name: event.name,
      p_date: event.event_date, p_field_size: event.field_size, p_planning_data: event.planning_data,
    }),
  };
}
