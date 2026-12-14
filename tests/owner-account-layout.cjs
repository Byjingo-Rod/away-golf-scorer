const fs=require('node:fs'),assert=require('node:assert/strict');
for(const dir of ['products/golf-event-scorer-assets','dist/golf-event-scorer']){
 const html=fs.readFileSync(dir+'/groups.html','utf8'),js=fs.readFileSync(dir+'/groups.mjs','utf8');
 const nav=html.slice(html.indexOf('<nav'),html.indexOf('</nav>'));for(const id of ['account','signedInAs','refresh','signOut'])assert(nav.includes('id="'+id+'"'));assert.equal((html.match(/id="account"/g)||[]).length,1);
 assert(html.includes('Organisers for this customer'));assert(!js.includes('message(`${g.name} · ${status(g)}`)'));assert(js.includes("$('groupStatus').textContent=status(g)"));assert(html.includes('<summary>Organiser Account details</summary>'));assert(js.includes("show('organiserAccountDetails',!owner&&nextGroups.length>0)"));
 assert(js.includes("if(owner)$('owner').after($('groups'))"));
 assert(html.indexOf('id="message"')<html.indexOf('id="customerEngagement"'));assert(js.includes("show('message',!!text)"));
}
console.log('Owner account toolbar, one selected-customer status, shared organiser section and retained error notices passed.');
