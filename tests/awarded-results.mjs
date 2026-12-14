import fs from 'node:fs';import vm from 'node:vm';import assert from 'node:assert/strict';
const ctx={window:{}};vm.createContext(ctx);vm.runInContext(fs.readFileSync(new URL('../awarded-results.js',import.meta.url),'utf8'),ctx);const aggregate=ctx.window.GolfAwardedResults.aggregate;
const members=[{id:'a',name:'Ann'},{id:'b',name:'Ben'},{id:'c',name:'Cathy'}];
const events=Array.from({length:10},(_,i)=>({eventId:'event'+i,name:'Event '+i,finishedAt:'yes',rounds:[{day:1,date:'2026-01-'+String(i+1).padStart(2,'0'),eligible:true,players:[{id:'a',name:'Ann',points:30+i},...(i<7?[{id:'b',name:'Ben',points:40}]:[])]}]}));
let r=aggregate(events,members,2026,2);assert.equal(r.count,8);assert.equal(r.rows.find(r=>r.id==='a').total,284);assert.equal(r.rows.find(r=>r.id==='b').total,280);assert.equal(r.rows.find(r=>r.id==='b').scores.filter(s=>s.missed&&s.counted).length,1);assert.equal(r.rows.find(r=>r.id==='c').total,0);
r=aggregate(events,members,2026,5);assert.equal(r.count,5);assert.equal(r.rows.find(r=>r.id==='b').total,200);
for(let drop=1;drop<=5;drop++){const result=aggregate(events,members,2026,drop);assert.equal(result.count,10-drop);assert.equal(result.rows[0].scores.filter(s=>!s.counted).length,drop);}
assert.equal(aggregate([...events,{...events[0],eventId:'test',test:true}],members,2026,2).rounds.length,10);
assert.equal(aggregate(events,members,2025,2).rounds.length,0);assert.equal(aggregate(events.slice(0,1),members,2026,5).count,0);
assert.throws(()=>aggregate([...events,events[0]],members,2026,2),/twice/);assert.throws(()=>aggregate(events,members,2026,6));
const tied=aggregate([1,2].map(n=>({eventId:String(n),finishedAt:'yes',rounds:[{day:1,date:'2026-03-01',eligible:true,players:members.map(p=>({...p,points:30}))}]})),members,2026,1);assert(tied.rows.every(r=>r.rank===1));
console.log('Annual aggregate: best y−1 through y−5, missed-event zeros, excess absences, annual boundaries, TEST exclusion, duplicate rejection and tied places passed.');
