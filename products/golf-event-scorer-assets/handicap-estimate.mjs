// Invert the app's own handicap calculation, then confirm rounding reproduces
// the organiser's requested daily handicap. This is an event estimate, not GA registration.
export function estimateEventGa(handicap, rating, category, calculate) {
 if(!rating?.valid)throw new Error('Enter Slope, Scratch Rating and Par for the selected tee first.');
 if(!Number.isInteger(handicap)||handicap < -10||handicap > 54)throw new Error('Enter a whole-number proposed handicap from −10 to 54. Use a negative number for a plus handicap.');
 const factor=.93*(category==='women'?1.0483:.9986);
 const raw=(handicap/factor-(rating.scratch-rating.par))*113/rating.slope;
 const candidates=Array.from({length:21},(_,i)=>Math.round((raw+(i-10)/10)*10)/10).filter(v=>v>=-10&&v<=54&&calculate(v,rating,category)===handicap);
 candidates.sort((a,b)=>Math.abs(a-raw)-Math.abs(b-raw));
 if(!candidates.length)throw new Error('This proposed handicap cannot be represented by a GA estimate from −10 to 54 for this tee. Check the proposed handicap and tee ratings.');
 return Object.is(candidates[0],-0)?0:candidates[0];
}
