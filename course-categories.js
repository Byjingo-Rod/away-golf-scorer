/* Separate rating and scorecard sets; legacy course fields remain the men's set. */
(function(root){
 const keys=['teeDetails','teeScorecards','activeScorecardTee','needsReview','teePositionCount'];
 const positionKeys=['back','middle','front','tee4','tee5'];
 const labels={back:'Back',middle:'Middle',front:'Front',tee4:'Tee 4',tee5:'Tee 5'};
 function positionCount(categoryData){const n=Number(categoryData?.teePositionCount);return Number.isInteger(n)&&n>=1&&n<=5?n:Math.max(3,...positionKeys.map((tee,i)=>categoryData?.teeScorecards?.[tee]?i+1:0));}
 function cardHasValues(card){return card&&['par','index','metres'].some(key=>Array.isArray(card[key])&&card[key].some(value=>String(value??'').trim()));}
 function positions(categoryData){
  const count=positionCount(categoryData);
  if(count===1){
   const stored=positionKeys.filter(tee=>cardHasValues(categoryData?.teeScorecards?.[tee])||Object.values(categoryData?.teeDetails?.[tee]||{}).some(value=>String(value??'').trim()));
   const active=categoryData?.activeScorecardTee;
   if(stored.includes(active))return [active];
   if(stored.length===1)return stored;
  }
  return positionKeys.slice(0,count);
 }
 function positionLabel(categoryData,tee){
  const count=positionCount(categoryData),ordered=positions(categoryData),index=ordered.indexOf(tee);
  if(index<0)return labels[tee]||tee;
  if(count===1)return labels[tee]||tee;
  if(index===0)return 'Back';
  if(index===count-1)return 'Front';
  if(count===3)return 'Middle';
  return `Middle ${index}`;
 }
 function storedCount(course,category){const d=data(course,category);return positions(d).filter(tee=>d.teeScorecards?.[tee]?.par?.some(v=>String(v??'').trim())).length;}
 const blank=()=>({teeDetails:Object.fromEntries(['back','middle','front'].map(tee=>[tee,{name:tee[0].toUpperCase()+tee.slice(1),colour:'',slope:'',scratch:'',par:'',length:''}])),teeScorecards:{}});
 function data(course,category='men',create=false){if(!course)return blank();if(category!=='women')return course;if(!course.womenTeeData&&create)course.womenTeeData=blank();return course.womenTeeData||blank();}
 function copyMen(course){const result=structuredClone(course);const target=blank();for(const key of keys)if(course[key]!==undefined)target[key]=structuredClone(course[key]);target.needsReview=true;result.womenTeeData=target;return result;}
 function copyMenTee(course,sourceTee,destinationTee){
  const tees=positionKeys;if(!tees.includes(sourceTee)||!tees.includes(destinationTee))throw Error('Choose a Men’s source tee and a Women’s destination tee.');
  const card=course?.teeScorecards?.[sourceTee];if(!card||!['par','index','metres'].every(key=>Array.isArray(card[key])&&card[key].length===18)||!card.par.some(value=>String(value??'').trim()))throw Error('The selected Men’s tee has no saved scorecard to copy.');
  const result=structuredClone(course),target=data(result,'women',true),name=positionLabel(target,destinationTee);
  target.teeDetails||={};target.teeScorecards||={};target.teeDetails[destinationTee]={...structuredClone(course.teeDetails?.[sourceTee]||{}),name};target.teeScorecards[destinationTee]={...structuredClone(card),tee:destinationTee};
  target.activeScorecardTee=destinationTee;target.needsReview=true;return result;
 }
 function category(event,id,day,profile=()=>null){const registered=event?.starterRegistration?.['day'+day]?.[String(id)]?.category;if(registered==='men'||registered==='women')return registered;if(!event?.courseCategoryVersion)return 'men';const actual=root.GolfSharedPositions?.actual(event,id,day)||id;return (event.gaCategories?.[String(actual)]||profile(actual,day)?.gaCategory||'men')==='women'?'women':'men';}
 const api={data,copyMen,copyMenTee,category,keys,positionKeys,labels,positionLabel,positionCount,positions,storedCount};if(typeof module!=='undefined')module.exports=api;root.GolfCourseCategories=api;
})(typeof window!=='undefined'?window:globalThis);
