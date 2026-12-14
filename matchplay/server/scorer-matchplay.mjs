import {invitationContactInput,invitationEnvelope} from './stroke-invitation-email.mjs';
import {championshipDivisionIds,championshipTeeOrder,emailLooksValid,handicapPlayoffSizes} from '../championship-setup.mjs';
import * as model from '../matchplay-model.mjs';
import {createMatchplayHandler} from './matchplay-handler.mjs';
import {createMatchplayService, MatchplayError, publicSnapshot} from './matchplay-service.mjs';
import {preparePublishedDraw} from './matchplay-publication.mjs';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const fail = (code,message,status=400) => { throw new MatchplayError(code,message,status); };
const invalid = message => fail('invalid_draw',message);

export function prepareScorerChampionship({plan,course,players}) {
  const setup=plan?.matchplaySetup;
  if(plan?.eventType!=='matchplay'||!setup||!['scratch','handicapped'].includes(setup.format)
    ||!Array.isArray(setup.divisions)||setup.divisions.length<1||setup.divisions.length>8||
    !setup.timeZone||!Number.isInteger(setup.interval)||setup.interval<1||setup.interval>60)
    invalid('Complete the event format, time zone, tee interval and divisions.');
  const singleHandicapPlayoff=setup.format==='handicapped'&&(setup.singleHandicapPlayoff===true||setup.structure!==undefined);
  const firstDraw=setup.divisions[0];
  if(singleHandicapPlayoff&&(setup.divisions.length!==1||!handicapPlayoffSizes.includes(firstDraw?.seeds?.length)||
    firstDraw?.category==='women'&&firstDraw.seeds.length!==8))
    invalid('Enter one handicap draw with 8 or 16 men or eight women.');
  if(plan.days!==4||[1,2,3,4].some(day=>plan['course'+day]!==course?.id))
    invalid('Select an approved course for the play-offs.');
  const grouped=setup.teeScheduling==='grouped';
  if(grouped&&(setup.interval<5||setup.interval>15))invalid('Choose a tee interval from 5 to 15 minutes.');
  if(setup.divisions.some(d=>!d||!['men','women'].includes(d.category)))invalid('Select Men’s or Women’s for each division.');
  const categoriesPresent=new Set(setup.divisions.map(d=>d.category));
  const structure=categoriesPresent.size===2?'both':[...categoriesPresent][0];
  if(setup.structure!==undefined&&(setup.structure!==structure||structure==='both'&&setup.format!=='scratch'))
    invalid('The draws must match the selected play-off structure.');
  const standardOrder=grouped&&setup.format==='scratch'?championshipTeeOrder(championshipDivisionIds(setup.divisions)):[];
  const order=standardOrder.length?(setup.teeOrder??standardOrder):[];
  if(!Array.isArray(order)||order.length!==standardOrder.length||new Set(order).size!==order.length||
    order.some(id=>!standardOrder.includes(id)))invalid('Set the order of play using each division once.');
  const sharedDates=grouped&&setup.sharedRoundDates===true;
  const separate=sharedDates&&setup.separateCategoryDates===true;
  if(separate&&(setup.format!=='scratch'||categoriesPresent.size!==2))
    invalid('Separate playing dates require both men’s and women’s championship draws.');
  function roundDate(round,category){
    const eligible=setup.divisions.filter(d=>(round>0||d?.seeds?.length===16)&&
      (!separate||round===3||d.category===category));
    const lead=eligible.find(d=>d.category==='men')||eligible[0];
    return lead?.rounds?.[round]?.date;
  }
  const tvMessages=Object.fromEntries(['opening','closing'].map(key=>{
    const message=setup.tvMessages?.[key];
    return [key,message?.enabled===true?message.text:null];
  }));
  const roster=new Map(players.map(player=>[player.id,player]));
  const categories={men:0,women:0}, states={}, invitations=[];
  const divisionLabels=new Set(), selected=new Set(), emails=new Set();
  for(const division of setup.divisions){
    const {category,seeds,rounds,name}=division;
    const number=++categories[category];
    const size=seeds?.length;
    if(setup.format==='scratch'&&category==='women'&&size!==8)
      invalid('Women’s championship draws start at Round of 8.');
    if(number>(setup.format==='scratch'?4:1)||!Array.isArray(seeds)||!handicapPlayoffSizes.includes(size)||
       !Array.isArray(rounds)||rounds.length!==4||![18,36].includes(division.finalHoles))
      invalid('Complete the required draw size and first tee times for every division.');
    const label=String(name||'').trim();
    if(!label||label.length>80||divisionLabels.has(label.toLowerCase()))invalid('Give each division a distinct name.');
    divisionLabels.add(label.toLowerCase());
    const gradeId=category+'-'+number;
    const tees=category==='women'?course.womenTeeData:course;
    const card=tees?.teeScorecards?.[division.tee];
    if(!card||!Object.hasOwn(tees.teeScorecards,division.tee))invalid('Select a confirmed course scorecard and tee for '+label+'.');
    const dated=sharedDates?rounds.map((round,index)=>({...round,date:roundDate(index,category)})):rounds;
    const schedule=size===8?[dated[1],...dated.slice(1)]:dated;
    const timeAt=r=>r.time||(grouped?'07:30':'');
    if(schedule.some(r=>typeof r?.date!=='string'||typeof r?.time!=='string'||
       Number.isNaN(Date.parse(r.date+'T'+timeAt(r)+':00Z'))||
       new Date(r.date+'T'+timeAt(r)+':00Z').toISOString().slice(0,10)!==r.date)||
      !grouped&&schedule.some((r,i)=>i>0&&r.date+r.time<schedule[i-1].date+schedule[i-1].time))
      invalid('Set valid tee times in round order for '+label+'.');
    if(!grouped&&division.finalHoles===36&&(!/^([01]\d|2[0-3]):[0-5]\d$/.test(division.secondTime||'')||
      division.secondTime<=schedule[3].time))
      invalid('Set the later tee time for the second 18 holes of '+label+'.');
    const qualifiers=seeds.map(({id,email='',playingHcp})=>{
      const player=roster.get(id);
      if(!player||selected.has(id))invalid('Select a different active group player for each seed.');
      if(email!==''&&!emailLooksValid(email))invalid('Check the email address for '+player.name+'.');
      const address=email.trim().toLowerCase();
      if(address&&emails.has(address))invalid('Each qualifier must have a unique email address.');
      if(address)emails.add(address);
      selected.add(id);
      invitations.push({playerId:id,gradeId,email,name:player.name,division:label});
      return {name:player.name, playingHcp};
    });
    let clubIndex;
    if(setup.format==='handicapped'){
      try{clubIndex=model.primaryClubIndex(card);}
      catch(error){invalid(error.message);}
    }
    const tee=tees.teeDetails?.[division.tee]?.name||division.tee;
    const state=preparePublishedDraw({
      title:plan.name,division:label,fieldSize:size,scheduled:18,format:setup.format,
      grade:{category,number},course:course.name,tee,qualifiers,
      dates:schedule.map(r=>r.date),times:schedule.map(timeAt),intervals:schedule.map(()=>setup.interval),
      indexSource:clubIndex?'club':'universal',timeZone:setup.timeZone,tvMessages,
      rounds:schedule.map((_,i)=>({courseName:course.name,teeLabel:tee,startHole:1,scheduled:grouped||i===3?division.finalHoles:18,
        par:card.par?.map(Number),metres:card.metres?.map(Number),clubIndex}))
    },{allowSameName:true,qualifyingPlayingHandicaps:true});
    state.seats=seeds.map(seed=>seed.id);
    state.players.forEach((player,i)=>{player.id=state.seats[i];});
    model.freezeQualifyingHandicaps(state);
    state.config.requireTurnConfirmation=true;
    state.config.singleTee=true;
    if(grouped)state.config.teeSchedule={seededOpening:true,...(sharedDates?{sharedRoundDates:true}:{}),
      ...(separate?{separateCategoryDates:true}:{}),
      ...(order.length?{divisionOrder:order.indexOf(gradeId)}:{}),timeZone:setup.timeZone,anchors:schedule.map(r=>r.time||null)};
    const round=model.firstRound(state);
    if(!/^\d{2}:\d{2}$/.test(model.teeTime(state,round,size/2-1)))
      invalid('Set earlier first tee times so every opening match starts on the scheduled day for '+label+'.');
    if(!grouped&&division.finalHoles===36)state.config.secondTimes[3]=division.secondTime;
    states[gradeId]=state;
  }
  if(plan.fieldSize!==selected.size||!Array.isArray(plan.confirmed)||
    plan.confirmed.length!==selected.size||new Set(plan.confirmed).size!==selected.size||
    plan.confirmed.some(id=>!selected.has(id)))invalid('The saved roster does not match the seeded draw.');
  const duplicate=model.duplicatePlayerName(invitations);
  if(duplicate)invalid('Middle initial needed. Use distinct display names for '+duplicate+' on the group roster.');
  const draws=Object.values(states);
  if(grouped){
    try{model.applyTeeSchedule(states,{
      firstTeeTime:(_,round)=>setup.groupOneTimes?.[round],
      categoryFirstTeeTime:(config,round)=>setup.groupOneTimesByCategory?.[config.grade.category]?.[round]
    });}
    catch(error){invalid(error.message);}
    for(const state of draws)state.config.scoringScope=setup.format==='scratch'?'division':'event';
    return {states,invitations};
  }
  const firstOpen=state=>state.config.scoringOpensAt[model.firstRound(state)];
  const eventOpens=Math.min(...draws.map(firstOpen));
  for(const state of draws){
    const opens=setup.format==='scratch'?firstOpen(state):eventOpens;
    state.config.scoringOpensAt=state.config.scoringOpensAt.map(value=>value===null?null:opens);
    state.config.scoringScope=setup.format==='scratch'?'division':'event';
  }
  return {states,invitations};
}

