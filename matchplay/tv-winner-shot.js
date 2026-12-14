/* The same scene runs on Away's TV board and its no-data design preview. */
(function(root){
'use strict';
const flightStart=950,hold=5000,drop=880,roll=1150,sink=260,gap=420;
const centre=flightStart+3100,landed=centre+hold+drop,finished=landed+roll+sink;
const clamp=n=>Math.max(0,Math.min(1,n));
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=t=>t*t*(3-2*t);
const drawAxis=(start,loft,turn,finish,t)=>{
 const remaining=1-t;
 return remaining**3*start+3*remaining**2*t*loft+3*remaining*t**2*turn+t**3*finish;
};
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ordered=winners=>[...winners].sort((a,b)=>(a.category==='women')-(b.category==='women'));

function shotAt(time){
 if(time<0)return {phase:'waiting'};
 if(time<flightStart)return {phase:'swing',progress:time/flightStart};
 if(time<centre)return {phase:'flight',progress:(time-flightStart)/(centre-flightStart)};
 if(time<centre+hold)return {phase:'centre'};
 if(time<landed)return {phase:'drop',progress:(time-centre-hold)/drop};
 if(time<landed+roll)return {phase:'roll',progress:(time-landed)/roll};
 if(time<finished)return {phase:'sink',progress:(time-landed-roll)/sink};
 return {phase:'landed'};
}
function markup(winners,title,showOatlandsLogo=false){
 const entries=ordered(winners);
 const logo=showOatlandsLogo?'<img class="mpWinnerShotLogo" src="/assets/tv-oatlands-logo.webp" alt="Oatlands Golf Club">':'';

 return `<section class="mpWinnerShot" aria-label="Championship winners">
  ${entries.map(({category})=>`<img class="mpWinnerShotHillGolfer" src="/assets/${category==='women'?'tv-hill-woman':'tv-hill-golfer'}.webp" alt="" hidden>`).join('')}
  <div class="mpWinnerShotBalls">
   ${entries.map(({winner,finalName})=>`<div class="mpWinnerShotBall" hidden>
    <div class="mpWinnerShotCaption">${logo}<span>Congratulations</span><strong>${esc(winner)}</strong>
      <span>on winning the ${esc(finalName)} of</span><b>${esc(title)}</b></div>
   </div>`).join('')}
  </div>
  <div class="mpWinnerShotNames" role="status">
   ${entries.map(({winner,finalName,score})=>`<div class="mpWinnerShotName" hidden>
    <span>${esc(finalName)}</span><strong>${esc(winner)}${score?` <span class="mpWinnerShotScore">${esc(score)}</span>` : ""}</strong></div>`).join('')}
  </div>
 </section>`;
}
function run(scene,winners,elapsed=0){
 const entries=ordered(winners);
 if(!scene||!entries.length)return;
 const interval=finished+gap;
 const balls=[...scene.querySelectorAll('.mpWinnerShotBall')],names=[...scene.querySelectorAll('.mpWinnerShotName')];
 const golfers=[...scene.querySelectorAll('.mpWinnerShotHillGolfer')];
 const reduced=root.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
 const started=performance.now()-elapsed;
 const size=()=>{
  const w=scene.clientWidth,h=scene.clientHeight;
  const scale=Math.max(w/1881,h/836);
  const point=(x,y)=>[(w-1881*scale)/2+x*1881*scale,(h-836*scale)/2+y*836*scale];
  const [landingX,landingY]=point(.369,.797);
  const [pinX,pinY]=point(.327,.735);
  const diameter=Math.min(w*.37,h*.49,500,Math.max(w*.30,(landingX-12)*2));
  return {
   point,w,h,
   landingX:Math.max(landingX,diameter/2+12),landingY,pinX,pinY,
   hoverY:Math.max(point(.346,.345)[1],diameter/2+12),
   diameter, hillGolferHeight:Math.min(57,h*.063)
  };
 };
 let geometry=size();
 const resize=new ResizeObserver(()=>{geometry=size();if(reduced||completed)frame(performance.now());});
 resize.observe(scene);
 let completed=false;
 scene.stopWinnerShot=()=>{resize.disconnect();scene.winnerShotStopped=true;};
 function place(el,x,y,scale){
  el.style.transform=`translate3d(${x}px,${y}px,0) scale(${scale}) translate(-50%,-50%)`;
 }
 function frame(now){
  if(!scene.isConnected||scene.winnerShotStopped){resize.disconnect();return;}
  const t=reduced?Infinity:now-started;
  const {point,w,h,landingX,landingY,pinX,pinY,hoverY,diameter,hillGolferHeight}=geometry;
  entries.forEach(({category},index)=>{
   const {phase,progress}=shotAt(t-index*interval);
   const woman=category==='women';
   const [teeX,hillY]=point(woman?.851:.825,.642);
   const hillX=Math.min(teeX,w-Math.min(h*.035,30));
   const ball=balls[index],label=names[index],golfer=golfers[index];
   const settled=phase==='landed';
   const rolling=phase==='roll';
   const sinking=phase==='sink';
   const showingMessage=phase==='centre'||phase==='drop'&&progress<.35;
   ball.hidden=phase==='waiting'||phase==='swing'||settled;
   label.hidden=!settled;
   ball.classList.toggle('mpWinnerShotBallReading',showingMessage);
   ball.classList.toggle('mpWinnerShotBallLanded',rolling||sinking);
   ball.style.width=`${diameter}px`;
   golfer.hidden=phase!=='swing'&&phase!=='flight';
   if(!golfer.hidden){
    golfer.style.height=`${hillGolferHeight}px`;
    golfer.style.transform=`translate3d(${hillX}px,${hillY}px,0) translate(-68%,-100%)`;
    golfer.style.opacity=String(phase==='swing'?clamp(progress*5):1-smooth(clamp((progress-.32)/.55)));
   }
   if(phase==='flight'){
    const [loftX,loftY]=point(.66,-.04);
    const [turnX,turnY]=point(.025,.14);
    const x=drawAxis(hillX,loftX,Math.max(0,turnX),landingX,progress);
    const y=Math.max(8,drawAxis(hillY,loftY,turnY,hoverY,progress));
    place(ball,x,y,mix(.024,1,smooth(clamp((progress-.52)/.48))));
   }else if(phase==='centre'){place(ball,landingX,hoverY,1);}
   else if(phase==='drop'){
    const p=progress**1.4;
    place(ball,landingX,mix(hoverY,landingY,p),mix(1,.055,p));
   }else if(rolling||sinking){
    const p=sinking?1:1-(1-progress)**2.4;
    const radius=diameter*.0275;
    const cupLipY=pinY-radius;
    const distance=Math.hypot(pinX-landingX,cupLipY-landingY);
    ball.style.setProperty('--mp-ball-rotation',`${-p*distance/radius}rad`);
    const fall=sinking?smooth(progress):0;
    ball.style.opacity=String(1-fall);
    place(ball,mix(landingX,pinX,p),mix(landingY,cupLipY,p)+radius*fall,.055*(1-.9*fall));
   }
  });
  completed=t>=finished+(entries.length-1)*interval;
  if(!completed)requestAnimationFrame(frame);
 }
 frame(performance.now());
}
const api={ordered,shotAt,markup,run};
if(typeof module==='object'&&module.exports)module.exports=api;
else root.AwayWinnerShot=api;
}(globalThis));
