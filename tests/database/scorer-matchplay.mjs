import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import * as model from '../../matchplay/matchplay-model.mjs';
import {createScorerMatchplayHandler,prepareScorerChampionship} from '../../matchplay/server/scorer-matchplay.mjs';
import {createStrokeInvitationHandler} from '../../matchplay/server/scorer-stroke-invitations.mjs';
import {openTestDatabase} from './harness.mjs';

const {db}=await openTestDatabase(true);
const query=(sql,parameters=[])=>db.query(sql,parameters);
const value=async(sql,parameters)=>Object.values((await query(sql,parameters)).rows[0])[0];
async function role(name,user=''){
  await db.exec('reset role; set role '+name);
  await query("select set_config('request.jwt.claim.sub',$1,false),set_config('request.jwt.claim.role',$2,false)",[user,name]);
}
const live=(action,args)=>value('select public.ges_live($1,$2)',[action,JSON.stringify(args)]);
const owner=randomUUID(),organiser=randomUUID(),other=randomUUID();
const ids=Array.from({length:96},randomUUID);
const projectUrl='https://scorer.example.invalid';
const allowedOrigin='https://scorer-preview.example.invalid';
const json=argument=>JSON.stringify(argument);

function createFetchAdapter(){
  // HTTP is simulated. The edge module, SQL migration and role checks run for real.
  const functions={
    source:['p_draft','p_actor'],
    publish:['p_draft','p_actor','p_revision','p_state'],
    entry:['p_code','p_claim','p_token'],
    shared_entry:['p_code','p_player','p_token','p_claim'],
    player_code:['p_event','p_actor'],
    read:['p_event','p_actor','p_token','p_grade'],
    write:['p_event','p_actor','p_token','p_grade','p_revision','p_state','p_receipts','p_action'],
    reschedule_tees:['p_event','p_actor','p_revisions','p_configs'],
    control:['p_event','p_actor','p_token','p_grade','p_revisions','p_action','p_now'],
    roster:['p_event','p_actor'],
    release_shared:['p_event','p_actor','p_player'],
    release_phones:['p_event','p_actor','p_players'],
    email_claim:['p_event','p_actor'],
    player_email:['p_event','p_actor','p_player','p_email'],
    replace_player:['p_event','p_actor','p_outgoing','p_reserve'],
    invitation_contact:['p_event','p_actor','p_data'],
    contact_claim:['p_event','p_actor','p_envelope'],
    email_result:['p_event','p_actor','p_batch','p_ids','p_rejected']
  };
  return async(url,options)=>{
    if(url.endsWith('/auth/v1/user')){
      const actor=options.headers.Authorization.slice(7);
      return [organiser,other].includes(actor)?Response.json({id:actor,is_anonymous:false}):Response.json({}, {status:401});
    }
    await role('service_role');
    const fn=url.split('ges_matchplay_')[1],args=JSON.parse(options.body);
    assert.equal(options.headers.Authorization,'Bearer service-only');
    if(fn==='player_email')assert.deepEqual(Object.keys(args).sort(),[...functions[fn]].sort());
    try{
      const parameters=functions[fn].map(key=>typeof args[key]==='object'&&args[key]!==null&&key!=='p_players'?json(args[key]):args[key]);
      const result=await value('select public.ges_matchplay_'+fn+'('+parameters.map((_,i)=>'$'+(i+1)).join(',')+')',parameters);
      return fn==='email_result'?new Response(null,{status:204}):Response.json(result);
    }catch(error){
      return Response.json({code:error.code,message:error.message},{status:400});
    }
  };
}
const emailed=[];
let uncertain=true;
const sendEmailBatch=async job=>{
  emailed.push(job);
  if(uncertain){uncertain=false;throw Error('Simulated interrupted provider response');}
  return job.messages.map(recipient=>'provider-'+recipient.to);
};
let now=Date.parse('2026-12-02T22:00:00Z');
const handler=createScorerMatchplayHandler({projectUrl,publishableKey:'public',serviceKey:'service-only',
  allowedOrigin,fetcher:createFetchAdapter(),now:()=>now,sendEmailBatch});
