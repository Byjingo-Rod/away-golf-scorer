/* Owner setup notifications: navigation is restricted to this app's owner page. */
self.addEventListener('push',event=>{
 let payload={};try{payload=event.data?.json()||{};}catch{}
 const id=/^[a-f0-9-]{36}$/i.test(payload.groupId||'')?payload.groupId:null;
 const url=new URL('groups.html',self.registration.scope);if(id)url.searchParams.set('reviewGroup',id);url.hash='review';
 event.waitUntil(self.registration.showNotification(String(payload.title||'Golf Event Scorer'),{body:String(payload.body||'Open the app to check customer setup requests.'),tag:String(payload.tag||'owner-setup'),icon:new URL('icons/icon-192.png',self.registration.scope).href,badge:new URL('icons/icon-192.png',self.registration.scope).href,data:{url:url.href}}));
});
self.addEventListener('notificationclick',event=>{
 event.notification.close();const target=new URL(event.notification.data?.url||'groups.html',self.registration.scope);if(target.origin!==self.location.origin)return;
 event.waitUntil((async()=>{const windows=await self.clients.matchAll({type:'window',includeUncontrolled:true});const existing=windows.find(c=>new URL(c.url).pathname===target.pathname);if(existing){await existing.navigate(target.href);await existing.focus();}else await self.clients.openWindow(target.href);})());
});
