import {courseNameKey} from './course-approval.mjs';
import {courseIsAvailable} from './course-search.mjs';
// Device drafts are separate from submitted cloud records and scoped to account/group.
export class SetupDraftStore {
 constructor(storage=()=>localStorage){this.storage=storage;this.memory=new Map();}
 key(userId,groupId){if(!userId||!groupId)throw Error('Draft account and customer are required.');return 'gesSetupDraft:'+userId+':'+groupId;}
 load(userId,groupId){const key=this.key(userId,groupId);if(this.memory.has(key))return structuredClone(this.memory.get(key));try{const d=JSON.parse(this.storage().getItem(key)||'null');return d?.version===1&&Array.isArray(d.players)?d:null;}catch{return null;}}
 save(userId,groupId,baseRevision,data){const key=this.key(userId,groupId),previous=this.load(userId,groupId),draft={...structuredClone(data),version:1,baseRevision,savedAt:new Date().toISOString()};this.memory.set(key,draft);try{if(previous&&previous.baseRevision!==baseRevision)this.storage().setItem(key+':previous',JSON.stringify(previous));this.storage().setItem(key,JSON.stringify(draft));return {persisted:true,draft};}catch(error){return {persisted:false,draft,error};}}
 clear(userId,groupId){const key=this.key(userId,groupId);this.memory.delete(key);try{this.storage().removeItem(key);this.storage().removeItem(key+':previous');}catch{/* A retained duplicate is offered for review, never silently resubmitted. */}}
}
const normal=value=>String(value??'').normalize('NFKC').trim().replace(/\s+/g,' ').toLocaleLowerCase();
export function importCourseList(text,courses,existingAdditional=''){
 const lines=String(text).split(/\r?\n/).map(line=>line.split('\t').map(s=>s.trim()).filter(Boolean)).filter(cells=>cells.length);
 if(!lines.length)throw Error('Paste one course per line from your spreadsheet.');
 const matches=new Set(),additional=String(existingAdditional).split(/\r?\n/).map(s=>s.trim()).filter(Boolean),seen=new Set(additional.map(normal));let added=0;
 lines.forEach((cells,index)=>{if(index===0&&/^(course|course name|golf course|golf course name)$/i.test(cells[0]))return;const found=courses.filter(c=>courseIsAvailable(c)&&courseNameKey(c.name)===courseNameKey(cells[0]));if(found.length===1)matches.add(found[0].id);else{const line=cells.join(' · ');if(!seen.has(normal(line))){seen.add(normal(line));additional.push(line);added++;}}});
 const joined=additional.join('\n');if(joined.length>2000)throw Error('The additional course request is longer than 2,000 characters. Shorten the course names or locations. Your pasted list has been kept.');
 return {matchedIds:[...matches],additional:joined,added};
}
