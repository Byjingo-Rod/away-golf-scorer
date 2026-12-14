import {createScorerMatchplayHandler} from './matchplay/server/scorer-matchplay.mjs';

const fixtures = await (await fetch('./fixtures.json')).json();
// Keep the automatic opening gate in the future for a fresh test.
const firstDate = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString().slice(0,10);
for (const draft of fixtures.drafts) {
  draft.event_date = firstDate;
  draft.planning_data.event.date = firstDate;
  const setup=draft.planning_data.event.matchplaySetup;
  setup.teeScheduling='grouped';
  setup.roundTiming='weekly';
  setup.divisions.forEach((division,index)=>{
    if(setup.format==='scratch'&&(index===0||index===4))division.finalHoles=36;
    division.rounds.forEach((round,r)=>{
      const date=new Date(firstDate+'T00:00:00Z');
      date.setUTCDate(date.getUTCDate()+r*7);
      round.date=date.toISOString().slice(0,10);
      round.time=index===0
        ?(setup.format==='scratch'?'07:30':['08:30','09:30','10:30','11:30'][r]):'';
    });
  });
}
const stateKey = 'scorerChampionshipTest:v1';
const actor = 'd6d61bbb-36b0-4982-8e88-fde3b23daf8b';
const apiUrl = 'https://championship-test.supabase.co';
const read = () => JSON.parse(localStorage.getItem(stateKey) || 'null') || {
  drafts: fixtures.drafts, events: {}
};
const write = state => localStorage.setItem(stateKey, JSON.stringify(state));
const course = fixtures.course;
const samplePlayers = state => [...fixtures.players,...(state.samplePlayers||[])];

// The private test uses synthetic group records and keeps added names in this browser.
window.GES_MATCHPLAY_SAMPLE_ROSTER = records => {
  const state = read();
  const keyFor = (name,email) => JSON.stringify([
    name.normalize('NFKC').trim().replace(/\s+/g,' ').toLowerCase(),
    email.trim().toLowerCase(),
  ]);
  // A corrected name must not inherit a different player's saved test record.
  const known = new Map(samplePlayers(state).filter(p=>p.details?.email)
    .map(p=>[keyFor(p.name,p.details.email),p]));
  state.samplePlayers ||= [];
  const added = records.map(({name,email})=>{
    const key=keyFor(name,email);
    if(known.has(key))return known.get(key);
    const player={id:crypto.randomUUID(),name,details:{email},active:true};
    state.samplePlayers.push(player);
    known.set(key,player);
    return player;
  });
  write(state);
  return added;
};
const newCode = length => crypto.randomUUID().replaceAll('-', '').slice(0, length).toUpperCase();
const status = message => Response.json({code:'42501',message}, {status:403});

function persistDraft(name, args) {
  const state = read();
  if (name === 'ges_create_matchplay_event') {
    const id = crypto.randomUUID();
    state.drafts.push({id, revision:1, status:'draft'});
    write(state);
    return {data:id};
  }
  const draft = state.drafts.find(row => row.id === args.p_event_id);
  if (name !== 'ges_save_event' || draft?.revision !== args.p_expected_revision) {
    return {error:{message:'Reopen the draft to load its latest version.'}};
  }
  Object.assign(draft, {name:args.p_name, event_date:args.p_date, field_size:args.p_field_size,
    planning_data:args.p_planning_data, revision:draft.revision+1});
  write(state);
  return {data:draft.revision};
}

window.GES_ACCOUNT_CONFIG = {url:apiUrl, publishableKey:'sb_publishable_championship_test'};
window.supabase = {createClient:() => ({
  auth:{getSession:async () => ({data:{session:{access_token:'sample-club-staff'}}})},
  from(name) {
    const query = {
      select:() => query, eq:() => query, order:() => query,
      range:async (start, end) => ({data:tables[name]().slice(start,end+1)}),
      then:(yes, no) => Promise.resolve({data:tables[name] && tables[name]()} ).then(yes,no)
    };
    return query;
  },
  async rpc(name,args) {
    if (name === 'ges_master_course_confirmations') return {data:[]};
    if (name === 'ges_course_requests') return {data:[{course_id:course.id,name:course.name,confirmed:true}]};
    return persistDraft(name,args);
  }
})};

