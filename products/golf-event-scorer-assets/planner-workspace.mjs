import {eventManagementTarget} from './event-navigation.mjs';
export {eventManagementTarget};
function savedTime(event){return String(event?.updated_at||event?.created_at||'');}
export function newestDrafts(events){
 const sorted=[...events].sort((a,b)=>Number(a.status==='archived')-Number(b.status==='archived')||savedTime(b).localeCompare(savedTime(a))||String(b.id).localeCompare(String(a.id)));
 const latest=new Map();
 for(const draft of sorted){const identity=draft.planning_data?.event?.workspaceId;if(identity&&!latest.has(String(identity)))latest.set(String(identity),draft);}
 return latest;
}
// Event identity comes from saved IDs, never a course, name, or list position.
export function linkedDraft(record, events) {
 if (!record?.event) return null;
 if (record.draftId) return events.find(e => String(e.id) === String(record.draftId)) || null;
 return newestDrafts(events).get(String(record.id)) || null;
}
export function workspaceRows(records, events) {
 const latest=newestDrafts(events);
 const rows = records.filter(r => r?.event).map(record => ({record, draft: linkedDraft(record, events)}));
 const represented = new Set(rows.flatMap(row => row.draft ? [String(row.draft.id)] : []));
 for (const draft of events) if (!represented.has(String(draft.id))) rows.push({record:null,draft});
 for(const row of rows){const identity=row.draft?.planning_data?.event?.workspaceId;const older=(!row.draft?.status||['draft','archived'].includes(row.draft.status))&&!!identity&&latest.has(String(identity))&&latest.get(String(identity)).id!==row.draft.id;row.earlier=older&&!row.record;row.olderOnline=older&&!!row.record;}
 return rows;
}
export function workspaceTarget(group, record, draft) {
 const params = new URLSearchParams({group:String(group)});
 if (record) params.set('workspace', String(record.id));
 else if (draft) params.set('event', String(draft.id));
 else params.set('new','1');
 return 'planner.html?' + params;
}
export function assertPlanIdentity(plan, expected) {
 if (!plan?.workspaceId || String(plan.workspaceId) !== String(expected || ''))
   throw Error('This save belongs to a different event. Reopen the selected event from My Events before saving.');
}