async function edge(body,{token,actor=token?null:organiser,status=200}={}){
  const headers={Origin:allowedOrigin};
  if(actor)headers.Authorization='Bearer '+actor;
  if(token)headers['x-matchplay-token']=token;
  const response=await handler(new Request(allowedOrigin,{method:'POST',headers,body:json(body)}));
  const data=await response.json();
  assert.equal(response.status,status,JSON.stringify(data));
  return data;
}
try{
  for(const [id,email] of [[owner,'owner'],[organiser,'organiser'],[other,'other']])
    await query('insert into auth.users(id,email,email_confirmed_at) values($1,$2,now())',[id,email+'@example.invalid']);
  await query('insert into public.ges_owners(user_id) values($1)',[owner]);
  const tee={par:Array(18).fill(4),index:Array.from({length:18},(_,i)=>(i+1)+'/'+(i+19)),metres:Array(18).fill(350)};
  const cards={teeDetails:{back:{name:'Blue',colour:'Blue',slope:113,scratch:72,par:72}},teeScorecards:{back:tee}};
  const course={name:'Test course',country:'Australia',available:true,...cards,womenTeeData:cards};
  await role('service_role');
  await value('select public.ges_project_master_courses($1)',[json([{id:'club-match',data:course,revision:1}])]);
  await role('postgres');
  await query("insert into ges_private.course_confirmations(course_id,revision,confirmed_by,confirmed_at) select id,revision,$1,now() from public.ges_courses where id='away-club-match'",[owner]);
  const eligibleCourse=(await query("select id,revision from public.ges_courses where id='away-club-match'")).rows[0];
  await role('authenticated',owner);
  const invitation=await value('select public.ges_prepare_ready_invitation($1,$2,$3,$4,true,$5,$6,$7::jsonb)',
    [randomUUID(),organiser,'organiser@example.invalid','Test Organiser','Match Play Club',100,
      json([{id:eligibleCourse.id,revision:Number(eligibleCourse.revision)}])]);
  assert.equal(invitation.setup_status,'active');
  const group=invitation.id;
  const coOrganiser=randomUUID();
  await role('postgres');
  await query("insert into auth.users(id,email,email_confirmed_at) values($1,'second@example.invalid',now())",[coOrganiser]);
  await query('insert into public.ges_organisers(group_id,user_id,approved_by) values($1,$2,$3)',[group,coOrganiser,owner]);
  const directory=(action,id=null,details=null)=>value(
    'select public.ges_matchplay_organiser_directory($1,$2,$3,$4)',[group,action,id,details&&json(details)]);
  await role('authenticated',organiser);
  const firstContact=await directory('save',null,{name:'Pro 1',email:'first@example.invalid'});
  await role('authenticated',coOrganiser);
  const secondContact=await directory('save',null,{name:'Pro 2',phone:'02 5550 0123'});
  assert.deepEqual((await directory('list')).map(contact=>contact.name),['Pro 1','Pro 2']);
  await role('authenticated',other);
  await assert.rejects(directory('list'),/Approved organiser access required/);
  await assert.rejects(directory('delete',firstContact.id),/Approved organiser access required/);
  await role('authenticated',organiser);
  await directory('delete',secondContact.id);
  assert.deepEqual(await directory('list'),[firstContact]);
  const corporateId=await value("select public.ges_create_event($1,'TEST – Corporate golf day','2026-12-02',16)",[group]);
  assert.ok(corporateId);
  await role('postgres');
  for(const [index,id] of ids.entries())
    await query('insert into public.ges_players(id,group_id,name,ga) values($1,$2,$3,0)',[id,group,'Test Player '+(index+1)]);
  const categoryDivisions=(category,count,offset)=>Array.from({length:count},(_,i)=>{
    const size=category==='men'?16:8;
    const index=offset+i*size;
    return {name:category+' grade '+(i+1),category,tee:'back',finalHoles:18,
      rounds:['09:30','13:00','14:00','16:00'].map((time,round)=>({
        date:'2026-12-03',time:round===0?String(9+i).padStart(2,'0')+':30':time
      })),
      seeds:ids.slice(index,index+size).map((id,j)=>({id,email:'fixture-'+(index+j)+'@example.invalid',playingHcp:0}))
    };
  });
  const divisions=[...categoryDivisions('men',4,0),...categoryDivisions('women',4,64)];
  divisions[4].rounds[1].time='10:30';
  function makePlan(format,divisions){
    const confirmed=divisions.flatMap(d=>d.seeds.map(seed=>seed.id));
    return {name:'TEST – Match Play Championship',eventType:'matchplay',fieldSize:confirmed.length,days:4,
      date:'2026-12-03',timeZone:'Australia/Sydney',course1:'away-club-match',course2:'away-club-match',
      course3:'away-club-match',course4:'away-club-match',confirmed,competitions:[],
      matchplaySetup:{format,interval:8,timeZone:'Australia/Sydney',divisions}};
  }
  async function saveDraft(plan){
    await role('authenticated',organiser);
    const draftId=await value('select public.ges_create_matchplay_event($1,$2,$3,$4,$5)',[group,plan.name,plan.date,plan.fieldSize,plan.course1]);
    const revision=await value('select public.ges_save_event($1,1,$2,$3,$4,$5)',[draftId,plan.name,plan.date,plan.fieldSize,json({event:plan})]);
    return {action:'publish',draftId,revision};
  }

  const incomplete=makePlan('scratch',[structuredClone(divisions[0])]);
  incomplete.date='';
  incomplete.confirmed=[];
  incomplete.matchplaySetup.divisions[0].rounds=Array.from({length:4},()=>({date:'',time:''}));
  incomplete.matchplaySetup.divisions[0].seeds=Array.from({length:16},()=>({name:'',email:'',playingHcp:''}));
  incomplete.matchplaySetup.divisions[0].seeds[0].name='Unfinished entry';
  incomplete.fieldSize=16;
  await role('authenticated',organiser);
  const incompleteId=await value('select public.ges_create_matchplay_event($1,$2,$3,$4,$5)',
    [group,incomplete.name,'2026-12-03',incomplete.fieldSize,incomplete.course1]);
  const incompleteRev=await value('select public.ges_save_event($1,1,$2,$3,$4,$5)',
    [incompleteId,incomplete.name,'2026-12-03',incomplete.fieldSize,json({event:incomplete})]);
  assert.deepEqual(await value("select planning_data->'event' from public.ges_events where id=$1",[incompleteId]),incomplete);
  assert.equal((await edge({action:'publish',draftId:incompleteId,revision:incompleteRev},{status:400})).code,'invalid_draw');

  const eventOnly=makePlan('scratch',[structuredClone(divisions[0])]);
  const guestId=randomUUID();
  eventOnly.matchplaySetup.divisions[0].seeds[0]={id:guestId,name:'One Event Qualifier',eventPlayer:true,email:'guest@example.invalid'};
  eventOnly.confirmed[0]=guestId;
  const eventOnlyPublished=await edge(await saveDraft(eventOnly));
  const eventOnlyRoster=await edge({action:'roster',eventId:eventOnlyPublished.eventId});
  assert(eventOnlyRoster.some(row=>row.playerId===guestId&&row.name==='One Event Qualifier'));
  await role('postgres');
  assert.equal(Number(await value('select count(*) from public.ges_players where id=$1',[guestId])),0);
  await role('authenticated',organiser);

  const plan=makePlan('scratch',divisions);
  const publish=await saveDraft(plan);
  assert.notEqual(publish.draftId,corporateId);
  await assert.rejects(()=>value('select public.ges_matchplay_source($1,$2)',[publish.draftId,organiser]),{code:'42501'});
  assert.equal((await edge(publish,{actor:other,status:403})).code,'forbidden');
  assert.equal((await edge({...publish,revision:1},{status:409})).code,'revision_conflict');
  const published=await edge(publish);
  assert.match(published.code,/^[A-Z0-9]{6}$/);
  await role('authenticated',organiser);
  const lookup=(groupId,draftId)=>value('select public.ges_publication_for_draft($1,$2)',[groupId,draftId]);
  assert.equal((await lookup(group,publish.draftId)).id,published.eventId);
  assert.equal(await lookup(randomUUID(),publish.draftId),null);
  assert.equal(await lookup(group,incompleteId),null);
  await role('authenticated',other);
  assert.equal(await lookup(group,publish.draftId),null);
  await role('anon');
  await assert.rejects(()=>lookup(group,publish.draftId),{code:'42501'});
  await role('authenticated',organiser);
  assert.deepEqual(await edge(publish),published);
  assert.deepEqual((await edge({action:'publication',draftId:publish.draftId})).publication,published);
  const {eventId,code,playerCode}=published;
  assert.match(playerCode,/^M[0-9A-F]{5}$/);
  const board=opts=>edge({action:'board',eventId},opts);
  const roster=()=>edge({action:'roster',eventId});
  const event=await board();
  const at=(board,grade)=>board.draws[grade].state.config.scoringOpensAt;
  assert.equal(event.plan.grades.length,8);
  assert.equal(event.plan.categories,'both');
  assert.equal(event.draws['men-1'].state.seats.length,16);
  assert.equal(event.draws['women-1'].state.seats.length,8);
  const opens=Date.parse('2026-12-02T22:15:00Z');
  assert.deepEqual(at(event,'men-1'),Array(4).fill(opens));
  assert.deepEqual(at(event,'women-1'),[null,...Array(3).fill(opens+3600000)]);
  assert.equal((await roster()).length,96);
  const closeEarly=await edge({action:'close',eventId},{status:409});
  assert.equal(closeEarly.code,'final_unconfirmed');
  await role('anon');
  assert.deepEqual(await live('invitation',{code}),[{event_type:'matchplay'}]);
  await assert.rejects(()=>live('join',{code,player_id:ids[0]}),{code:'42501'});
  await assert.rejects(()=>live('spectate',{code}),{code:'42501'});
  const inspect=code=>edge({action:'inspect_code',code},{actor:null});
  const redeem=(code,{playerId,...options}={})=>edge({action:'redeem',code,...(playerId?{playerId}:{})},{actor:null,...options});
  const spectator=await redeem(code);
  assert.equal(spectator.role,'spectator');
  assert.equal(spectator.player,undefined);
  const spectrum=await board({token:spectator.token});
  assert.equal(spectrum.access.role,'spectator');
  assert.equal(spectrum.draws['men-1'].receipts,undefined);
  assert.doesNotMatch(json(spectrum),/@example\.invalid/);
  await edge({action:'roster',eventId},{token:spectator.token,status:403});
  await edge({action:'send_invites',eventId},{token:spectator.token,status:403});
  assert.equal(await inspect('FFFFFFFFFFFF'),null);

  const rows=await roster(), personal=new Map(rows.map(row=>[row.playerId,row]));
  assert.equal(new Set(rows.map(row=>row.code)).size,96);
  assert(rows.every(row=>/^[0-9A-F]{12}$/.test(row.code)));
  assert.equal(personal.get(ids[0]).teeTime,'09:30');
  assert.equal(personal.get(ids[15]).teeTime,'09:30');
  assert.equal(personal.get(ids[7]).teeTime,'09:38');
  const entry=await inspect(playerCode);
  assert.equal(entry.format,'scratch');
  assert.equal(entry.players.length,96);
  assert.doesNotMatch(json(entry),/@example\.invalid/);
  assert.equal(await redeem(playerCode),null);
  assert.equal((await redeem(code,{playerId:ids[0]})).role,'spectator');
  const tokens={};
  for(const id of ids){
    const {token,role}=await redeem(playerCode,{playerId:id});
    assert.equal(role,'player');
    tokens[id]=token;
  }
  await redeem(playerCode,{playerId:ids[0],status:409});
  assert.equal((await redeem(playerCode,{playerId:ids[0],token:tokens[ids[0]]})).token,tokens[ids[0]]);
  await edge({action:'read',eventId,gradeId:'women-1'},{token:tokens[ids[0]],status:403});
  await edge({action:'command',eventId,gradeId:'men-1',command:{}},{token:spectator.token,status:403});

  await edge({action:'sender_contact',eventId},{token:spectator.token,status:403});
  const contact=await edge({action:'sender_contact',eventId,command:{sender:'organiser',organiser:{name:'Match Director',phone:'02 5550 0100',email:'director@example.invalid'}}});
  assert.equal(contact.sender.replyTo,'director@example.invalid');
  await edge({action:'send_invites',eventId,command:{senderConfirmed:contact.sender}},{status:503});
  await edge({action:'sender_contact',eventId,command:{sender:'club'}},{status:409});
  assert.equal((await roster()).filter(row=>row.mail==='sending').length,96);
  const retryContact=await edge({action:'sender_contact',eventId});
  assert.deepEqual(await edge({action:'send_invites',eventId,command:{senderConfirmed:retryContact.sender}}),{sent:96});
  assert.equal(emailed[1].envelope.replyTo,'director@example.invalid');
  assert.deepEqual(emailed[0],emailed[1]);
  assert.deepEqual(await edge({action:'send_invites',eventId}),{sent:0});
  assert.equal((await roster()).filter(row=>row.mail==='sent').length,96);
  assert.equal(emailed[0].messages.length,96);
  assert.equal(new Set(emailed[0].messages.map(row=>row.to)).size,96);
  assert(emailed[0].messages.every(row=>row.code===playerCode && rows.find(entry=>entry.email===row.to)?.teeTime===row.teeTime));

  assert(await edge({action:'release',eventId,playerId:ids[0]}));
  await board({token:tokens[ids[0]],status:403});
  tokens[ids[0]]=(await redeem(playerCode,{playerId:ids[0]})).token;
  assert.deepEqual(await edge({action:'send_invites',eventId}),{sent:0});

  const releasePhones=(playerIds,options)=>edge({action:'release',eventId,command:{playerIds}},options);
  const beforeRelease=(await board()).draws;
  await releasePhones(ids.slice(0,16),{token:spectator.token,status:403});
  await releasePhones(ids.slice(0,16),{actor:other,status:403});
  await releasePhones([ids[0],randomUUID()],{status:400});
  assert.equal((await roster()).filter(row=>row.joined).length,96);
  assert.deepEqual(await releasePhones(ids.slice(0,16)),{released:16});
  await board({token:tokens[ids[0]],status:403});
  await board({token:tokens[ids[16]]});
  assert.deepEqual(await releasePhones(ids.slice(0,16)),{released:0});
  assert.deepEqual(await releasePhones(ids),{released:80});
  assert.deepEqual((await board()).draws,beforeRelease);
  assert.equal((await roster()).filter(row=>row.mail==='sent').length,96);
  for(const id of ids)tokens[id]=(await redeem(playerCode,{playerId:id})).token;

  async function command(gradeId,key,id,operation,fields={},status=200){
    const token=tokens[id];
    const revision=(await board({token})).draws[gradeId].revision;
    return edge({action:'command',eventId,gradeId,command:{
      key,operation,requestId:randomUUID(),expectedRevision:revision,...fields
    }},{token,status});
  }
  assert.equal((await command('men-1','r0m0',ids[0],'acknowledge',{},409)).code,'scoring_not_open');
  await edge({action:'open_scoring',eventId,gradeId:'men-1'});
  assert.equal(at(await board(),'women-1')[1],opens+3600000);
  const first='men-1',key='r0m0';
  const [a,b]=model.opponents(event.draws[first].state,key);
  await command(first,key,a,'acknowledge');
  await command(first,key,b,'acknowledge');
  for(const [id,kind,strokes] of [[a,'own',4],[a,'marked',5],[b,'own',5],[b,'marked',6]])
    await command(first,key,id,'score',{kind,hole:1,value:strokes,baseValue:null});
  assert.equal(model.matchState((await board({token:spectator.token})).draws[first].state,key).issues,1);
  await command(first,key,b,'score',{kind:'marked',hole:1,value:4,baseValue:6});
  assert.equal(model.matchState((await board({token:spectator.token})).draws[first].state,key).played,1);
  assert.deepEqual(await releasePhones([a]),{released:1});
  await board({token:tokens[a],status:403});
  tokens[a]=(await redeem(playerCode,{playerId:a})).token;
  assert.equal(model.matchState((await board({token:tokens[a]})).draws[first].state,key).played,1);

  // The supported draw sizes both advance to a final with the same player connections.
  for(const grade of event.plan.grades){
    await edge({action:'open_scoring',eventId,gradeId:grade.id});
    const start=model.firstRound(event.draws[grade.id].state);
    for(let round=start;round<=3;round++){
      for(let match=0;match<2**(3-round);match++){
        const key=model.keyFor(round,match), latest=(await board()).draws[grade.id].state;
        const [a,b]=model.opponents(latest,key);
        await command(grade.id,key,a,'acknowledge');
        await command(grade.id,key,b,'acknowledge');
        const result=await command(grade.id,key,b,'concede_match',{by:'b'});
        assert.equal(model.matchState(result.state,key).winnerId,a);
      }
    }
  }
  assert.deepEqual(await edge({action:'close',eventId}),{archived:true});
  const archive=await board();
  assert(Object.values(archive.draws).every(draw=>draw.archivedAt&&model.matchState(draw.state,'r3m0').accepted));
  assert.equal(await inspect(code),null);
  await releasePhones([ids[0]],{status:400});

  const handicapPlan=makePlan('handicapped',[divisions[0],divisions[4]]);
  const handicap=await edge(await saveDraft(handicapPlan));
  const handicapBoard=await edge({action:'board',eventId:handicap.eventId});
  assert.deepEqual(at(handicapBoard,'men-1'),Array(4).fill(opens));
  assert.deepEqual(at(handicapBoard,'women-1'),[null,...Array(3).fill(opens)]);
  assert.equal(handicapBoard.draws['women-1'].state.config.clubIndex[17],18);
  await edge({action:'open_scoring',eventId:handicap.eventId});
  const opened=await edge({action:'board',eventId:handicap.eventId});
  assert.equal(at(opened,'men-1')[0],now);
  assert.equal(at(opened,'women-1')[1],now);

  const mensQuarterfinals=structuredClone(divisions[0]);
  mensQuarterfinals.seeds=mensQuarterfinals.seeds.slice(0,8);
  mensQuarterfinals.rounds[0]={date:'',time:''};
  for(const format of ['scratch','handicapped']){
    const {eventId:shortEvent}=await edge(await saveDraft(makePlan(format,[mensQuarterfinals])));
    const {draws}=await edge({action:'board',eventId:shortEvent});
    const draw=draws['men-1'].state;
    assert.equal(model.firstRound(draw),1);
    assert.equal(draw.seats.length,8);
    assert.equal(draw.config.scoringOpensAt[0],null);
    assert.equal(draw.config.scoringOpensAt[1],Date.parse('2026-12-03T01:45:00Z'));
    const quarterfinals=await edge({action:'roster',eventId:shortEvent});
    assert.equal(quarterfinals.length,8);
    assert.equal(quarterfinals.find(row=>row.playerId===ids[0]).teeTime,'13:00');
    assert.equal(quarterfinals.find(row=>row.playerId===ids[7]).teeTime,'13:00');
    assert.equal(quarterfinals.find(row=>row.playerId===ids[3]).teeTime,'13:08');
  }

  const singlePlayoff = makePlan('handicapped', [{...divisions[0],
    rounds: divisions[0].rounds.map((_, index) => ({date:'2026-12-'+(3+7*index).toString().padStart(2,'0'),time:''}))
  }]);
  Object.assign(singlePlayoff.matchplaySetup, {
    singleHandicapPlayoff: true,
    groupOneTimes: ['07:30', '08:15', '08:30', '08:55'],
    teeScheduling: 'grouped',
    sharedRoundDates: true
  });
  const {eventId: singlePlayoffId} = await edge(await saveDraft(singlePlayoff));
  const {draws: singlePlayoffDraws} = await edge({action:'board', eventId:singlePlayoffId});
  assert.deepEqual(Object.keys(singlePlayoffDraws), ['men-1']);
  assert.equal(model.firstRound(singlePlayoffDraws['men-1'].state), 0);
  assert.equal(singlePlayoffDraws['men-1'].state.seats.length, 16);
  const replacementPlan=structuredClone(singlePlayoff);
  replacementPlan.matchplaySetup.divisions[0].rounds.forEach((round,index)=>{
    round.date=new Date(Date.now()+(index+7)*86400000).toISOString().slice(0,10);
  });
  replacementPlan.date=replacementPlan.matchplaySetup.divisions[0].rounds[0].date;
  const reserveId=randomUUID(),otherReserveId=randomUUID();
  replacementPlan.matchplaySetup.divisions[0].reserves=[
    {id:reserveId,name:'First Reserve',email:'reserve@example.com',playingHcp:-2,eventPlayer:true},
    {id:otherReserveId,name:'Second Reserve',email:'second-reserve@example.com',playingHcp:7,eventPlayer:true}
  ];
  const replacementDraft=await saveDraft(replacementPlan);
  const replacementEvent=await edge(replacementDraft);
  const replace={action:'replace_player',eventId:replacementEvent.eventId};
  const oldRoster=await edge({action:'roster',eventId:replacementEvent.eventId});
  const oldPlayer=oldRoster.find(row=>row.playerId===ids[0]);
  const displaced=await redeem(replacementEvent.playerCode,{playerId:ids[0]});
  const anotherPlayer=await redeem(replacementEvent.playerCode,{playerId:ids[1]});
  assert.deepEqual((await edge(replace))[0].reserves.map(row=>row.id),[reserveId,otherReserveId]);
  await edge(replace,{token:displaced.token,status:403});
  await edge({...replace,command:{outgoing:ids[0],reserve:ids[1]}},{status:409});
  assert.match((await edge({...replace,command:{outgoing:ids[0],reserve:otherReserveId}},{status:409})).error,
    /first available reserve/);
  assert.deepEqual(await edge({...replace,command:{outgoing:ids[0],reserve:reserveId}}),
    {name:'First Reserve',seed:1,gradeId:'men-1',playerId:reserveId});
  const replacementState=(await edge({action:'board',eventId:replacementEvent.eventId})).draws['men-1'].state;
  assert.equal(replacementState.seats[0],reserveId);
  assert.equal(replacementState.qualifyingHandicaps[reserveId],-2);
  assert.equal(replacementState.qualifyingHandicaps[ids[0]],undefined);
  const replacementRoster=await edge({action:'roster',eventId:replacementEvent.eventId});
  assert.equal(replacementRoster.length,16);
  const promoted=replacementRoster.find(row=>row.playerId===reserveId);
  assert.equal(promoted.teeTime,oldPlayer.teeTime);
  assert.equal(promoted.email,'reserve@example.com');
  assert.equal(promoted.mail,'ready');
  assert.notEqual(promoted.code,oldPlayer.code);
  assert.equal(await redeem(replacementEvent.playerCode,{playerId:ids[0]}),null);
  await edge({action:'board',eventId:replacementEvent.eventId},{token:displaced.token,status:403});
  assert.equal((await redeem(replacementEvent.playerCode,{playerId:ids[1],token:anotherPlayer.token})).token,anotherPlayer.token);
  assert.deepEqual((await edge(replace))[0].reserves.map(row=>row.id),[otherReserveId]);
  await edge({...replace,command:{outgoing:ids[1],reserve:reserveId}},{status:409});
  await edge({action:'open_scoring',eventId:replacementEvent.eventId});
  assert.deepEqual(await edge(replace),[]);
  await edge({...replace,command:{outgoing:ids[1],reserve:otherReserveId}},{status:409});
  const shortPlayoff = structuredClone(singlePlayoff);
  shortPlayoff.matchplaySetup.divisions[0].seeds.length=8;
  shortPlayoff.confirmed.length=shortPlayoff.fieldSize=8;
  shortPlayoff.matchplaySetup.divisions[0].seeds.slice(1).forEach(seed=>{seed.email='';});
  const {eventId:shortPlayoffId}=await edge(await saveDraft(shortPlayoff));
  const {draws:shortPlayoffDraws}=await edge({action:'board',eventId:shortPlayoffId});
  assert.equal(model.firstRound(shortPlayoffDraws['men-1'].state),1);
  assert.equal(shortPlayoffDraws['men-1'].state.seats.length,8);
  const shortRoster=await edge({action:'roster',eventId:shortPlayoffId});
  assert.equal(shortRoster.filter(row=>!row.email).length,7);
  const withEmail=shortRoster.find(row=>row.email);
  assert.deepEqual(await edge({action:'player_email',eventId:shortPlayoffId,
    command:{playerId:withEmail.playerId,email:'corrected@example.com'}}),{saved:true});
  const corrected=(await edge({action:'roster',eventId:shortPlayoffId})).find(row=>row.playerId===withEmail.playerId);
  assert.equal(corrected.email,'corrected@example.com');
  assert.equal(corrected.code,withEmail.code);
  assert.deepEqual(await edge({action:'send_invites',eventId:shortPlayoffId}),{sent:1});
  assert.equal((await edge({action:'player_email',eventId:shortPlayoffId,
    command:{playerId:withEmail.playerId,email:'already-sent@example.invalid'}},{status:409})).code,'email_changed');
  const withoutEmail=shortRoster.find(row=>!row.email);
  assert.deepEqual(await edge({action:'player_email',eventId:shortPlayoffId,
    command:{playerId:withoutEmail.playerId,email:'late@example.invalid'}}),{saved:true});
  assert.deepEqual(await edge({action:'send_invites',eventId:shortPlayoffId}),{sent:1});
  assert.deepEqual(await edge({action:'send_invites',eventId:shortPlayoffId}),{sent:0});
  await db.exec('reset role');
  await query("update ges_matchplay_private.invitations set batch_started_at=now()-interval '31 seconds' where event_id=$1",[shortPlayoffId]);
  const singleSender=await edge({action:'sender_contact',eventId:shortPlayoffId,command:{
    sender:'organiser',organiser:{name:'Match Director',email:'director@example.com'}
  }});
  const singleSend={action:'send_invites',eventId:shortPlayoffId,command:{
    playerId:withEmail.playerId,email:corrected.email,senderConfirmed:singleSender.sender
  }};
  await edge({...singleSend,command:{...singleSend.command,email:'changed@example.com'}},{status:400});
  uncertain=true;
  await edge(singleSend,{status:503});
  const singleBatch=emailed.at(-1).batch;
  const retrySingleSender=await edge({action:'sender_contact',eventId:shortPlayoffId});
  assert.equal(retrySingleSender.pendingPlayerId,withEmail.playerId);
  await edge({action:'send_invites',eventId:shortPlayoffId},{status:409});
  assert.deepEqual(await edge({...singleSend,command:{...singleSend.command,senderConfirmed:retrySingleSender.sender}}),{sent:1});
  assert.equal(emailed.at(-1).batch,singleBatch);
  assert.deepEqual(emailed.at(-1).messages.map(row=>row.to),[corrected.email]);
  assert.deepEqual(await edge(singleSend),{sent:0});
  const invalidHandicap = structuredClone(singlePlayoff);
  invalidHandicap.matchplaySetup.divisions=[divisions[0],divisions[1]];
  assert.match((await edge(await saveDraft(invalidHandicap),{status:400})).error,/one handicap draw/);

  await role('postgres');
  await query("update public.ges_players set name='Same Name' where id=any($1::uuid[])",[[ids[0],ids[3]]]);
  const sharedNamePlan=makePlan('handicapped',[structuredClone(mensQuarterfinals)]);
  const repeatedEmail=structuredClone(sharedNamePlan);
  repeatedEmail.matchplaySetup.divisions[0].seeds[3].email=
    repeatedEmail.matchplaySetup.divisions[0].seeds[0].email.toUpperCase();
  assert.equal((await edge(await saveDraft(repeatedEmail),{status:400})).code,'invalid_draw');
  const nameConflict=await edge(await saveDraft(sharedNamePlan),{status:400});
  assert.match(nameConflict.error,/Middle initial needed/);
  await role('postgres');
  await query("update public.ges_players set name='Same A Name' where id=$1",[ids[3]]);
  const {eventId:sharedNameEvent}=await edge(await saveDraft(sharedNamePlan));
  const sharedNameRoster=(await edge({action:'roster',eventId:sharedNameEvent})).filter(row=>['Same Name','Same A Name'].includes(row.name));
  assert.deepEqual(sharedNameRoster.map(row=>row.teeTime).sort(),['13:00','13:08']);
  assert.deepEqual(await edge({action:'send_invites',eventId:sharedNameEvent}),{sent:8});
  const sharedNameMail=emailed.at(-1).messages.filter(row=>['Same Name','Same A Name'].includes(row.name));
  for(const player of sharedNameRoster)assert.equal(sharedNameMail.find(row=>row.to===player.email).teeTime,player.teeTime);

  // A weekly 96-player field uses the same published schedule for the draw and invitations.
  const weekly=structuredClone(divisions);
  for(const [index,division] of weekly.entries()){
    const men=division.category==='men';
    division.finalHoles=[0,4,5].includes(index)?36:18;
    division.rounds=['2026-12-05','2026-12-12','2026-12-19','2026-12-26'].map((date,r)=>({
      date,time:index===0&&r===3?'09:00':''
    }));
    // The women's shorter draw starts on the men's first playoff day.
    if(!men)division.rounds=division.rounds.map((round,r)=>r<1?round:{...round,date:r===1?'2026-12-05':r===2?'2026-12-12':'2026-12-26'});
  }
  const groupedPlan=makePlan('scratch',weekly);
  groupedPlan.matchplaySetup.teeScheduling='grouped';
  groupedPlan.matchplaySetup.sharedRoundDates=true;
  groupedPlan.matchplaySetup.groupOneTimes=['07:30','08:00','08:30','08:55'];
  const {eventId:groupedEvent,code:groupedCode}=await edge(await saveDraft(groupedPlan));
  const groupedBoard=()=>edge({action:'board',eventId:groupedEvent});
  const scheduled=await groupedBoard();
  assert.deepEqual(scheduled.draws['men-1'].state.config.times,['07:30','08:00','08:30','09:00']);
  assert.equal(scheduled.draws['women-1'].state.config.dates[1],'2026-12-12');
  assert.deepEqual(['men-1','women-1','men-2','women-2'].map(id=>scheduled.draws[id].state.config.times[1]),
    ['08:00','08:16','08:32','08:48']);
  const customPlan=structuredClone(groupedPlan);
  customPlan.matchplaySetup.teeOrder=['men-1','men-2','women-1','women-2','men-3','women-3','men-4','women-4'];
  const {eventId:customEvent}=await edge(await saveDraft(customPlan));
  const reordered=await edge({action:'board',eventId:customEvent});
  assert.deepEqual(['men-1','men-2','women-1','women-2'].map(id=>reordered.draws[id].state.config.times[1]),
    ['08:00','08:16','08:32','08:48']);
  assert.equal(scheduled.draws['men-2'].state.config.times[0],'08:02');
  assert.equal(scheduled.draws['men-1'].state.config.secondTimes[0],'12:00');
  assert.equal(model.teeTime(scheduled.draws['men-1'].state,0,0),'07:30');
  assert.equal(model.teeTime(scheduled.draws['men-1'].state,0,7),'07:30');
  assert.equal(model.teeTime(scheduled.draws['men-1'].state,0,2,true),'12:08');
  assert.equal(model.teeTime(scheduled.draws['men-1'].state,0,6),'07:38');
  const invitations=await edge({action:'roster',eventId:groupedEvent});
  assert.equal(invitations.find(row=>row.playerId===ids[5]).teeTime,'07:30');
  assert.equal(invitations.find(row=>row.playerId===ids[2]).teeTime,'07:38');
  assert.equal(invitations.find(row=>row.playerId===ids[0]).secondTeeTime,'12:00');
  const revisions=Object.fromEntries(Object.entries(scheduled.draws).map(([id,draw])=>[id,draw.revision]));
  const changeTee={action:'reschedule_tees',eventId:groupedEvent,command:{revisions,
    edits:[{gradeId:'men-1',round:3,time:'09:30'}]}};
  const publicConnection=await redeem(groupedCode);
  await edge(changeTee,{token:publicConnection.token,status:403});
  assert.deepEqual(await edge(changeTee),{saved:true});
  assert.equal((await edge(changeTee,{status:409})).code,'revision_conflict');
  const rescheduled=await groupedBoard();
  assert.equal(rescheduled.draws['men-1'].state.config.times[3],'09:30');
  assert.equal(rescheduled.draws['men-1'].state.config.secondTimes[3],'14:00');
  assert.equal(rescheduled.draws['men-2'].state.config.times[3],'09:46');
  const newRevisions=Object.fromEntries(Object.entries(rescheduled.draws).map(([id,draw])=>[id,draw.revision]));
  const rescheduleDates={action:'reschedule_tees',eventId:groupedEvent,command:{revisions:newRevisions,
    dateEdits:[{round:1,date:'2026-12-13'},{round:2,date:'2026-12-20'}]}};
  await edge(rescheduleDates,{token:publicConnection.token,status:403});
  assert.deepEqual(await edge(rescheduleDates),{saved:true});
  const changed=await groupedBoard();
  for(const [id,{state}] of Object.entries(changed.draws)){
    assert.deepEqual(state.config.dates.slice(1),['2026-12-13','2026-12-20','2026-12-26']);
    assert.deepEqual(state.config.times,rescheduled.draws[id].state.config.times);
    assert.equal(at(changed,id)[1]-at(rescheduled,id)[1],86400000);
  }
  const played=structuredClone(changed.draws);
  played['men-1'].state.matches.r0m0={holes:{1:{}}};
  assert.throws(()=>model.revisedTeeSchedules(played,[],[{round:0,date:'2026-12-06'}]),/has started/);
  const futureOpening=at(changed,'men-1')[3];
  await edge({action:'open_scoring',eventId:groupedEvent,gradeId:'men-1'});
  assert.equal(at(await groupedBoard(),'men-1')[3],futureOpening);

  const splitDivisions=structuredClone(weekly.slice(0,7));
  const menDates=['2026-12-05','2026-12-12','2026-12-19','2026-12-26'];
  const womenDates=['','2026-12-10','2026-12-17','2026-12-24'];
  for(const division of splitDivisions){
    division.finalHoles=division.name.endsWith(' grade 1')?36:18;
    const dates=division.category==='men'?menDates:womenDates;
    division.rounds=dates.map(date=>({date,time:''}));
  }
  const splitPlan=makePlan('scratch',splitDivisions);
  Object.assign(splitPlan.matchplaySetup,{structure:'both',teeScheduling:'grouped',sharedRoundDates:true,
    separateCategoryDates:true,groupOneTimesByCategory:{
      men:['07:30','08:00','08:30','08:55'],women:['','08:10','08:45','09:05']
    }});
  splitDivisions[1].rounds[1].time='08:20';
  const {eventId:splitId,code:splitCode}=await edge(await saveDraft(splitPlan));
  const splitSpectator=await redeem(splitCode);
  const splitBoard=()=>edge({action:'board',eventId:splitId},{token:splitSpectator.token});
  const split=await splitBoard();
  const finalsOrder=['men-1','women-1','men-2','women-2','men-3','women-3','men-4'];
  for(const [id,{state}] of Object.entries(split.draws)){
    const men=id.startsWith('men');
    assert.deepEqual(state.config.dates,men?menDates:['2026-12-10','2026-12-10','2026-12-17','2026-12-26']);
    assert.equal(state.seats.length,men?16:8);
  }
  assert.deepEqual(finalsOrder.map(id=>split.draws[id].state.config.times[3]),
    ['08:55','09:05','09:13','09:21','09:29','09:37','09:45']);
  assert.deepEqual(finalsOrder.map(id=>split.draws[id].state.config.secondTimes[3]),
    ['13:25','13:35',null,null,null,null,null]);
  assert.equal(split.draws['women-1'].state.config.times[1],'08:10');
  assert.equal(split.draws['women-1'].state.config.times[2],'08:45');
  assert.equal(split.draws['men-1'].state.config.times[1],'08:00');
  assert.equal(split.draws['men-2'].state.config.times[1],'08:20');
  const localRoster=ids.map((id,i)=>({id,name:'Qualifier '+(i+1)}));
  for(const category of ['men','women']){
    const only=makePlan('scratch',splitDivisions.filter(division=>division.category===category));
    Object.assign(only.matchplaySetup,{structure:category,teeScheduling:'grouped',sharedRoundDates:true,
      groupOneTimes:['08:00','08:00','08:00','08:00'],timeZone:'Australia/Brisbane'});
    const {states}=prepareScorerChampionship({plan:only,course:{...course,id:only.course1},players:localRoster});
    assert.equal(Object.keys(states).length,category==='men'?4:3);
    const first=states[category+'-1'];
    const round=model.firstRound(first);
    assert.equal(first.config.scoringOpensAt[round],Date.parse(first.config.dates[round]+'T07:45:00+10:00'));
    only.matchplaySetup.structure='both';
    assert.throws(()=>prepareScorerChampionship({plan:only,course:{...course,id:only.course1},players:localRoster}),
      /selected play-off structure/);
  }
  const fullWomen=structuredClone(splitDivisions[4]);
  fullWomen.seeds.push(...structuredClone(splitDivisions[5].seeds));
  fullWomen.rounds[0].date='2026-12-03';
  const women16=makePlan('scratch',[fullWomen]);
  Object.assign(women16.matchplaySetup,{structure:'women',teeScheduling:'grouped',sharedRoundDates:true,
    groupOneTimes:['08:00','08:00','08:00','08:00']});
  const oversizedWomen=await edge(await saveDraft(women16),{status:400});
  assert.match(oversizedWomen.error,/Women’s championship draws start at Round of 8/);
  women16.matchplaySetup.format='handicapped';
  women16.matchplaySetup.singleHandicapPlayoff=true;
  assert.match((await edge(await saveDraft(women16),{status:400})).error,/one handicap draw/);
  const womenHandicap=makePlan('handicapped',[splitDivisions[4]]);
  Object.assign(womenHandicap.matchplaySetup,{...women16.matchplaySetup,divisions:[splitDivisions[4]]});
  const {eventId:womenHandicapId}=await edge(await saveDraft(womenHandicap));
  const {draws:womenHandicapDraws}=await edge({action:'board',eventId:womenHandicapId});
  assert.deepEqual(Object.keys(womenHandicapDraws),['women-1']);
  assert.equal(womenHandicapDraws['women-1'].state.seats.length,8);
  assert.equal(model.firstRound(womenHandicapDraws['women-1'].state),1);
  const splitRevisions=board=>Object.fromEntries(Object.entries(board.draws).map(([id,draw])=>[id,draw.revision]));
  const moveWomen={action:'reschedule_tees',eventId:splitId,command:{revisions:splitRevisions(split),
    dateEdits:[{round:1,category:'women',date:'2026-12-11'}]}};
  await edge(moveWomen,{token:splitSpectator.token,status:403});
  assert.deepEqual(await edge(moveWomen),{saved:true});
  const moved=await splitBoard();
  assert.equal(moved.draws['women-3'].state.config.dates[1],'2026-12-11');
  assert.equal(at(moved,'women-3')[1]-at(split,'women-3')[1],86400000);
  assert.deepEqual(moved.draws['men-1'],split.draws['men-1']);
  const moveShared={action:'reschedule_tees',eventId:splitId,command:{revisions:splitRevisions(moved),
    dateEdits:[{round:3,date:'2026-12-27'}]}};
  await edge({...moveShared,command:{...moveShared.command,dateEdits:[{...moveShared.command.dateEdits[0],category:'women'}]}},{status:400});
  await edge(moveShared);
  const finals=await splitBoard();
  for(const [id,{state}] of Object.entries(finals.draws)){
    assert.equal(state.config.dates[3],'2026-12-27');
    const bracket=structuredClone(state);
    for(let round=model.firstRound(bracket);round<3;round++)
      for(let match=0;match<8/2**round;match++){
        const key=model.keyFor(round,match);
        const [winnerId]=model.opponents(bracket,key);
        bracket.matches[key].result={type:'walkover',winnerId};
      }
    assert.ok(model.opponents(bracket,'r3m0').every(id=>state.seats.includes(id)));
  }
  console.log('Split championship passed: 88 qualifiers, independent dates and scoring openings, seven alternating finals, rescheduling and advancement.');

  console.log('Championship integration passed: 96 players, eight divisions, private codes, spectator isolation, batch retry, scheduling, scoring and archive.');
  // Stroke Play uses the normal live publication, joining and scoring endpoints.
  const strokeCourse={...course,teeDetails:{middle:cards.teeDetails.back},teeScorecards:{middle:tee}};
  await role('service_role');
  await value('select public.ges_project_master_courses($1)',[json([
    {id:'molly',data:{...strokeCourse,name:'Mollymook GC',proEmail:'shop@mollymook.example'},revision:1},
    {id:'woll',data:{...strokeCourse,name:'Wollongong GC'},revision:1}
  ])]);
  await role('postgres');
  await query("update public.ges_groups set requested_course_ids=array['away-club-match','away-molly','away-woll'] where id=$1",[group]);
  await query("update ges_private.course_requests set legacy_revision=1 where group_id=$1",[group]);
  const strokeIds=ids.slice(0,4);
  const guestStrokeId=randomUUID();
  strokeIds[2]=guestStrokeId;
  await query('update public.ges_players set details=details||$2::jsonb where id=$1',[strokeIds[0],json({firstName:'Peter',email:'peter@example.invalid'})]);
  for (const [index,id] of strokeIds.slice(1,3).entries()) {
    await query('update public.ges_players set details=details||$2::jsonb where id=$1',[
      id,json({email:'stroke'+index+'@example.invalid'})
    ]);
  }
  await role('authenticated',organiser);
  const strokeDraft=await value("select public.ges_create_event($1,'TEST – Mollymook to Wollongong','2025-12-03',4)",[group]);
  const strokePlan={name:'TEST – Mollymook to Wollongong',date:'2025-12-03',dayDates:{day2:'2025-12-07'},
    timeZone:'Australia/Sydney',days:2,fieldSize:4,locked:true,status:'locked',confirmed:strokeIds,
    joiningProtocol:'role-codes',course1:'away-molly',course2:'away-woll',competitions:['single'],
    groupSetup:{day1:{groups:[strokeIds]},day2:{groups:[strokeIds]}},scoringMethods:{day1:'holeByHole',day2:'holeByHole'},
    dailyHandicaps:Object.fromEntries(['day1','day2'].map(day=>[day,Object.fromEntries(strokeIds.map(id=>[id,0]))]))};
  const organiserInformation={name:'Event Organiser',phone:'02 5550 0110',email:'setup@example.invalid'};
  await value('select public.ges_save_event($1,1,$2,$3,$4,$5)',[
    strokeDraft,strokePlan.name,strokePlan.date,strokePlan.fieldSize,json({event:{...strokePlan,organiserInformation,eventRoster:[
      {id:guestStrokeId,name:'One Event Golfer',active:true,ga:12,
        details:{firstName:'One',lastName:'Event Golfer',registration:'0001234567',email:'corporate@example.invalid'}}
    ]}})
  ]);
  const strokePayload={event:strokePlan,players:strokeIds.map(id=>({id,name:'Test golfer'}))};
  const strokeEvent=await live('create',{draft_id:strokeDraft,payload:strokePayload,player_rows:strokePayload.players});
  const privateRoster=await value("select planning_data#>'{event,eventRoster}' from public.ges_events where id=$1",[strokeDraft]);
  assert.equal(privateRoster[0].details.email,'corporate@example.invalid');
  const corporateIds=[...ids,...Array.from({length:4},randomUUID)];
  await role('postgres');
  for (const [index,id] of corporateIds.slice(96).entries())
    await query('insert into public.ges_players(id,group_id,name,ga) values($1,$2,$3,0)',[id,group,'Test Player '+(97+index)]);
  await role('authenticated',organiser);
  const hundredDraft=await value("select public.ges_create_event($1,'TEST – Oatlands Corporate 100','2025-12-03',100)",[group]);
  await assert.rejects(value("select public.ges_create_event($1,'TEST – Oversized corporate field','2025-12-03',101)",[group]));
  const corporateGroups=Array.from({length:25},(_,i)=>corporateIds.slice(i*4,i*4+4));
  const hundredPlan={...strokePlan,name:'TEST – Oatlands Corporate 100',fieldSize:100,confirmed:corporateIds,
    groupSetup:{day1:{groups:corporateGroups},day2:{groups:corporateGroups}},
    dailyHandicaps:Object.fromEntries(['day1','day2'].map(day=>[day,Object.fromEntries(corporateIds.map(id=>[id,0]))]))};
  await value('select public.ges_save_event($1,1,$2,$3,$4,$5)',[
    hundredDraft,hundredPlan.name,hundredPlan.date,hundredPlan.fieldSize,json({event:hundredPlan})
  ]);
  const hundredPlayers=corporateIds.map((id,i)=>({id,name:'Test Player '+(i+1)}));
  const publishedHundred=await live('create',{draft_id:hundredDraft,payload:{event:hundredPlan,players:hundredPlayers},player_rows:hundredPlayers});
  const hundredCodes=await value('select public.ges_organiser_role_codes($1)',[publishedHundred.event_id]);
  assert.equal((await live('invitation',{code:hundredCodes.playerCode})).length,100);
  console.log('Stroke Play capacity passed: 100 players published and 101 rejected.');
  const strokeCodes=await value('select public.ges_organiser_role_codes($1)',[strokeEvent.event_id]);
  assert.match(strokeCodes.playerCode,/^P[0-9A-F]{5}$/);
  assert.notEqual(strokeCodes.spectatorCode,strokeCodes.playerCode);
  await role('anon');
  assert.deepEqual(await live('invitation',{code:strokeCodes.spectatorCode}),[]);
  await assert.rejects(live('join',{code:strokeCodes.spectatorCode,player_id:strokeIds[0]}),/Player code/);
  await assert.rejects(live('spectate',{code:strokeCodes.playerCode}));
  assert.equal((await live('invitation',{code:strokeCodes.playerCode})).length,4);
  const golfer=await live('join',{code:strokeCodes.playerCode,player_id:strokeIds[0]});
  const watcher=await live('spectate',{code:strokeCodes.spectatorCode});
  const score={event_id:strokeEvent.event_id,day:1,player_id:strokeIds[0],
    score_data:{1:{self:{playerId:strokeIds[0],gross:4}}},expected_revision:null};
  await assert.rejects(live('save_score',{...score,token:watcher.token}));
  await live('save_score',{...score,token:golfer.token});
  const watched=await live('load',{event_id:strokeEvent.event_id,token:watcher.token});
  assert.equal(watched.scores.length,1);
  assert(!json(watched).includes('corporate@example.invalid'));
  assert(!json(watched).includes('0001234567'));
  assert(json(watched).includes('One Event Golfer'));

  const strokeEdge=createStrokeInvitationHandler({projectUrl,allowedOrigin,invitationEntryUrl:allowedOrigin+'/player.html',
    publishableKey:'public',serviceKey:'service-only',simulatedInvitations:true,
    send:async(url,{headers,body})=>{
      if(url.endsWith('/auth/v1/user'))return Response.json({id:headers.Authorization.slice(7)});
      await role('service_role');
      const name=url.split('/').at(-1);
      const args=Object.entries(JSON.parse(body)).map(([key,arg])=>key==='p_data'||arg!==null&&typeof arg==='object'?json(arg):arg);
      return Response.json(await value('select public.'+name+'('+args.map((_,i)=>'$'+(i+1)).join(',')+')',args));
    }
  });
  const invite=async(action,command,actor=organiser,status=200)=>{
    const response=await strokeEdge(new Request(allowedOrigin,{method:'POST',headers:{Origin:allowedOrigin,Authorization:'Bearer '+actor},
      body:json({action,eventId:strokeEvent.event_id,command})}));
    const result=await response.json();
    assert.equal(response.status,status,JSON.stringify(result));
    return result;
  };
  await invite('invitation_preview',undefined,other,403);
  const preview=await invite('invitation_preview');
  assert(preview.messages.some(message=>message.to==='corporate@example.invalid'));
  assert.equal(preview.senderRole,'organiser');
  assert.equal(preview.senderReady,true);
  assert.deepEqual(preview.organiser,organiserInformation);
  assert.equal(preview.sender.replyTo,organiserInformation.email);
  await invite('invitation_contact',{sender:'club'});
  const clubPreview=await invite('invitation_preview');
  assert.equal(clubPreview.sender.replyTo,'shop@mollymook.example');
  assert.match(clubPreview.messages[0].text,/Event Organiser · 02 5550 0110 · setup@example.invalid/);
  const mail=preview.messages.find(({to})=>to==='peter@example.invalid');
  assert.match(mail.text,/^Peter, you’re invited/);
  assert.doesNotMatch(mail.text,/played over|commencing/);
  assert.match(mail.html,/Join Stroke Play<\/a>/);
  assert.match(mail.text,/Day 1.*3 December 2025 at Mollymook GC/);
  assert.match(mail.text,/Day 2.*7 December 2025 at Wollongong GC/);
  assert(mail.text.includes('Your Player code is '+strokeCodes.playerCode));
  assert(mail.text.includes('to open the Golf Event Scorer app on your phone.'));
  assert(mail.text.includes('choose Install.'));
  assert(mail.text.includes('Add to Home Screen.'));
  assert(mail.text.includes('Spectator code '+strokeCodes.spectatorCode));
  await invite('invitation_contact',{sender:'organiser',organiser:{name:'Trip Organiser',phone:'02 5550 0100',email:'another@example.invalid'}});
  await invite('send_player_invitations',{reviewId:clubPreview.reviewId},organiser,409);
  const updated=await invite('invitation_preview');
  assert.equal(updated.sender.replyTo,'another@example.invalid');
  assert.match(updated.messages[0].text,/Trip Organiser · 02 5550 0100/);
  assert.equal(updated.messages.length,3);
  assert.deepEqual(await invite('send_player_invitations',{reviewId:updated.reviewId}),{count:3,delivery:'simulated'});
  const afterSend=await invite('invitation_preview');
  assert.equal(afterSend.messages.length,0);
  assert.equal(afterSend.rows.filter(row=>row.sent).length,3);
  assert.equal(afterSend.rows.filter(row=>!row.email).length,1);
  console.log('Scorer Stroke Play rehearsal passed: two venues, separate codes, player scoring, spectator read-only access and reviewed invitations.');
}finally{
  await db.close();
}
