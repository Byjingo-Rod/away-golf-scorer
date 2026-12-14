import {createMatchplayConnection} from './matchplay-connection.mjs';

import {scoringOpeningNotice} from './championship-setup.mjs';

export function createAwayMatchplayClient({request, userId, eventId, playerId, storage, model, view, locate, leave, rejoin}) {
  const event = {matchplay:{draws:{}}};
  let board, scorecard, gradeId, timer, pendingRefresh, mounted, stopped = false;
  let changed = true;
  let status = 'loading';
  const scoringClosedMessage = () => scoringOpeningNotice(board?.draws[gradeId]?.state.config.scoringScope);
  const active = () => !stopped && Boolean(locate());
  const call = (action, args = {}) => request({action,eventId,...args},userId);

  function setStatus(value, message) {
    status = value;
    const target = locate()?.status;
    if (!target) return;
    target.textContent = message || ({
      loading:'Connecting to Match Play…', connected:'Connected to Match Play',
      pending:'Scores are saved on this device and waiting to sync.',
      scoring_not_open:scoringClosedMessage(),
      sending:'Sending Match Play scores…', signin:'Reconnect with the account that opened this card.',
      conflict:'Compare the unsent entry with the saved card before continuing.'
    }[value] || value);
    const controls = locate()?.compare;
    if (controls) controls.hidden = value !== 'conflict' || !scorecard?.pending;
  }

  function showReconnect(host) {
    mounted = null;
    host.textContent = 'Reconnect to your Match Play scorecard to continue.';
    const button = host.ownerDocument.createElement('button');
    button.type = 'button';
    button.className = 'primary';
    button.textContent = 'Rejoin Match Play';
    button.onclick = rejoin;
    host.append(' ', button);
  }

  function render() {
    const target = locate();
    if (!active() || !board || !target) return;
    const {host,leaderboard} = target;
    if (!leaderboard && playerId && (board.access.role !== 'player' || board.access.playerId !== playerId)) {
      showReconnect(host);
      return;
    }
    const player = board.access.role === 'player' && !leaderboard;
    if (player && !gradeId) {
      host.textContent = 'Your name is no longer in the scoring draw. You can still view the leaderboard.';
      return;
    }
    const mode = player ? 'card' : 'board';
    if (mounted?.host === host && mounted.mode === mode) {
      if (changed) view.redraw();
      changed = false;
      return;
    }
    mounted = {host,mode};
    changed = false;
    const grades = player ? board.plan.grades.filter(grade=>grade.id===gradeId) : board.plan.grades;
    view.start({
      host,event,grades,connected:board.access,liveAway:true,
      leaderboard:!player,championship:!player&&grades.length>1,initialGrade:gradeId,
      initialRound:event.archivedAt ? 3 : model.firstRound(event.matchplay.draws[grades[0].id]),
      draw:leave,pending:()=>scorecard?.pending || 0,connectionStatus:()=>status,
      matchConcessionPending:key=>scorecard?.matchConcessionPending(key),
      command:player ? command=> {
        if (status === 'conflict') throw Error('Compare the unsent entry before continuing.');
        if (status === 'signin') throw Error('Reconnect with the account that opened this card.');
        if (status === 'scoring_not_open') throw Error(scoringClosedMessage());
        if (command.operation === 'acknowledge') {
          const draw = board.draws[gradeId].state;
          const [round] = model.location(command.key);
          const scheduled = draw.config.scoringOpensAt?.[round];
          const earlyStart = draw.config.openingStartedAt;
          const opensAt = round === model.firstRound(draw) && Number.isFinite(earlyStart)
            ? Math.min(scheduled, earlyStart) : scheduled;
          if (Number.isFinite(opensAt) && Date.now() < opensAt) throw Error(scoringClosedMessage());
        }
        const background = ['score','concede_hole','confirm_concession','concede_match'].includes(command.operation);
        const offline = navigator.onLine === false;
        if (!background && (offline || scorecard.pending)) throw Error('Wait for your saved entries to sync before continuing.');
        return scorecard.enqueue(command,{background,defer:offline}).then(()=>{
          if (offline) setStatus('pending');
        });
      } : undefined,
      preferredLie:round=>event.matchplay.draws[gradeId]?.config.roundSettings[round]?.preferredLie
    });
  }

  function install(snapshot) {
    const previous = board;
    board = snapshot;
    const playerId = board.access.playerId;
    const nextGrade = Object.keys(board.draws).find(id=>board.draws[id].state.seats.includes(playerId));
    if (nextGrade !== gradeId) {
      scorecard?.stop();
      gradeId = nextGrade;
      scorecard = gradeId ? createScorecard(playerId) : null;
      mounted = null;
    }
    changed ||= !previous || JSON.stringify(previous.access)!==JSON.stringify(board.access) ||
      Object.entries(board.draws).some(([id,draw])=>previous.draws[id]?.revision!==draw.revision);
    Object.assign(event.matchplay,board.plan);
    event.name = board.name;
    event.archivedAt = Object.values(board.draws).every(draw=>draw.archivedAt)
      ? Object.values(board.draws)[0]?.archivedAt : null;
    for (const [id,draw] of Object.entries(board.draws)) {
      if (id !== gradeId || !scorecard.pending) event.matchplay.draws[id] = draw.state;
    }
    if (scorecard?.pending) scorecard.restore();
  }

  function createScorecard(playerId) {
    const scoringGrade = gradeId;
    return createMatchplayConnection({
      request:(action,command)=>call(action,{gradeId:scoringGrade,...(command ? {command} : {})}),
      storage,key:`ges-matchplay:${eventId}:${userId}:${playerId}:${scoringGrade}`,
      playerSide:(state,key)=>model.opponents(state,key).indexOf(playerId)===0 ? 'a' : 'b',
      onState:({state,revision,pending})=>{
        if (!active() || gradeId !== scoringGrade) return;
        const authoritative = board.draws[scoringGrade];
        if (revision >= authoritative.revision || pending) event.matchplay.draws[scoringGrade] = state;
        changed = true;
        render();
      },
      onStatus:(value,reason)=>setStatus(reason==='scoring_not_open'?'scoring_not_open':value)
    });
  }

  async function refresh() {
    clearTimeout(timer);
    if (stopped) return;
    if (pendingRefresh) return pendingRefresh;
    pendingRefresh = Promise.resolve().then(async()=>{
      try {
        if (!active() || document.hidden || navigator.onLine===false) return;
        install(await call('board'));
        if (!active()) return;
        if (scorecard?.pending && status !== 'conflict') await scorecard.flush();
        if (scorecard && !scorecard.pending && board.draws[gradeId].revision !== scorecard.revision) await scorecard.refresh();
        if (!scorecard?.pending) setStatus('connected');
        render();
      } catch (error) {
        if (error.code === 'scoring_not_open') {
          setStatus('scoring_not_open');
          return;
        }
        if (['forbidden','not_found','unauthenticated'].includes(error.code)) {
          board = null;
          mounted = null;
          const target = locate();
          if (target && playerId && !target.leaderboard) showReconnect(target.host);
          else if (target) target.host.textContent = 'This Match Play view is unavailable.';
        }
        setStatus(error.code==='unauthenticated'?'signin':status==='conflict'?'conflict':'pending',
          scorecard?.pending && status!=='conflict' ? undefined : error.message);
      } finally {
        pendingRefresh = null;
        if (!stopped) timer = setTimeout(refresh,3500);
      }
    });
    return pendingRefresh;
  }

  async function compare(confirmRemoval) {
    if (!scorecard?.pending) return;
    const {pending,latest} = await scorecard.reviewConflict();
    const item = pending[0];
    const side = model.opponents(latest.state,item.key).indexOf(board.access.playerId)===0?'a':'b';
    const field = item.kind==='own' ? (side==='a'?'selfA':'selfB') : (side==='a'?'markerB':'markerA');
    const saved = latest.state.matches[item.key]?.holes[item.hole]?.[field];
    const summary = item.operation==='score'
      ? `Hole ${item.hole}: this device entered ${item.value}. The saved card shows ${saved ?? 'no score'}.`
      : 'This unsent Match Play entry could not be applied.';
    if (!confirmRemoval(summary+' Remove this unsent entry and keep the saved card?')) return;
    await scorecard.discardPendingAndReload(item.requestId);
    await refresh();
  }

  return {
    refresh,render,compare,
    openScorecard() {
      render();
      const target = locate();
      if (target && mounted?.host === target.host && mounted.mode === 'card') view.openScorecard();
    },
    stop(){stopped=true;clearTimeout(timer);scorecard?.stop();}
  };
}
