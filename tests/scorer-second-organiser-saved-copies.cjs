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

function organiserDevice() {
  const storage = new Map();
  const window = {};
  vm.runInNewContext(code, {
    window,
    localStorage: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) },
  });
  const adapter = window.GolfSafeCloud.install({
    loadEvent: async () => ({ event: { revision: 1, event_data: structuredClone(online) }, scores: [] }),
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
  console.log('Second organiser saved copies: same-name roster agrees and genuine differences identify the affected record and field.');
})().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
