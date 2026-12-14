const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
for(const file of ['app.js','dist/golf-event-scorer/app.js']){
 const src=fs.readFileSync(file,'utf8');const start=src.indexOf('  function bindEventGaControls('),end=src.indexOf('\n  function ',start+10);
 const a={value:'23',focus(){this.focused=true},select(){this.selected=true}},b={value:'12',focus(){this.focused=true},select(){this.selected=true}},readonly={readOnly:true};
 const categories=[{value:'men',onchange(){this.calls=(this.calls||0)+1}},{value:'women',onchange(){this.calls=(this.calls||0)+1}}];const button={},calculate={focus(){this.focused=true}};const saved=[];
 const ctx={$:id=>id==='#calculateEventHandicaps'?calculate:button,$$:()=>categories};vm.runInNewContext(src.slice(start,end),ctx);ctx.bindEventGaControls([a,readonly,b],input=>saved.push(input.value));
 assert.equal(a.tabIndex,1);assert.equal(b.tabIndex,2);assert.equal(readonly.tabIndex,-1);assert.equal(a.enterKeyHint,'next');assert.equal(b.enterKeyHint,'done');
 for(const key of ['Enter','Tab']){a.onkeydown({key,preventDefault(){}});assert(b.focused&&b.selected)}
 b.onkeydown({key:'Tab',shiftKey:true,preventDefault(){}});assert(a.focused);
 b.onkeydown({key:'Enter',preventDefault(){}});assert(calculate.focused);assert(saved.includes('23'));
 assert.equal(button.textContent,'Change All Men to Women');button.onclick();assert(categories.every(c=>c.value==='women'));assert.equal(categories[0].calls,1);assert.equal(button.textContent,'Change All Women to Men');
 button.onclick();assert(categories.every(c=>c.value==='men'));assert.equal(button.textContent,'Change All Men to Women');
 assert(src.includes('Score best ${Math.max(1, W.event.days - 1)} of ${W.event.days} rounds'));
}
console.log('Tablet GA: native input order, Next/Tab skips read-only estimates, category toggle and Scratch best-round choice passed in both apps.');
