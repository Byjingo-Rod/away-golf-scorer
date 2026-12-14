import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import vm from 'node:vm';
import {strokeInvitationPlan} from '../matchplay/server/stroke-invitations.mjs';
import {createStrokeInvitationSender} from '../matchplay/server/stroke-invitation-email.mjs';

const event = {
  date:'2026-12-07',days:3,course1:'course',course2:'course',course3:'course',
  startMethods:{day1:'single',day2:'two',day3:'shotgun'},
  startHoles:{day1:[8],day2:[1,10]},
  startTimes:{day1:['07:30'],day2:['07:00','08:15'],day3:['13:05']},
  teeIntervals:{day1:[9],day2:[8,12]},
  groupSetup:{
    day1:{groups:[['first'],['player']],starts:[1,1]},
    day2:{groups:[['first'],['other'],['player']],starts:[10,1,10]},
    day3:{groups:[['player']],starts:[12]},
  },
};
const invitation = {
  name:'Corporate & Charity Golf',payload:{event,courses:[{id:'course',name:'Oatlands GC'}]},
  players:[{id:'player',name:'Andrew Sample',email:'sample@example.invalid'}],
  playerCode:'P12345',spectatorCode:'ABC123',
};
const url='https://app.golfeventscorer.com/player.html';
const {rows:[mail]}=strokeInvitationPlan(invitation,{},url,{name:'Test Organiser',phone:'0412 345 678'});
assert.doesNotMatch(mail.text,/played over|commencing/);
for (const [day,time,hole] of [[1,'7:39 am',8],[2,'8:27 am',10],[3,'1:05 pm',12]]) {
  assert.ok(mail.text.split('\n').some(line=>line.startsWith('Day '+day)&&line.includes(`Tee time ${time} from Hole ${hole}`)));
  assert.ok(mail.html.includes(`Tee time ${time} from Hole ${hole}`));
}
assert.equal((mail.html.match(/Monday,? 7 December 2026/g)||[]).length,1);
assert.match(mail.html,/Corporate &amp; Charity Golf/);
assert.match(mail.html,/away-golf-mascot-mini\.png/);
assert.match(mail.html,/href="https:\/\/app\.golfeventscorer\.com\/player\.html\?join=P12345"[^>]*>Join Stroke Play<\/a>/);
assert.match(mail.html,/font-size:32px[^>]*>P12345<\/strong>/);
assert.match(mail.html,/0412 345 678/);

let sent;
const send=createStrokeInvitationSender({key:'mock-key',from:'sender@example.invalid',
  fetcher:async(_url,request)=>{
    sent=JSON.parse(request.body);
    return Response.json({data:[{id:'mock-accepted'}]});
  },
});
assert.deepEqual(await send({batch:'batch',messages:[{...mail,to:mail.email}]}),['mock-accepted']);
assert.equal(sent[0].html,mail.html);
assert.equal(sent[0].text,mail.text);

const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const context=vm.createContext({});
vm.runInContext(app.slice(app.indexOf('  function formatStrokeOrganiserPhone'),app.indexOf('  function strokeOrganiserFields')),context);
for(const value of ['0412345678','0412 345 678','(0412) 345-678','+61 412 345 678','0412\u00a0345\u00a0678'])
  assert.equal(context.formatStrokeOrganiserPhone(value),'0412 345 678');
assert.equal(context.strokeOrganiserComplete(null),false);
assert.equal(context.strokeOrganiserComplete({name:'Andrew',phone:'0412 345 678',email:'invalid'}),false);
assert.equal(context.strokeOrganiserComplete({name:'Andrew',phone:'0412 345 678',email:'sample@example.invalid'}),true);
console.log('Stroke Play invitation formats, personal tee times, join button, phone formatting and required details passed.');
