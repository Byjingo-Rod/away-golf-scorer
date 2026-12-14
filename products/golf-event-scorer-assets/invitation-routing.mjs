// An invitation's explicit customer always wins over remembered account state.
export function chooseSetupGroup(groups,href,preferred='',remembered=''){
 const target=setupGroupTarget(href);
 if(target)return groups.some(g=>g.id===target)?target:'';
 return [preferred,remembered,groups[0]?.id].find(id=>groups.some(g=>g.id===id))||'';
}
export function setupGroupTarget(href){
 const params=new URL(href).searchParams;
 return params.get('group')||params.get('reviewGroup');
}
export function signInReturnMessage(href){
 const url=new URL(href),fragment=new URLSearchParams(url.hash.slice(1));
 const error=url.searchParams.get('error_code')||fragment.get('error_code');
 if(error==='otp_expired')return 'This sign-in link has expired or already been used. Request a fresh one below.';
 if(error||url.searchParams.has('error')||fragment.has('error'))return 'The sign-in link did not sign you in. Request a fresh one below.';
 return '';
}
export function setupSignInUrl(href){
 const source=new URL(href),target=new URL('groups.html',source);
 const group=setupGroupTarget(href);
 if(group)target.searchParams.set('group',group);
 return target.href;
}
