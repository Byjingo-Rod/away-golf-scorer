const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');

const source = fs.readFileSync(process.argv[2] || 'app.js', 'utf8');
const block = (start, end) => source.slice(source.indexOf('  function ' + start + '('), source.indexOf('  function ' + end + '('));
const men = { id: 'men', name: 'Alex Smith', noOfficialHandicap: true };
const women = { id: 'women', name: 'Jo Smith', noOfficialHandicap: true };
const actors = {
  esc:s=>String(s).replaceAll('&','&amp;').replaceAll('<','&lt;'),
  playerIdentityLabel:p=>p?.label||p?.name||'Player',
  NO_PARTNER_ID:'empty',
};
actors.playerDailyHandicap = (id, day) => {
  const value = { men: -2, women: 0, regular: 17 }[id];
  return value == null ? null : value + (day === 2 ? 1 : 0);
};
const ctx = vm.createContext(actors);
vm.runInContext(
  block('formatPlayingHandicap', 'handicapMagnitude') +
  block('drawTeamPlayerName', 'openArrangedTeamImport'), ctx);
const label = (p, id, day = 1) => ctx.teamPlayerHandicapHtml(p, id, day);
assert.match(label(men, 'men'), /Deemed Hcp \+2/);
assert.match(label(women, 'women'), /Deemed Hcp 0/);
assert.match(label({ ...men, label: 'Alex Smith (No G/L Number · ID player1)' }, 'men'), /Alex Smith \(ID player1\).*Deemed Hcp \+2/);
assert.match(label({ name: 'New Player' }, 'missing'), /Deemed Hcp —/);
assert.doesNotMatch(label({ name: 'A Player', golfLink: '1234567890' }, 'regular'), /1234567890|Deemed/);
assert.match(label({ name: 'A Player', golfLink: '1234567890', label: 'A Player (G/L 7890)' }, 'regular', 2), /G\/L 7890.*Hcp 18/);
assert.equal(label({ name: 'No Partner' }, 'empty'), 'No Partner');
console.log('Teams playing-handicap labels passed.');
