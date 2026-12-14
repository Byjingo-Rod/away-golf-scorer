const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');

const code = fs.readFileSync(path.join(__dirname, '../build/safe-cloud.js'), 'utf8');
const online = {
  event: { name: 'TEST - Same-name golfers' },
  players: [
    { id: 'player-a', name: 'Alex Smith', ga: 12 },
    { id: 'player-b', name: 'Alex Smith', ga: null },
  ],
  courses: [{ id: 'course-a', name: 'Test course', par: 72 }],
};
const retained = [];

function organiserDevice(readPlan = () => ({ revision: 1, event_data: online }), updateEvent) {
  const storage = new Map();
  const window = {};
  vm.runInNewContext(code, {
    window,
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
  });
  const adapter = window.GolfSafeCloud.install({
    loadEvent: async () => ({ event: structuredClone(readPlan()), scores: [] }),
    updateEvent,
    safeControl: async (action, data) => {
      if (action === 'retain') {
        retained.push(structuredClone(data));
        return { id: 'review' };
      }
      assert.equal(action, 'list');
      return retained;
    },
  });
  return { adapter, storage };
}

(async () => {
  const first = organiserDevice();
  await first.adapter.loadEvent('event');
  first.adapter.reconcile('event', 'event', online, online, 1);

  const second = organiserDevice();
  await second.adapter.loadEvent('event');
  assert.equal(JSON.parse(second.storage.get('golfSafeSaves.v1'))['event:event::'].virgin, true);
  const browserPlan = structuredClone(online);
  browserPlan.players[0].identityLabel = 'Alex Smith (club A)';
  browserPlan.players[1].identityLabel = 'Alex Smith (club B)';
  browserPlan.players[0].ga = '12';
  browserPlan.players[1].ga = '   ';
  browserPlan.players.reverse();

  const reconciled = structuredClone(second.adapter.reconcile('event', 'event', browserPlan, online, 1));
  assert.deepEqual(reconciled.players.sort((a, b) => a.id.localeCompare(b.id)), online.players);
  assert.deepEqual(await second.adapter.safeConflicts('event'), []);
  assert.equal(second.adapter.pendingSafeSaves('event'), 0);

  const third = organiserDevice();
  await third.adapter.loadEvent('event');
  browserPlan.players.find(player => player.id === 'player-a').ga = '13';
  browserPlan.courses[0].par = 71;
  third.adapter.reconcile('event', 'event', browserPlan, online, 1);
  const [review] = await third.adapter.safeConflicts('event');
  assert.deepEqual(review.base, { players: [], courses: [] });
  assert.deepEqual(review.fields.map(field => field.path), [
    ['players', 'player-a', 'ga'],
    ['courses', 'course-a', 'par'],
  ]);
  retained.length = 0;
  const withdrawnPlayer = { id: 'player-x', name: 'Withdrawn golfer', ga: null };
  const removedCourse = { id: 'course-x', name: 'Removed course', par: 73 };
  const beforeWithdrawal = {
    ...online,
    players: [...online.players, withdrawnPlayer],
    courses: [...online.courses, removedCourse],
  };
  const afterWithdrawal = {
    ...online,
    courses: [...online.courses, { id: 'course-b', name: 'Online addition', par: 70 }],
  };
  let serverPlan = { revision: 1, event_data: beforeWithdrawal };
  const refreshDevice = organiserDevice(() => serverPlan);
  const uploads = [];
  const saveDevice = organiserDevice(() => serverPlan, async (id, data, status, revision) => {
    uploads.push({ revision, data: structuredClone(data) });
    return { revision: revision + 1, saved_data: data };
  });
  await refreshDevice.adapter.loadEvent('event');
  await saveDevice.adapter.loadEvent('event');
  serverPlan = { revision: 2, event_data: afterWithdrawal };

  const refreshed = await refreshDevice.adapter.loadEvent('event');
  const refreshedPlan = refreshDevice.adapter.reconcile(
    'event', 'event', beforeWithdrawal, refreshed.event.event_data, refreshed.event.revision,
  );
  assert.deepEqual(structuredClone(refreshedPlan), afterWithdrawal);
  assert.equal(refreshDevice.adapter.saveHealth('event').pendingPlans, 0);
  assert.deepEqual(await refreshDevice.adapter.safeConflicts('event'), []);

  await saveDevice.adapter.updateEvent('event', beforeWithdrawal, 'published');
  assert.deepEqual(uploads, [{ revision: 2, data: afterWithdrawal }]);
  assert.equal(saveDevice.adapter.saveHealth('event').pendingPlans, 0);
  assert.deepEqual(await saveDevice.adapter.safeConflicts('event'), []);
  const addingDevice = organiserDevice(() => serverPlan, async () => {
    assert.fail('A save awaiting membership review must not report success');
  });
  await addingDevice.adapter.loadEvent('event');
  const newPlayer = { id: 'player-y', name: 'New golfer', ga: null };
  const newCourse = { id: 'course-y', name: 'New course', par: 71 };
  const withAdditions = {
    ...afterWithdrawal,
    players: [...afterWithdrawal.players, newPlayer],
    courses: [...afterWithdrawal.courses, newCourse],
  };
  await assert.rejects(
    addingDevice.adapter.updateEvent('event', withAdditions, 'published'),
    error => error.code === 'GOLF_CONFLICT',
  );
  const [additionReview] = await addingDevice.adapter.safeConflicts('event');
  assert.deepEqual(additionReview.fields.map(field => field.path), [
    ['players', 'player-y'],
    ['courses', 'course-y'],
  ]);
  assert.deepEqual(additionReview.local.players.at(-1), newPlayer);
  assert.deepEqual(additionReview.local.courses.at(-1), newCourse);
  assert.equal(addingDevice.adapter.saveHealth('event').conflicts, 1);
  console.log('Second organiser saved copies: same-name roster agrees, genuine differences identify individual fields, and first sync keeps online membership.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
