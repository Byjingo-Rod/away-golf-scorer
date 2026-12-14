const assert=require('node:assert/strict'),fs=require('node:fs'),vm=require('node:vm');
class Element {
 constructor(tag){this.tag=tag;this.children=[];this.dataset={};this.events={};this.value='';this.classList={add(){},remove(){},toggle(){}};}
 after(...nodes){const i=this.parentElement.children.indexOf(this);this.parentElement.children.splice(i+1,0,...nodes);for(const n of nodes)n.parentElement=this.parentElement;}
 append(...nodes){for(const n of nodes){this.children.push(n);n.parent=this;n.parentElement=this;}}
 insertBefore(node,before){const i=this.children.indexOf(before);this.children.splice(i,0,node);node.parent=this;}
 replaceChildren(...nodes){this.children=[];this.append(...nodes);}
 get options(){return this.children.filter(n=>n.tag==='option');}
 get firstChild(){return this.children[0]||this;}
 setAttribute(k,v){this[k]=v;}
 addEventListener(k,fn){(this.events[k]??=[]).push(fn);}
 dispatchEvent(e){for(const fn of this.events[e.type]||[])fn(e);}
 focus(){focused=this;}
 select(){this.selected=true;}
 querySelectorAll(selector){const found=[];const match=n=>{const a=selector.match(/^\[data-(card|info)="([^"]+)"\]$/);if(selector==='fieldset')return n.tag==='fieldset';if(selector==='[data-info]')return !!n.dataset.info;if(selector==='option[value="yards"]')return n.tag==='option'&&n.value==='yards';return a?n.dataset[a[1]]===a[2]:selector==='.include-tee'?n.className==='include-tee':false;};const walk=n=>{for(const c of n.children){if(match(c))found.push(c);walk(c);}};walk(this);return found;}
 querySelector(s){return this.querySelectorAll(s)[0];}
}
let focused;const ids=new Map();const document={getElementById:id=>{const walk=n=>{if(n.id===id)return n;for(const c of n.children){const found=walk(c);if(found)return found;}};for(const root of ids.values()){const found=walk(root);if(found)return found;}if(['copyMenSource','copyWomenDestination'].includes(id))return null;if(!ids.has(id))ids.set(id,new Element('div'));return ids.get(id);},createElement:tag=>new Element(tag),createTextNode:text=>Object.assign(new Element('text'),{textContent:text})};
const context={GolfCourseCategories:{...require("../course-categories.js")},confirm:()=>true,Option:class extends Element{constructor(text,value){super("option");this.textContent=text;this.value=value;}},document,URLSearchParams,location:{search:''},structuredClone,Event:class{constructor(type){this.type=type;}},window:{confirm:()=>true},console};vm.createContext(context);vm.runInContext(fs.readFileSync('course-locations.js','utf8'),context);context.GolfCourseLocations=context.window.GolfCourseLocations;
let source=fs.readFileSync(process.argv[2]||'products/golf-event-scorer-assets/courses.mjs','utf8').replace(/^import .*;\n/gm,'').replace(/initialise\(\)\.catch.*;\s*$/,'');source+='\nglobalThis.setCategoryForTest=value=>editorCategory=value;globalThis.renderForTest=render;globalThis.readForTest=holeInputs;';vm.runInContext(source,context);
const card={par:Array(18).fill(4),index:Array.from({length:18},(_,i)=>String(i+1)),metres:Array.from({length:18},(_,i)=>300+i)};
context.renderForTest({id:'test',name:'Test',details:{teeDetails:{middle:{name:'Middle',colour:'White',slope:'130',scratch:'72'}},teeScorecards:{middle:card}}});
const panels=ids.get('teeEditors').children,mid=panels.find(p=>p.dataset.tee==='middle');const table=mid.children.find(n=>n.tag==='fieldset').children.find(n=>n.className==='table-scroll').children[0];
assert.equal(table.children[0].children[0].children.length,8);assert.equal(table.children[1].children.length,9);assert.equal(table.children[1].children[0].children[0].textContent,1);assert.equal(table.children[1].children[0].children[4].textContent,10);
assert.deepEqual(Array.from(context.readForTest(mid,'metres'),n=>+n.value),card.metres);
const grid=mid.children.find(n=>n.tag==='fieldset').children[0],totals=grid.children.map(l=>l.children[0]).filter(n=>n.className==='calculated-total');assert.equal(totals.length,2);assert(totals.every(n=>n.readOnly));assert.equal(totals[0].value,72);assert.equal(totals[1].value,card.metres.reduce((a,b)=>a+b,0));
context.readForTest(mid,'metres')[0].value=400;mid.dispatchEvent({type:'input'});assert.equal(totals[1].value,card.metres.reduce((a,b)=>a+b,0)+100);
const inputs=field=>context.readForTest(mid,field);let prevented=false;
inputs('par')[0].dispatchEvent({type:'keydown',key:'Enter',preventDefault(){prevented=true;}});assert(prevented);assert.equal(focused,inputs('index')[0]);
inputs('index')[0].dispatchEvent({type:'keydown',key:'Enter',preventDefault(){}});assert.equal(focused,inputs('metres')[0]);
inputs('metres')[8].dispatchEvent({type:'keydown',key:'Enter',preventDefault(){}});assert.equal(focused,inputs('par')[9]);
inputs('metres')[17].dispatchEvent({type:'keydown',key:'Enter',preventDefault(){}});assert.equal(focused,inputs('par')[9]);
console.log('Passed: eight columns, nine rows, holes 1/10 paired, saved hole order, Enter across fields and hole 9 to 10');

context.setCategoryForTest('women');
const model={id:'selective',name:'Selective test',details:{teeDetails:{back:{name:'Back',colour:'Blue',slope:'140',scratch:'74'}},teeScorecards:{back:card},womenTeeData:{teeDetails:{front:{name:'Front',colour:'Red',slope:'120',scratch:'70'}},teeScorecards:{front:{...card,metres:Array(18).fill(200)}}}}};
context.renderForTest(model);
const womensPanels=ids.get('teeEditors').children,womensFront=womensPanels.find(p=>p.dataset.tee==='front');context.readForTest(womensFront,'metres')[0].value='222';
document.getElementById('copyMenSource').value='back';document.getElementById('copyWomenDestination').value='middle';
const copyButton=(()=>{let found;const walk=n=>{if(n.textContent==='Copy selected tee card')found=n;for(const c of n.children)walk(c);};walk(ids.get('courseFields'));return found;})();assert(copyButton);copyButton.onclick();
const womensMiddle=womensPanels.find(p=>p.dataset.tee==='middle');assert.equal(+context.readForTest(womensMiddle,'metres')[0].value,300);assert.equal(context.readForTest(womensFront,'metres')[0].value,'222');assert.equal(womensMiddle.querySelector('[data-info="slope"]').value,'140');assert.equal(document.getElementById('womenDataChecked').checked,false);
console.log('Passed: selective Men Back to Women Middle UI copy preserves another Women draft card and requires review.');

const positionSelect=document.getElementById('courseTeePositionCount');positionSelect.value='5';positionSelect.onchange();assert.equal(womensPanels.filter(p=>!p.hidden).length,5);const fifth=womensPanels.find(p=>p.dataset.tee==='tee5');context.readForTest(fifth,'par')[0].value='5';positionSelect.value='2';positionSelect.onchange();assert.equal(womensPanels.filter(p=>!p.hidden).length,2);assert.equal(fifth.hidden,true);assert.equal(fifth.querySelector('fieldset').disabled,true);positionSelect.value='5';positionSelect.onchange();assert.equal(context.readForTest(fifth,'par')[0].value,'5');assert.equal(womensPanels.filter(p=>!p.hidden).length,5);
console.log('Passed: Event Scorer position counts 2/5 hide extra cards without losing their draft values.');
