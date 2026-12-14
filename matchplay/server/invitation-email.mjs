import {invitationHtml,invitationText} from '../invitation-template.mjs';

export function createInvitationSender({key,from,entryUrl,fetcher=fetch}){
  return async job=>{
    const messages=job.messages.map(recipient=>{
      const invitation={...job.envelope,...recipient,format:job.format,entryUrl,title:job.title};
      return {
        from:job.envelope?.from||from,...(job.envelope?.replyTo?{reply_to:job.envelope.replyTo}:{}),to:[recipient.to],
        subject:'Match Play qualification – '+job.title,
        text:invitationText(invitation),
        html:invitationHtml(invitation)
      };
    });
    const submit=body=>fetcher('https://api.resend.com/emails/batch',{
      method:'POST',
      headers:{Authorization:'Bearer '+key,'Content-Type':'application/json','Idempotency-Key':'ges-matchplay/'+job.batch,
        'x-batch-validation':'strict'},
      body:JSON.stringify(body),
      signal:AbortSignal.timeout(12000)
    });
    let response=await submit(messages);
    if(response.status===409){
      const conflict=await response.json().catch(()=>null);
      // A batch already accepted before HTML invitations used the same key and text-only payload.
      if(conflict?.name==='invalid_idempotent_request'){
        response=await submit(messages.map(({html,...plain})=>plain));
      }
    }
    if(!response.ok)throw Object.assign(Error('Invitation email submission failed.'),{
      rejected:[400,401,403,422].includes(response.status)
    });
    const result=await response.json();
    return result.data?.map(row=>row.id);
  };
}
