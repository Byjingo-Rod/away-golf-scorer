import * as teamImport from './prearranged-teams.mjs';
window.GES_TEAM_IMPORT=teamImport;
import {startUpdateCheck} from './app-update.mjs';
import * as tabletStorage from './storage-maintenance.mjs';
window.GES_STORAGE=tabletStorage;
import {maintainStorage} from './storage-maintenance.mjs';
maintainStorage();
if(window.GES_GUEST_ROUTE)document.body.classList.add('gesGuestRoute');
await import('./app.js');
if(window.GES_GUEST_ROUTE&&!document.body.classList.contains('guestOrganiserDevice'))document.getElementById('guestOrganiserAccess')?.click();
const code=new URLSearchParams(location.search).get('join');
const updating=await startUpdateCheck({beforeJoin:!!code});
if(code&&!updating){const input=document.getElementById('quickJoinCode');if(input)input.value=code.toUpperCase();setTimeout(()=>document.getElementById('quickJoinEvent')?.click(),300);}
