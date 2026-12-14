const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const { competitionsHtml } = require('../draw-print');

const source = fs.readFileSync('app.js', 'utf8');
const start = source.indexOf('  function competitionPrintModel(');
const end = source.indexOf('\n  function printCompetitions(', start);
const event = {
  name: 'Autumn & Friends <TEST>',
  days: 2,
  course1: 'Killara GC',
  course2: 'Oatlands GC',
  competitions: ['combined', 'stroke', 'teamPutts', 'ntp'],
  strokeDailyResults: false,
  strokeAggregateEnabled: true,
  strokeAggregateMode: 'bestAggregate',
  puttingFormat: 'pairs',
  ntpSelections: { day2: [3, 11] },
};
const benefits = {
  dailyStableford: '3 Balls',
  overallStableford: 'Trophy',
  teamPutts: '1 Ball',
};
const context = vm.createContext({
  store: {event},
  eventDays: () => [1, 2],
  eventDate: day => day === 1 ? '30/11/26' : '01/12/26',
  australianDate: date => date,
  course: name => ({ name }),
  par3Mode: () => 'dailyPairs',
  scratchHandicapLimit: () => 10,
  formatPlayingHandicap: String,
  competitionDays: () => [1, 2],
  competitionBenefitText: (id, prizes) => prizes?.[id] || 'Prize not set',
  dailyCompetitionSummary: day => [
    { id: 'stableford-daily', name: 'Single Stableford' },
    { id: 'stroke', name: 'Stroke' },
    { id: 'stableford-aggregate', name: 'Overall Stableford', aggregate: true },
    ...(day === 1
      ? [{ id: 'teamPutts', name: 'Putting Competition' }]
      : [{ id: 'ntp', name: 'Nearest the Pin' }]),
  ],
  multiDayCompetitionSummary: () => [
    { id: 'stableford-aggregate', name: 'Single Stableford', detail: 'Best 1 of 2 rounds count.' },
  ],
  ntpCount: () => 2,
});
vm.runInContext(source.slice(start, end), context);
const before = JSON.stringify({event, benefits});
const model = context.competitionPrintModel(event, benefits);
assert.equal(JSON.stringify({event, benefits}), before);
assert.deepEqual(Array.from(model.sections[0].items, item => item.name), ['Single Stableford', 'Putting Competition']);
assert.equal(model.sections[0].items[0].prize, '3 Balls');
assert.match(model.sections[0].items[1].detail, /4BBB pair/);
assert.match(model.sections[1].context, /01\/12\/26 · Oatlands GC/);
assert.equal(model.sections[1].items[1].detail, 'Holes 3 and 11.');
assert.deepEqual(Array.from(model.sections[2].items, item => item.name), ['Overall Stableford', 'Overall Stroke Net']);
assert.equal(model.sections[2].items[0].prize, 'Trophy');
assert.match(model.sections[2].items[1].detail, /Best 1 of 2 rounds/);

const html = competitionsHtml(model);
assert.match(html, /Autumn &amp; Friends &lt;TEST&gt;/);
assert.match(html, /Prizes are quoted per winning player\. Nearest the Pin prizes apply to each listed hole\./);
assert.match(html, /<th scope="col">Prize<\/th>/);
assert.match(html, /@media print[^\n]+\.controls\{display:none\}/);
assert.doesNotMatch(html, /<TEST>|Scratch|>Prize not set</);
const nodes = {drawPrinter:{}, drawPdf:{}, drawClose:{}, drawPrintHelp:{}};
const win = {
  document:{open(){}, write(value){this.html=value;}, close(){}, getElementById:id=>nodes[id]},
  focus(){},
  print(){this.printed=true;},
};
const preview = vm.createContext({open:()=>win});
vm.runInContext(fs.readFileSync('draw-print.js','utf8'), preview);
preview.GolfDrawPrint.openCompetitions(model);
nodes.drawPdf.onclick();
assert.equal(win.printed,true);
assert.match(nodes.drawPrintHelp.textContent,/Save as PDF/);
console.log('Competition sheet: day and overall formats, prizes, NTP holes, read-only preview, escaped text and PDF action passed.');