const testInvitationEvent='44c76b35-5ee0-4922-82c0-9e23c0009394';
const testInvitationIntro="Whoops!!! What do I have here. Have I won something? NO Rod's just testing his App. By the way Sam's top Qualifier AGAIN and Rod missed the cut even in a virtual; event he controls!!!";

export function createScorerMatchplayHandler({projectUrl,publishableKey,serviceKey,allowedOrigin,sendEmailBatch,fetcher=fetch,now=Date.now,emailFrom='',verifiedFromDomains=''}){
  async function rpc(name,args){
    const response=await fetcher(projectUrl+'/rest/v1/rpc/ges_matchplay_'+name,{
      method:'POST',headers:{apikey:serviceKey,Authorization:'Bearer '+serviceKey,'Content-Type':'application/json'},
      body:JSON.stringify(args),signal:AbortSignal.timeout(15000)
    });
    if(response.status===204)return null;
    const result=await response.json();
    if(!response.ok){
      const status={42501:403,PT409:409,22023:400,P0001:400}[result.code];
      if(status)fail(status===403?'forbidden':status===409?'revision_conflict':'invalid_draw',result.message,status);
      throw new Error('Match Play database request failed.');
    }
    return result;
  }
  async function authenticate(headers){
    const token=headers.get('x-matchplay-token');
    if(token&&uuid.test(token)){
      // Request receipts need a stable identity without retaining the bearer token.
      const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token));
      const userId=Array.from(new Uint8Array(hash),byte=>byte.toString(16).padStart(2,'0')).join('');
      return {userId,token,actor:null};
    }
    const authorization=headers.get('Authorization');
    if(authorization?.startsWith('Bearer ')){
      const response=await fetcher(projectUrl+'/auth/v1/user',{
        headers:{apikey:publishableKey,Authorization:authorization},signal:AbortSignal.timeout(10000)
      });
      if(response.ok){
        const user=await response.json();
        if(!user.is_anonymous&&uuid.test(user.id))return {userId:user.id,actor:user.id,token:null};
      }
    }
    return null;
  }
  function scope(principal,resource){
    if(!uuid.test(resource.eventId||'')||resource.gradeId&&!/^(men|women)-[1-4]$/.test(resource.gradeId))
      fail('invalid_resource','Select a valid Match Play event and division.');
    return {p_event:resource.eventId,p_actor:principal.actor,p_token:principal.token};
  }
  const read=(principal,resource)=>rpc('read',{
    ...scope(principal,resource),p_grade:resource.gradeId||null
  });
  const save=(principal,resource,revision,state,receipts,action)=>rpc('write',{
    ...scope(principal,resource),p_grade:resource.gradeId||null,p_revision:revision,p_state:state,p_receipts:receipts,p_action:action
  });
  function scoring(principal,resource){
    if(!resource.gradeId)fail('invalid_resource','Select your Match Play division.');
    let firstRead;
    return createMatchplayService({
      now,
      membership:async()=> (await (firstRead??=read(principal,resource))).access,
      store:{
        read:async()=>{const record=await (firstRead||read(principal,resource));firstRead=null;return record;},
        compareAndSwap:(_,revision,next)=>save(principal,resource,revision,next.state,next.receipts,'score')
      }
    });
  }
  async function source(principal,body){
    if(!principal.actor)fail('forbidden','Sign in with your approved organiser account.',403);
    if(!uuid.test(body.draftId||''))fail('invalid_draw','Choose a saved group event.');
    return rpc('source',{p_draft:body.draftId,p_actor:principal.actor});
  }
  async function withPlayerCode(publication,actor){
    if(!publication)return publication;
    const playerCode=await rpc('player_code',{p_event:publication.eventId,p_actor:actor});
    return {...publication,playerCode};
  }
  async function control(principal,resource,action){
    const record=await read(principal,{eventId:resource.eventId});
    if(record.access.role!=='organiser')fail('forbidden','Approved organiser access required.',403);
    if(record.archivedAt&&action==='close')return {archived:true};
    if(record.archivedAt)fail('event_archived','This event has closed.',409);
    const draws=Object.entries(record.draws);
    if(action==='close'&&draws.some(([,draw])=>!model.matchState(draw.state,'r3m0').accepted))
      fail('final_unconfirmed','Every division must have a confirmed final before closing.',409);
    if(action==='open_scoring'&&draws[0][1].state.config.format==='scratch'&&!resource.gradeId)
      fail('invalid_draw','Choose the scratch division to open.');
    const revisions=Object.fromEntries(draws.map(([id,draw])=>[id,draw.revision]));
    const changed=await rpc('control',{
      ...scope(principal,resource),p_grade:resource.gradeId||null,
      p_revisions:revisions,p_action:action,p_now:now()
    });
    if(!changed)fail('revision_conflict','Scoring changed. Try again.',409);
    return action==='close'?{archived:true}:{opened:true};
  }
  function openingTeeTimes(draws){
    const times=new Map();
    for(const {state} of Object.values(draws)){
      const round=model.firstRound(state);
      for(let match=0;match<state.seats.length/2;match++){
        const teeTime=model.teeTime(state,round,match);
        const secondTeeTime=state.config.teeSchedule&&state.config.secondTimes[round]
          ?model.teeTime(state,round,match,true):undefined;
        for(const id of model.opponents(state,model.keyFor(round,match))){
          if(id)times.set(id,{teeTime,secondTeeTime,course:state.config.course,firstDate:state.config.dates[round]});
        }
      }
    }
    return times;
  }
  function withTeeTime(row,times){
    return {...row,...times.get(row.playerId)};
  }
  const verifiedDomains=new Set(verifiedFromDomains.toLowerCase().split(',').map(domain=>domain.trim()).filter(Boolean));
  async function senderContact(principal,resource,update) {
    if(!principal.actor)fail('forbidden','Approved organiser access required.',403);
    const args={p_event:scope(principal,resource).p_event,p_actor:principal.actor};
    const settings=await rpc('invitation_contact',{...args,p_data:update===undefined?null:invitationContactInput(update)});
    if(!settings)fail('forbidden','Only the organiser manages invitations.',403);
    if(update!==undefined&&settings.pending)fail('invitation_pending','Check the outstanding send before changing the sender.',409);
    const organiser=settings.organiser||{};
    const role=settings.sender||'club';
    const club=settings.club||{};
    const {intro:claimedIntro,selectedPlayerId,selectedEmail,...sender}=settings.envelope||{
      ...invitationEnvelope({organiser,role,explicit:true,clubName:club.name},club,emailFrom,verifiedDomains),
      ...(role==='organiser'&&organiser.phone?{organiserPhone:organiser.phone,organiserName:organiser.name}:{}),
    };
    let intro=claimedIntro;
    if(args.p_event===testInvitationEvent&&!settings.envelope){
      const players=await rpc('roster',args);
      if(players.some(row=>row.email)&&!players.some(row=>row.mail==='sent'))intro=testInvitationIntro;
    }
    return {organiser,role,sender,intro,pendingPlayerId:selectedPlayerId,pending:settings.pending,ready:!!settings.pending||!!sender.preferred};
  }
  async function email(principal,resource,command){
    if(!principal.actor)fail('forbidden','Approved organiser access required.',403);
    if(!sendEmailBatch)fail('email_configuration','An approved invitation sender must be configured before sending.',503);
    const single=command?.playerId!==undefined;
    if(single&&(!uuid.test(command.playerId||'')||!emailLooksValid(command.email)||/\.invalid$/i.test(command.email)||!command.senderConfirmed))
      fail('invalid_email','Select a player with a deliverable email address.');
    const args={p_event:scope(principal,resource).p_event,p_actor:principal.actor};
    const times=openingTeeTimes((await read(principal,resource)).draws);
    const playerCode=await rpc('player_code',args);
    let job;
    if(command?.senderConfirmed||args.p_event===testInvitationEvent) {
      const reviewed=await senderContact(principal,resource);
      if(!reviewed.ready)fail('invalid_sender','Enter an email address for the selected sender.',400);
      if(command?.senderConfirmed&&JSON.stringify(reviewed.sender)!==JSON.stringify(command.senderConfirmed))
        fail('invitation_review_changed','The sender changed. Review the invitation before sending.',409);
      job=await rpc('contact_claim',{...args,p_envelope:{
        ...reviewed.sender,...(reviewed.intro?{intro:reviewed.intro}:{}),
        ...(single?{selectedPlayerId:command.playerId,selectedEmail:command.email}:{})
      }});
    } else job=await rpc('email_claim',args);
    if(!job)return {sent:0};
    let ids;
    const roster=await rpc('roster',args);
    const playersByEmail=new Map(roster.map(row=>[row.email,row.playerId]));
    try{
      ids=await sendEmailBatch({...job,messages:job.messages.map(row=>({
        ...row,...times.get(playersByEmail.get(row.to)),...(playerCode?{code:playerCode}:{})
      }))});
    }
    catch(error){
      if(error.rejected)await rpc('email_result',{...args,p_batch:job.batch,p_ids:null,p_rejected:true});
      fail('email_send',error.rejected?'The email provider rejected the batch. Review the sender setup and retry.':
        'The provider response was unclear. Retry to check the same batch without sending another copy.',503);
    }
    if(!Array.isArray(ids)||ids.length!==job.messages.length||ids.some(id=>typeof id!=='string'||!id))
      fail('email_send','The confirmation was incomplete. Retry to check the same batch.',503);
    await rpc('email_result',{...args,p_batch:job.batch,p_ids:ids,p_rejected:false});
    return {sent:ids.length};
  }
  return createMatchplayHandler({
    authenticate,allowedOrigin,publicationFields:['draftId','revision'],controlFields:['playerId'],
    service:{
      async entry(body,headers){
        const code=String(body.code||'').trim().toUpperCase();
        if(!/^(?:[0-9A-Z]{6}|[0-9A-F]{12}|M[0-9A-F]{5})$/.test(code))
          fail('invalid_code','Enter your spectator or personal player code.');
        const token=headers.get('x-matchplay-token');
        if(/^M[0-9A-F]{5}$/.test(code))return rpc('shared_entry',{p_code:code,
          p_player:typeof body.playerId==='string'&&body.playerId.length<=80?body.playerId:null,
          p_token:uuid.test(token||'')?token:null,p_claim:body.action==='redeem'});
        return rpc('entry',{p_code:code,p_claim:body.action==='redeem',
          p_token:uuid.test(token||'')?token:null});
      },
      publication:async(principal,body)=>({publication:await withPlayerCode((await source(principal,body)).publication,principal.actor)}),
      async publish(principal,body){
        const snapshot=await source(principal,body);
        if(snapshot.publication)return withPlayerCode(snapshot.publication,principal.actor);
        if(!Number.isSafeInteger(body.revision)||body.revision!==snapshot.revision)
          fail('revision_conflict','The saved draw changed. Reopen it before publishing.',409);
        return withPlayerCode(await rpc('publish',{p_draft:body.draftId,p_actor:principal.actor,
          p_revision:body.revision,p_state:prepareScorerChampionship(snapshot)}),principal.actor);
      },
      async board(principal,resource){
        const record=await read(principal,{eventId:resource.eventId}), entries=Object.entries(record.draws);
        const categories=new Set(entries.map(([,draw])=>draw.state.config.grade.category));
        const grades=entries.map(([id,draw])=>({id,name:draw.state.config.division,...draw.state.config.grade}));
        return {name:record.name,access:record.access,
          plan:{grades,categories:categories.size===2?'both':grades[0].category,format:entries[0][1].state.config.format},
          draws:Object.fromEntries(entries.map(([id,draw])=>[id,publicSnapshot({...draw,archivedAt:record.archivedAt})]))};
      },
      read:(principal,resource)=>scoring(principal,resource).read(principal,resource),
      command:(principal,resource,command)=>scoring(principal,resource).command(principal,resource,command),
      openScoring:(principal,resource)=>control(principal,resource,'open_scoring'),
      async rescheduleTees(principal,resource,command){
        const record=await read(principal,{eventId:resource.eventId});
        if(record.access.role!=='organiser')fail('forbidden','Approved organiser access required.',403);
        if(record.archivedAt)fail('event_archived','This event has closed.',409);
        const revisions=Object.fromEntries(Object.entries(record.draws).map(([id,draw])=>[id,draw.revision]));
        if(Object.entries(revisions).some(([id,value])=>command?.revisions?.[id]!==value))
          fail('revision_conflict','The draw changed. Reopen the tee schedule and try again.',409);
        let configs;
        try{configs=model.revisedTeeSchedules(record.draws,command.edits,command.dateEdits);}
        catch(error){invalid(error.message);}
        const saved=await rpc('reschedule_tees',{
          p_event:resource.eventId,p_actor:principal.actor,p_revisions:revisions,p_configs:configs
        });
        if(!saved)fail('revision_conflict','The draw changed. Reopen the tee schedule and try again.',409);
        return {saved:true};
      },
      close:(principal,resource)=>control(principal,resource,'close'),
      async roster(principal,resource){
        const rows=await rpc('roster',{p_event:scope(principal,resource).p_event,p_actor:principal.actor});
        const times=openingTeeTimes((await read(principal,resource)).draws);
        return rows.map(row=>withTeeTime(row,times));
      },
      async release(principal,resource,command){
        if(!principal.actor)fail('forbidden','Approved organiser access required.',403);
        const args={p_event:scope(principal,resource).p_event,p_actor:principal.actor};
        if(command===undefined)return rpc('release_shared',{...args,p_player:resource.playerId});
        const ids=command?.playerIds;
        if(!Array.isArray(ids)||ids.length<1||ids.length>96||new Set(ids).size!==ids.length||
          ids.some(id=>typeof id!=='string'||!uuid.test(id)))
          fail('invalid_request','Select players from this event and try again.');
        return {released:await rpc('release_phones',{...args,p_players:ids})};
      },
      async player_email(principal,resource,command){
        if(!principal.actor)fail('forbidden','Approved organiser access required.',403);
        const {playerId,email}=command||{};
        if(!uuid.test(playerId||'')||!emailLooksValid(email))fail('invalid_email','Select a qualifier and enter a valid email address.');
        const saved=await rpc('player_email',{
          p_event:scope(principal,resource).p_event,p_actor:principal.actor,p_player:playerId,p_email:email
        });
        if(!saved)fail('email_changed','This email has already been added or the event is closed. Refresh the list.',409);
        return {saved:true};
      },
      async replace_player(principal,resource,command){
        if(!principal.actor)fail('forbidden','Approved organiser access required.',403);
        if(command!==undefined&&(!uuid.test(command?.outgoing||'')||!uuid.test(command?.reserve||'')))
          invalid('Choose the player who withdrew and their reserve.');
        return rpc('replace_player',{
          p_event:scope(principal,resource).p_event,p_actor:principal.actor,
          p_outgoing:command?.outgoing??null,p_reserve:command?.reserve??null
        });
      },
      sender_contact:senderContact,
      send_invites:email
    }
  });
}
