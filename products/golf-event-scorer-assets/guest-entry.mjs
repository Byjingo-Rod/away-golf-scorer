import {startUpdateCheck} from './app-update.mjs';
startUpdateCheck();
// Separate guest sign-in and local workspace; never replaces a player or group session.
const session=await AwayCloud.guestSession();
if(session){await import('./player-entry.mjs');}
else {
 document.body.classList.add('gesGuestRoute','guestSignIn');
 const main=document.getElementById('app');if(main)main.hidden=true;
 const panel=document.createElement('section');panel.className='panel guest-sign-in-panel';
 panel.innerHTML='<h1>Guest Organiser <small>(available in Stroke Play events only)</small></h1><p>Sign in with your email, then enter the two invitation codes. This gives access to the invited event only. No group approval is needed.</p><form><label>Email address<input type="email" name="email" autocomplete="email" required></label><button type="submit" class="primary">Send sign-in link</button></form><p role="status"></p><p><a href="groups.html">Back to Golf Event Scorer</a></p>';
 document.body.prepend(panel);const form=panel.querySelector('form'),status=panel.querySelector('[role=status]');
 form.onsubmit=async event=>{event.preventDefault();const button=form.querySelector('button');button.disabled=true;try{await AwayCloud.sendGuestSignInLink(form.elements.email.value.trim());status.textContent='Check your email, including spam, and open the sign-in link on this device. Then enter both invitation codes.';}catch(error){status.textContent=error.message||'The sign-in email could not be sent.';}finally{button.disabled=false;}};
}
