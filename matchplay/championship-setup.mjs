export const playerCodeLength = 12;
export const divisionSize = category => category === 'men' ? 16 : 8;
export const categoryName = category => category === 'men' ? 'Men’s' : 'Women’s';
export const mensChampionshipDivisions = ['The Championship','The Plate','Middle Markers','Long Markers'];
export const roundNames = ['Round of 16','Quarterfinals','Semifinals','Final'];
export const emailLooksValid = address => typeof address === 'string' &&
  address.length <= 254 && /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/.test(address);

export function scoringOpeningNotice(scope){
  const group=scope==='event'?'the play-offs':scope==='division'?'your division':'this round';
  return 'Scoring opens 15 minutes before the scheduled first tee time for '+group+'.';
}

// Division IDs follow category and grade, independently of the order they tee off.
export function championshipDivisionIds(divisions){
  const counts={men:0,women:0};
  return divisions.map(division=>{
    const category=division?.category;
    return category+'-'+(++counts[category]);
  });
}
export function championshipTeeOrder(ids){
  return [...ids].sort((a,b)=>Number(a.split('-')[1])-Number(b.split('-')[1])||a.localeCompare(b));
}

export const handicapPlayoffSizes = [16, 8];

export function parseQualifyingPlayingHandicap(value){
  const text=String(value??'').trim().replace(/^−/,'-');
  const handicap=text.startsWith('+')?-Number(text.slice(1)):Number(text);
  if(!/^[+-]?\d+(?:\.0+)?$/.test(text)||!Number.isSafeInteger(handicap))
    throw Error('Enter the whole-number playing handicap used in qualifying, such as 8, 0 or +2.');
  return handicap===0?0:handicap;
}

export function formatOrganiserPhone(value){
  const phone=value.trim();
  if(!/^\+?[\d ().-]+$/.test(phone))return phone;
  const digits=phone.replace(/\D/g,'');
  const international=phone.startsWith('+');
  if(international&&/^614\d{8}$/.test(digits))return '+61 '+digits.slice(2,5)+' '+digits.slice(5,8)+' '+digits.slice(8);
  if(international&&/^61[2378]\d{8}$/.test(digits))return '+61 '+digits[2]+' '+digits.slice(3,7)+' '+digits.slice(7);
  if(international)return phone;
  if(/^04\d{8}$/.test(digits))return digits.replace(/^(\d{4})(\d{3})(\d{3})$/,'$1 $2 $3');
  if(/^0[2378]\d{8}$/.test(digits))return digits.replace(/^(\d{2})(\d{4})(\d{4})$/,'$1 $2 $3');
  if(/^(1300|1800)\d{6}$/.test(digits))return digits.replace(/^(\d{4})(\d{3})(\d{3})$/,'$1 $2 $3');
  return phone;
}