const tables = {
  ges_groups:() => [{id:fixtures.group,name:'Sample Golf Club',enabled:true,setup_status:'active',golfer_count:96}],
  ges_players:() => samplePlayers(read()),
  ges_events:() => read().drafts
};

function selectEntry(events, code) {
  for (const event of Object.values(events)) {
    if (event.publication.code === code) return {event};
    const row = event.roster.find(player => player.code === code);
    if (row) return {event,row};
  }
  return {};
}

function database(route, args) {
  const state = read();
  const {p_draft, p_event, p_actor, p_token, p_grade, p_revision} = args;
  const event = state.events[p_event];
  const organiser = p_actor === actor;
  const save = result => {write(state);return Response.json(result);};

  if (route === 'shared_entry') {
    const joinedEvent=Object.values(state.events).find(event=>event.publication.playerCode===args.p_code&&!event.archivedAt);
    if(!joinedEvent)return Response.json(null);
    const info={eventId:joinedEvent.publication.eventId,name:joinedEvent.name,role:'player'};
    if(!args.p_claim)return Response.json({...info,format:Object.values(joinedEvent.draws)[0].state.config.format,
      players:joinedEvent.roster.map(({playerId,name,gradeId,division})=>({id:playerId,name,gradeId,division}))});
    const row=joinedEvent.roster.find(row=>row.playerId===args.p_player);
    if(!row||row.token&&p_token!==row.token)return Response.json(null);
    row.token ||= crypto.randomUUID();
    return save({...info,token:row.token});
  }

  if (route === 'entry') {
    const {event:joinedEvent,row} = selectEntry(state.events,args.p_code);
    if (!joinedEvent || row && joinedEvent.archivedAt) return Response.json(null);
    const info = {eventId:joinedEvent.publication.eventId,name:joinedEvent.name,role:row?'player':'spectator',
      player:row?.name,division:row?.division};
    if (!args.p_claim) return Response.json(info);
    if (!row) return Response.json({...info,token:joinedEvent.spectatorToken});
    if (row.token && p_token !== row.token) return Response.json(null);
    row.token ||= crypto.randomUUID();
    return save({...info,token:row.token});
  }

  if (route === 'source' || route === 'publish') {
    const draft = state.drafts.find(row => row.id === p_draft);
    if (!organiser || !draft) return status('Select an available test draft.');
    const published = Object.values(state.events).find(row => row.draftId === p_draft);
    if (route === 'source') return Response.json({revision:draft.revision,
      plan:draft.planning_data?.event,course,players:samplePlayers(state),publication:published?.publication ?? null});
    if (published) return Response.json(published.publication);
    if (p_revision !== draft.revision) return Response.json(null);
    const eventId = crypto.randomUUID();
    const publication = {eventId,code:newCode(6),playerCode:"M"+newCode(5)};
    const {states,invitations} = args.p_state;
    state.events[eventId] = {draftId:p_draft,name:draft.name,publication,spectatorToken:crypto.randomUUID(),
      roster:invitations.map(row => ({...row,code:newCode(12),mail:'ready'})),
      draws:Object.fromEntries(Object.entries(states).map(([id,value]) => [id,{state:value,revision:1}]))};
    return save(publication);
  }

  if (!event) return status('Publish the event in this browser first.');
  if(route==='player_code')return organiser?Response.json(event.publication.playerCode??null):status('Organiser access is required.');
  const player = event.roster.find(row => row.token && row.token === p_token);
  const access = player ? {role:'player',playerId:player.playerId} :
    p_token === event.spectatorToken ? {role:'spectator'} : organiser ? {role:'organiser'} : null;
  if (!access) return status('Rejoin the event with your code.');
  if (route === 'read') {
    const record = p_grade ? event.draws[p_grade] : event;
    return record ? Response.json({...record,access,archivedAt:event.archivedAt}) : status('Division unavailable.');
  }
  if (route === 'write') {
    const draw = event.draws[p_grade];
    if (!player || player.gradeId !== p_grade || draw?.revision !== p_revision) return Response.json(false);
    event.draws[p_grade] = {revision:p_revision+1,state:args.p_state,receipts:args.p_receipts};
    return save(true);
  }
  if (!organiser) return status('Organiser access is required.');

  switch (route) {
    case 'roster':
      return Response.json(event.roster.map(({token,...row}) => ({...row,joined:!!token})));
    case 'release_shared':
    case 'release': {
      const row = event.roster.find(player => player.playerId === args.p_player);
      if (!row) return Response.json(false);
      if(event.publication.playerCode)row.token=null;
      else Object.assign(row,{code:newCode(12),token:null,mail:'ready'});
      return save(true);
    }
    case 'reschedule_tees':
      if (event.archivedAt || Object.entries(event.draws).some(([grade,draw]) => args.p_revisions[grade] !== draw.revision))
        return Response.json(false);
      for (const [grade,config] of Object.entries(args.p_configs)) {
        Object.assign(event.draws[grade].state,{config});
        event.draws[grade].revision += 1;
      }
      return save(true);
    case 'control':
      if (Object.entries(event.draws).some(([grade,draw]) => args.p_revisions[grade] !== draw.revision)) {
        return Response.json(false);
      }
      if (args.p_action === 'close') {
        event.archivedAt = new Date(args.p_now).toISOString();
        event.publication.archived = true;
      } else {
        for (const [grade,draw] of Object.entries(event.draws)) {
          if (!p_grade || grade === p_grade) {
            const config = draw.state.config;
            if (config.teeSchedule) config.openingStartedAt=args.p_now;
            else config.scoringOpensAt = config.scoringOpensAt.map(value => value === null ? null : Math.min(value,args.p_now));
            draw.revision += 1;
          }
        }
      }
      return save(true);
    case 'invitation_contact': {
      const prefs=event.invitationContact||{};
      const pending=event.roster.some(row=>row.mail==='sending');
      if(args.p_data&&pending)return Response.json({pending:true});
      event.invitationContact={...prefs,...args.p_data};
      return save({...event.invitationContact,pending,club:{name:course.name,proEmail:'proshop@example.invalid'}});
    }
    case 'contact_claim':
    case 'email_claim': {
      const pending = event.roster.filter(row => row.mail !== 'sent');
      if (!pending.length) return Response.json(null);
      const batch = crypto.randomUUID();
      pending.forEach(row => {row.batch=batch;row.mail='sending';});
      return save({batch,envelope:args.p_envelope,messages:pending.map(({playerId,name,division,email}) => ({playerId,name,division,to:email}))});
    }
    case 'email_result':
      event.roster.filter(row => row.batch === args.p_batch).forEach(row => {row.mail='sent';});
      return save(true);
    default:
      return status('This operation is unavailable in the test version.');
  }
}

const handler = createScorerMatchplayHandler({
  projectUrl:apiUrl, publishableKey:'test', serviceKey:'test', allowedOrigin:location.origin,
  sendEmailBatch:async job => job.messages.map(() => crypto.randomUUID()),
  fetcher:async (url, init) => url.endsWith('/auth/v1/user')
    ? Response.json({id:actor})
    : database(url.split('/ges_matchplay_')[1],JSON.parse(init.body))
});

window.fetch = async (url, init) => {
  if (String(url).endsWith('/master-courses')) {
    return Response.json({data:{courses:[{id:course.id.replace(/^away-/, ''),data:course,revision:1}]}});
  }
  if (String(url) === apiUrl+'/functions/v1/matchplay') return handler(new Request(url,init));
  throw Error('Network requests are disabled in this test.');
};

await import('./scorer-matchplay.mjs');
