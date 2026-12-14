const fs=require('node:fs'),assert=require('node:assert/strict');
for(const dir of ['products/golf-event-scorer-assets','dist/golf-event-scorer']){
 const html=fs.readFileSync(dir+'/groups.html','utf8'),js=fs.readFileSync(dir+'/groups.mjs','utf8'),css=fs.readFileSync(dir+'/groups.css','utf8');
 const section=html.slice(html.indexOf('<section id="customerEngagement"'),html.indexOf('</section>',html.indexOf('<section id="customerEngagement"')));
 assert(section.includes('General App Address for access to a Published Event'));
 assert(section.includes('To invite a new customer, prepare a personal invitation below.'));
 assert(section.includes('Prepare a personal invitation'));assert(section.includes('id="helpInbox"'));assert(section.includes('To assist an existing customer:'));assert(section.includes('Open help requests'));assert.equal((html.match(/id="helpInbox"/g)||[]).length,1);
 assert(section.includes('Copy formatted invitation'));assert(section.includes('Open invitation email'));assert(section.includes('Download formatted email draft'));assert(!section.includes('Outlook'));
 assert.match(js,/emailDraft\(result\.email,invitationSubject\(result\),''\)/);
 assert(css.includes('.invitation-actions{display:grid;justify-items:start;gap:16px}'));
 assert(js.includes("owner?'#customerEngagement .engagement-columns':'#organiserHelpHost'"));assert(css.includes('grid-template-columns:1fr;gap:24px'));
}
console.log('Customer engagement: invitation/help columns, unique help inbox, responsive layout and retained organiser access passed.');
