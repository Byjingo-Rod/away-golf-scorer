export function eventManagementTarget(groupId,eventId){
 const params=new URLSearchParams({group:String(groupId),manageEvent:String(eventId)});
 return 'groups.html?'+params+'#event-record-'+encodeURIComponent(eventId);
}
// Account sections arrive asynchronously after sign-in; scroll only after the
// selected group's authenticated event rows have actually been rendered.
export function revealEventManagement(document,href,groupId){
 const url=new URL(href),target=url.searchParams.get('manageEvent');
 if(url.searchParams.get('group')!==String(groupId))return {opened:false};
 const section=document.getElementById('events');
 if(!section||section.hidden)return {opened:false};
 if(!target){if(url.hash==='#events'){section.scrollIntoView({block:'start'});return {opened:true};}return {opened:false};}
 const row=document.getElementById('event-record-'+target);
 if(!row){section.scrollIntoView({block:'start'});return {opened:false,missing:true};}
 document.querySelectorAll('.managed-event-target').forEach(el=>el.classList.remove('managed-event-target'));
 row.classList.add('managed-event-target');row.tabIndex=-1;row.focus({preventScroll:true});row.scrollIntoView({block:'center'});
 return {opened:true,eventId:target};
}
// Older app releases could save several online rows for one device workspace.
// Retiring one such row must not remove the device plan used by another row.
export function eventRetirementTarget(event,events){
 const workspaceId=event.planning_data?.event?.workspaceId;
 const shared=workspaceId&&events.some(other=>other.id!==event.id&&String(other.planning_data?.event?.workspaceId)===String(workspaceId));
 return {draftId:event.id,workspaceId:shared?undefined:workspaceId};
}
