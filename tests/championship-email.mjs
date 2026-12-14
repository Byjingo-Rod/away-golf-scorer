import assert from 'node:assert/strict';
import {invitationHtml,invitationText} from '../matchplay/invitation-template.mjs';
import {createInvitationSender} from '../matchplay/server/invitation-email.mjs';

const entryUrl='https://scorer.example.invalid/matchplay.html';
const recipient={to:'player-one@example.invalid',name:'Player One',division:'Men’s A Grade',code:'AABBCCDDEEFF',teeTime:'08:00'};
assert.match(invitationText({...recipient,format:'scratch',entryUrl}),/scheduled first tee time for your division\./);
assert.match(invitationText({...recipient,format:'handicapped',entryUrl}),/scheduled first tee time for the play-offs\./);
const job={batch:'preview-batch',title:'Test championship',format:'scratch',messages:[
  recipient,{to:'player-two@example.invalid',name:'Player Two',division:'Women’s A Grade',code:'FFEEDDCCBBAA',teeTime:'13:08'}
]};
const sender=createInvitationSender({key:'fixture',from:'club@example.invalid',entryUrl,fetcher:async(url,opts)=>{
  assert.equal(url,'https://api.resend.com/emails/batch');
  assert.equal(opts.headers['Idempotency-Key'],'ges-matchplay/preview-batch');
  assert.equal(opts.headers['x-batch-validation'],'strict');
  const payload=JSON.parse(opts.body);
  assert.equal(payload.length,2);
  for(const [index,mail] of payload.entries()){
    const own=job.messages[index], other=job.messages[1-index];
    assert.deepEqual(mail.to,[own.to]);
    assert(mail.text.includes(own.code));
    assert.match(mail.html,/<strong style="font-size:32px[^>]*>/);
    assert(mail.html.includes(own.code));
    assert(!mail.html.includes(other.code));
    assert(!mail.html.includes(other.to));
    assert(mail.html.includes('scorer.example.invalid/away-golf-mascot-mini.png'));
    assert(mail.html.includes(entryUrl+'?join='+own.code));
    assert(mail.html.includes('Test championship'));
    assert(!mail.text.includes(other.code));
    assert(!mail.text.includes(other.to));
    assert(mail.text.includes(entryUrl+'?join='+own.code));
    assert(mail.text.includes('Use Chrome on Android or Safari on iPhone.'));
    assert(mail.text.includes('Add to Home Screen.'));
    assert(mail.text.includes('Your tee time is '+['8:00 am','1:08 pm'][index]+' off the first tee.'));
  }
  return Response.json({data:[{id:'provider-first'},{id:'provider-second'}]});
}});
assert.deepEqual(await sender(job),['provider-first','provider-second']);
for(const [status,rejected] of [[422,true],[429,false],[503,false]]){
  const send=createInvitationSender({key:'fixture',from:'club@example.invalid',entryUrl,
    fetcher:async()=>Response.json({}, {status})});
  await assert.rejects(()=>send(job),{rejected});
}
const escaped=invitationHtml({...recipient,name:'<script>alert(1)</script>',title:'Players & Friends',entryUrl,format:'scratch'});
assert(escaped.includes('&lt;script&gt;'));
assert(!escaped.includes('<script>'));
assert(escaped.includes('Players &amp; Friends'));
const attempts=[];
const pendingSender=createInvitationSender({key:'fixture',from:'club@example.invalid',entryUrl,fetcher:async(_url,opts)=>{
  attempts.push({key:opts.headers['Idempotency-Key'],messages:JSON.parse(opts.body)});
  return attempts.length===1
    ? Response.json({name:'invalid_idempotent_request'},{status:409})
    : Response.json({data:[{id:'old-provider-first'},{id:'old-provider-second'}]});
}});
assert.deepEqual(await pendingSender(job),['old-provider-first','old-provider-second']);
assert.equal(attempts[0].key,attempts[1].key);
assert.deepEqual(attempts[1].messages,attempts[0].messages.map(({html,...plain})=>plain));
console.log('Championship invitation wording, recipient isolation and provider retry contract passed.');
