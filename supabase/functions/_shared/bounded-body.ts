// Bound bytes while reading, including chunked requests without Content-Length.
export async function readBoundedText(req:Request,limit:number){
 const declared=Number(req.headers.get('content-length'));
 if(Number.isFinite(declared)&&declared>limit)return {tooLarge:true,text:''};
 const reader=req.body?.getReader();if(!reader)return {tooLarge:false,text:''};
 const decoder=new TextDecoder();let bytes=0,text='';
 while(true){const next=await reader.read();if(next.done)break;bytes+=next.value.byteLength;
  if(bytes>limit){await reader.cancel();return {tooLarge:true,text:''};}
  text+=decoder.decode(next.value,{stream:true});
 }
 return {tooLarge:false,text:text+decoder.decode()};
}
