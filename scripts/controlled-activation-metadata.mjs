// Metadata GET only. Never retry a mutation or log response bodies/credentials.
export async function readMetadata({url,label,token,transport,report=console.log,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}){
 for(let attempt=1;attempt<=3;attempt++){
  let response;
  try{response=await transport(url,{method:"GET",redirect:"error",signal:AbortSignal.timeout(10000),headers:{Authorization:"Bearer "+token,Accept:"application/json"}});}
  catch{if(attempt===3)throw Error("metadata_transport_failed:"+label);report("Metadata GET "+label+": transport failure; retry "+attempt+"/2");await sleep(attempt*1000);continue;}
  if(!response.ok){
   const status=response.status;
   if(![429,500,502,503,504].includes(status)||attempt===3)throw Error("metadata_read_http_"+status+":"+label);
   report("Metadata GET "+label+": HTTP "+status+"; retry "+attempt+"/2");await sleep(attempt*1000);continue;
  }
  const j=await response.json();if(j.success!==true||!j.result)throw Error("metadata_read_failed:"+label);return j.result;
 }
 throw Error("metadata_read_exhausted:"+label);
}
