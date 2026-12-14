export const courseIsAvailable=course=>course?.details?.available!==false&&course?.details?.available!=='false';
const clean=value=>String(value??'').trim().replace(/\s+/g,' ');
const key=value=>clean(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
export function courseSearchValue(course,mode){
 if(mode==='alphabetical'){const first=key(course.name).charAt(0).toUpperCase();return /^[A-Z]$/.test(first)?first:'#';}
 const value=clean(course.details?.[mode]);return mode==='country'?(value||'Australia'):(mode==='region'?value.replace(/\s*[-–—]\s*/g,' – '):value);
}
export function courseSearchChoices(courses,mode){const values=new Map();for(const c of courses){const v=courseSearchValue(c,mode);values.set(key(v),v);}return [...values.values()].sort((a,b)=>a.localeCompare(b));}
export function courseSearchMatches(course,mode,value){return value==='__all__'||key(courseSearchValue(course,mode))===key(value);}
export function alphabeticalCourses(courses){return [...courses].sort((a,b)=>String(a.name).localeCompare(String(b.name),undefined,{sensitivity:'base'}));}
