import assert from 'node:assert/strict';
import {prepareRepeatRequest} from '../products/golf-event-scorer-assets/repeat-event.mjs';
const values=new Map(),storage={getItem:k=>values.get(k)||null,setItem:(k,v)=>values.set(k,v)};let n=0;const id=()=>String(++n);
const first=prepareRepeatRequest(storage,'user','source','Monthly event','2026-12-01',id);assert.equal(first.requestId,'1');assert.equal(prepareRepeatRequest(storage,'user','source','Monthly event','2026-12-01',id).requestId,'1');assert.equal(n,1);
assert.equal(prepareRepeatRequest(storage,'user','source','Next month','2027-01-01',id).requestId,'2');assert.equal(prepareRepeatRequest(storage,'other','source','Next month','2027-01-01',id).requestId,'3');
assert.throws(()=>prepareRepeatRequest(storage,'u','s','Event','2026-02-30',id),/valid start date/);
assert.throws(()=>prepareRepeatRequest({...storage,setItem(){throw Error('quota')}},'u','s','Event','2026-12-01',id),/not saved/);
assert.throws(()=>prepareRepeatRequest({...storage,getItem:()=>'{broken'},'u','s','Event','2026-12-01',id),/could not be read/);
console.log('Next-event request: durable identity survives retries/reloads; changed events/accounts separate; quota/corrupt data block creation.');
