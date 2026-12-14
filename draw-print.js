(function(root){
 'use strict';
 const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
 function pages(days){
  // Six is the ceiling; allow fewer teams when long names or short-team notes need space.
  const height=g=>69+(g.scorer?4:0)+(g.marker?4:0)+(g.name?Math.max(0,Math.ceil(g.name.length/27)-1)*4:0)+(g.division?Math.ceil(g.division.length/38)*4:0)+(g.players||[]).reduce((n,p)=>n+Math.max(0,Math.ceil(String(p.name||'').length/28)-1)*4,0)+Math.max(0,...(g.pairs||[]).map(p=>Math.ceil(String(p).length/30)-1))*3.3+(g.notes||[]).reduce((n,p)=>n+Math.ceil(String(p).length/55)*3.5,0);
  const sheets=[];
  for(const day of days){
   let groups=[],used=0;
   for(let i=0;i<day.groups.length;i+=2){
    const row=day.groups.slice(i,i+2);
    const size=Math.max(...row.map(height));
    // Reserve extra room for the event heading on the first A4 sheet.
    const limit=sheets.length?267:225;
    if(groups.length&&(groups.length+row.length>6||used+4+size>limit)){
     sheets.push({...day,groups});
     groups=[];
     used=0;
    }
    used+=(groups.length?4:0)+size;
    groups.push(...row);
   }
   if(groups.length)sheets.push({...day,groups});
  }
  return sheets;
 }

 function cartPages(days){
  return days.flatMap(day=>{
   const carts=[];
   for(const team of day.groups){
    const riders=team.players.filter(player=>!player.missing);
    for(let seat=0;seat<riders.length;seat+=2){
     carts.push({team,riders:riders.slice(seat,seat+2)});
    }
   }
   const sheets=[];
   for(let index=0;index<carts.length;index+=2){
    sheets.push({...day,carts:carts.slice(index,index+2)});
   }
   return sheets;
  });
 }
 function documentHtml(model,{cartAllocations=false}={}){
  const sheets=cartAllocations?cartPages(model.days):pages(model.days);
  if(!sheets.length)throw Error('Prepare the teams before printing.');
  const printTitle=cartAllocations?"Player's Cart Allocations":'The Draw';
  const pageHelp=cartAllocations?'Each page holds up to two cart signs.':'Each page contains at most six teams.';
  const assetUrl=path=>root.location?.href?new URL(path,root.location.href).href:path;
  const mascotUrl=assetUrl('./away-golf-mascot-mini.png');
  const blue=model.product==='Golf Event Scorer',ink=blue?'#164f86':'#18543a',light=blue?'#e1eefb':'#edf5ef';
  const card=g=>`<article class="team">${g.name?`<h2 class="teamTitle">${esc(g.name)}</h2>`:""}<header><div>${g.name?(blue?`<p>Group ${esc(g.number)}</p>`:""):`<h2>Group ${esc(g.number)}</h2>`}${g.division?`<p>${esc(g.division)}</p>`:""}<p>${esc(g.timeLabel||'Tee time')} ${esc(g.time)}</p>${g.gaLabel?`<p>${esc(g.gaLabel)}</p>`:""}</div><b class="hole">Starting Hole ${esc(g.hole)}</b></header><ol>${g.players.map(p=>`<li><span class="slot">${esc(p.slot)}</span><div><strong>${esc(p.name)}${p.playingHandicap? ` <span class="playingHandicap"${p.generic?' style="color:#a6202a"':""}>(${esc(p.playingHandicap)})</span>`:""}</strong><small>${esc(p.missing?'Missing player position':blue?'':p.noOfficialHandicap?'No Official Handicap':p.golfLink||'')}${p.awaiting?'Awaiting reply':''}</small></div></li>`).join('')}</ol>${g.scorer||g.marker?`<div class="partners">${g.scorer?`<div>Scorer: ${esc(g.scorer)}</div>`:""}${g.marker?`<div>Checking marker: ${esc(g.marker)}</div>`:""}</div>`:""}${g.notes?.length?`<div class="notes">${g.notes.map(n=>`<div>${esc(n)}</div>`).join('')}</div>`:''}${g.pairs?.length?`<div class="partners"><b>Partners in 4BBB</b><div>${g.pairs.map(pair=>`<span>${esc(pair)}</span>`).join('')}</div></div>`:''}</article>`;
  const cartSign=({team,riders},day)=>{
   const oatlands=/^oatlands (?:gc|golf club)$/i.test(String(day.courseName||'').trim());
   const teamNumber="Team "+team.number;
   const mascotImages=[];
   if(riders.some(player=>player.category!=="women"))mascotImages.push(mascotUrl);
   if(riders.some(player=>player.category==="women"))mascotImages.push(assetUrl('./away-golf-woman-mascot.png'));
   const title=team.name||(oatlands?"Welcome to Oatlands GC":teamNumber);
   return `<article class="cartSign">
   <header class="cartHeading${oatlands||mascotImages.length>1?" cartHeadingWide":""}">
    ${oatlands?`<img class="cartClubLogo" src="${esc(assetUrl('./assets/tv-oatlands-logo.webp'))}" alt="Oatlands Golf Club">`:""}
    ${team.name||oatlands?`<div class="cartTeamNumber">${esc(teamNumber)}</div>`:""}
    <h2>${esc(title)}</h2>
    <div class="cartMascots">${mascotImages.map(url=>`<img class="cartMascot" src="${esc(url)}" alt="">`).join("")}</div>
   </header>
   <div class="cartStart"><span>${esc(team.timeLabel||'Tee time')} <b>${esc(team.time)}</b></span><span>Starting hole <b>${esc(team.hole)}</b></span></div>
   <ul>${riders.map(player=>`<li>${esc(player.name)}</li>`).join('')}</ul>
   ${day.label?`<p class="cartDay">${esc(day.label)} · ${esc(day.date)} · ${esc(day.courseName)}</p>`:""}
  </article>`;
  };
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${esc(model.eventName)} — ${printTitle}</title><style>
@page{size:A4 portrait;margin:10mm}*{box-sizing:border-box}body{margin:0;background:#e8ebee;color:#172d25;font:11pt Arial,sans-serif}.controls{padding:16px;background:white;border-bottom:1px solid #bcc8c1;position:sticky;top:0;z-index:2}.controls button{font:inherit;padding:10px 16px;margin-right:8px;border:0;border-radius:5px;background:${ink};color:white;cursor:pointer}.controls p{margin:8px 0 0;font-size:10pt}.sheet{width:190mm;min-height:275mm;margin:12px auto;padding:0;background:white;display:flex;flex-direction:column;break-after:page;page-break-after:always}.sheet:last-child{break-after:auto;page-break-after:auto}.heading{position:relative;padding:4mm 24mm 3mm 0;border-bottom:2px solid ${ink};margin-bottom:4mm}.brand{color:${ink};font-weight:bold;font-size:10pt}.heading h1{margin:2mm 0;font-size:19pt;color:${ink};overflow-wrap:anywhere}.drawMascot{position:absolute;right:0;top:2mm;width:20mm;height:25mm;object-fit:contain}.heading p{margin:1mm 0;font-size:10pt}.status{font-weight:bold}.grid{display:grid;grid-template-columns:1fr 1fr;gap:4mm;align-content:start}.team{border:1px solid #b9cdc3;border-radius:3mm;overflow:hidden;break-inside:avoid;page-break-inside:avoid;min-width:0;background:#fff;min-height:67mm}.team header{padding:2.5mm;background:${light};display:flex;justify-content:space-between;gap:2mm}.team h2{font-size:12pt;margin:0;color:${ink}}.team .teamTitle{padding:2.5mm;background:${ink};color:white;font-weight:700;overflow-wrap:anywhere}.team header p{font-size:8.5pt;margin:1mm 0 0}.hole{align-self:center;background:#fff;border:1px solid #d8e2dc;border-radius:2mm;font-size:8pt;padding:1.5mm;white-space:nowrap}.team ol{list-style:none;padding:0 2.5mm;margin:0}.team li{display:flex;align-items:center;gap:2mm;min-height:8mm;border-bottom:1px solid #e4e9e6;padding:1mm 0}.team li:last-child{border:0}.slot{flex:0 0 4.5mm;height:4.5mm;border-radius:50%;background:${light};text-align:center;font:bold 8pt/4.5mm Arial}.team li div{min-width:0}.team strong{display:block;font-size:10pt;overflow-wrap:anywhere;color:${ink}}.team .playingHandicap{font-size:8.5pt;white-space:nowrap}.team small{display:block;font-size:7.5pt;overflow-wrap:anywhere}.partners{background:${light};padding:2mm}.partners>b{display:block;font-size:8pt;color:${ink};margin-bottom:1mm}.partners>div{display:grid;grid-template-columns:1fr 1fr;gap:2mm}.partners span{background:white;padding:1.5mm;border-radius:1mm;font-size:8pt;overflow-wrap:anywhere}.notes{padding:1.5mm 2.5mm;background:#fff5d8;font-size:8pt;overflow-wrap:anywhere}.foot{margin-top:auto;padding-top:4mm;display:flex;justify-content:space-between;font-size:8pt;color:#53635b}@media screen{.sheet{padding:7mm;width:204mm;box-shadow:0 2px 10px #0002}}@media(max-width:780px){.sheet{margin:8px 0}.controls{position:static}}@media print{body{background:white}.controls{display:none}.sheet{margin:0;width:190mm;min-height:0;display:block}.foot{margin-top:2mm;padding-top:1mm}.team,.team header,.partners,.slot{-webkit-print-color-adjust:exact;print-color-adjust:exact}}
.teamTitle,.cartHeading{-webkit-print-color-adjust:exact;print-color-adjust:exact}
.cartSheet{display:grid;grid-template-rows:minmax(0,1fr) 6mm minmax(0,1fr);height:275mm}
.cartCutLine{align-self:center;border-top:1px dotted #35495a}
.cartSign{border:2px solid ${ink};border-radius:3mm;overflow:hidden;text-align:center;display:flex;flex-direction:column;break-inside:avoid}
.cartHeading{position:relative;display:grid;align-content:center;gap:1mm;min-height:28mm;padding:4mm 24mm;background:${ink};color:white}
.cartHeadingWide{padding-inline:34mm}
.cartClubLogo{position:absolute;left:4mm;top:3mm;width:26mm;height:15mm;padding:1.5mm;object-fit:contain;background:white;border-radius:1.5mm;-webkit-print-color-adjust:exact;print-color-adjust:exact}
.cartTeamNumber{font-size:12pt;font-weight:700}
.cartHeading h2{margin:0;font-size:23pt;line-height:1.1;overflow-wrap:anywhere}
.cartMascots{position:absolute;right:4mm;top:3mm;display:flex;gap:2mm}
.cartMascot{width:13mm;height:22mm;object-fit:contain}
.cartStart{display:flex;flex-wrap:wrap;justify-content:center;gap:2mm 12mm;padding:4mm;color:${ink};font-size:16pt}
.cartSign ul{flex:1;display:grid;align-content:center;gap:4mm;list-style:none;margin:0;padding:4mm 8mm;font-size:32pt;line-height:1.1;font-weight:700;overflow-wrap:anywhere}
.cartDay{margin:0 0 4mm;font-size:12pt}
@media screen{.cartSheet{height:289mm}}
@media print{.sheet.cartSheet{display:grid}}
</style></head><body><nav class="controls"><button id="drawPrinter">Print to printer</button><button id="drawPdf">Save as PDF</button><button id="drawClose">Close</button><p id="drawPrintHelp">Choose your printer or Save as PDF in the print window. Use A4, portrait, 100% scale and turn browser headers/footers off. ${pageHelp} PDF text stays sharp when enlarged.</p></nav>${cartAllocations
  ? sheets.map(day=>`<section class="sheet cartSheet">${day.carts.map(cart=>cartSign(cart,day)).join('<div class="cartCutLine" aria-hidden="true"></div>')}</section>`).join('')
  : sheets.map((day,i)=>`<section class="sheet">${i===0?`<div class="heading"><img class="drawMascot" src="${esc(mascotUrl)}" alt="Golf mascot"><div class="brand">${esc(model.product)} · THE DRAW</div><h1>${esc(model.eventName)}</h1><p>${esc(day.label)}${day.label?' · ':''}${esc(day.date)} · ${esc(day.courseName)}</p><p>${esc(day.tees)} · ${esc(day.startLabel)}</p><p class="status">${esc(day.status)}</p></div>`:""}<div class="grid">${day.groups.map(card).join('')}</div><footer class="foot"><span>${esc(model.eventName)}${day.label?' · '+esc(day.label):''}</span><span>Page ${i+1} of ${sheets.length}</span></footer></section>`).join('')}</body></html>`;
 }
 function openPreview(html, buttonLabel){
  const win = root.open('', '_blank');
  if (!win) throw Error('Allow pop-ups for this app, then press ' + buttonLabel + ' again.');
  win.document.open();win.document.write(html);win.document.close();win.opener=null;
  const print=pdf=>{const pending=Array.from(win.document.images||[]).filter(img=>!img.complete);if(pending.length){win.document.getElementById('drawPrintHelp').textContent='Loading images for printing…';Promise.all(pending.map(img=>new Promise(resolve=>{img.addEventListener('load',resolve,{once:true});img.addEventListener('error',resolve,{once:true});if(img.complete)resolve();}))).then(()=>print(pdf));return;}win.document.getElementById('drawPrintHelp').textContent=pdf?'In Destination, choose Save as PDF (or Microsoft Print to PDF), then save the file to attach to your email.':'Choose your printer in Destination, then Print.';win.focus();win.print();};
  win.document.getElementById('drawPrinter').onclick=()=>print(false);win.document.getElementById('drawPdf').onclick=()=>print(true);win.document.getElementById('drawClose').onclick=()=>win.close();return win;
 }
 function competitionsHtml(model) {
  const ink = model.product === 'Golf Event Scorer' ? '#164f86' : '#18543a';
  const sections = model.sections.map(section => `<section class="competition-section">
    <h2>${esc(section.title)}</h2>${section.context ? `<p class="context">${esc(section.context)}</p>` : ''}
    ${section.items.length ? `<table><thead><tr><th scope="col">Competition</th><th scope="col">Format</th><th scope="col">Prize</th></tr></thead>
    <tbody>${section.items.map(item => `<tr><th scope="row">${esc(item.name)}</th><td>${esc(item.detail)}</td><td>${esc(item.prize || '—')}</td></tr>`).join('')}</tbody></table>` : ''}
  </section>`).join('');
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
  <title>${esc(model.eventName)} — Competitions</title>
  <style>
  @page{size:A4 portrait;margin:13mm}
  *{box-sizing:border-box}
  body{margin:0;background:#eef1f3;color:#16241e;font:11pt/1.45 Arial,sans-serif}
  main{max-width:200mm;margin:16px auto;padding:10mm;background:white}
  header{border-bottom:2px solid ${ink};padding-bottom:4mm;margin-bottom:5mm;break-after:avoid}
  header p,h1,h2{margin:0}
  header p{color:${ink};font-weight:700}
  h1{font-size:23pt;overflow-wrap:anywhere}
  h2{font-size:13pt;color:${ink};break-after:avoid}
  .context{margin:1mm 0 0;color:#465750;break-after:avoid}
  .prize-note{margin:0 0 5mm;break-after:avoid}
  .competition-section{margin:0 0 6mm}
  table{width:100%;border-collapse:collapse;table-layout:fixed;margin-top:2mm}
  thead{display:table-header-group}
  tr{break-inside:avoid}
  th,td{text-align:left;vertical-align:top;padding:2mm;border-bottom:1px solid #ccd6d1;overflow-wrap:anywhere}
  thead th{background:#eff3f1;color:${ink}}
  thead th:first-child{width:29%}
  thead th:last-child{width:23%}
  .controls{padding:12px 16px;background:white;border-bottom:1px solid #ccd6d1}
  .controls button{font:inherit;margin:4px;padding:7px 12px;border:1px solid ${ink};border-radius:4px;background:white;color:${ink};cursor:pointer}
  .controls p{margin:4px;font-size:10pt}
  @media print{body{background:white}.controls{display:none}main{max-width:none;margin:0;padding:0}}
  </style></head><body>
  <nav class="controls" aria-label="Print options"><button id="drawPrinter">Print to printer</button><button id="drawPdf">Save as PDF</button><button id="drawClose">Close</button><p id="drawPrintHelp">Choose a printer or Save as PDF in the print window.</p></nav>
  <main><header><p>${esc(model.product)} · Competitions</p><h1>${esc(model.eventName)}</h1></header><p class="prize-note">Prizes are quoted per winning player. Nearest the Pin prizes apply to each listed hole.</p>${sections}</main></body></html>`;
 }
 const open = model => openPreview(documentHtml(model), 'Print Copy');
 const openCartAllocations = model => openPreview(documentHtml(model,{cartAllocations:true}), "Player's Cart Allocations");
 const openCompetitions = model => openPreview(competitionsHtml(model), 'Print Competitions');
 const api={pages,cartPages,documentHtml,open,openCartAllocations,competitionsHtml,openCompetitions};if(typeof module!=='undefined'&&module.exports)module.exports=api;root.GolfDrawPrint=api;
})(typeof window!=='undefined'?window:globalThis);
