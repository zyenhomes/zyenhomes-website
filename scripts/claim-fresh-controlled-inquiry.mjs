// One quote-scoped claim. The tag points to the gate-closure commit whose parent is the exact run commit.
const git="https://api.github.com/repos/zyenhomes/zyenhomes-website/git";
const branch="refs/heads/fast-track/nonblocking-inquiry";
const sha=value=>/^[a-f0-9]{40}$/.test(value??"");

export async function claimFreshInquiry({request,head,quoteId}={}){
 if(typeof request!=="function"||!sha(head)||!/^[a-f0-9]{24}$/.test(quoteId??""))
  throw Error("fresh_inquiry_claim_identity_invalid");
 const options={method:"GET",redirect:"error",signal:AbortSignal.timeout(15000)};
 async function read(path){
  const response=await request(git+path,options);
  if(response?.status!==200)throw Error("fresh_inquiry_claim_anchor_read_failed");
  return response.json();
 }
 const ref=await read("/ref/heads/fast-track/nonblocking-inquiry");
 const anchor=ref.object?.sha;
 if(ref.ref!==branch||ref.object?.type!=="commit"||!sha(anchor)||anchor===head)
  throw Error("fresh_inquiry_claim_anchor_invalid");
 const tip=await read("/commits/"+anchor);
 const running=await read("/commits/"+head);
 const stagedSha=running.parents?.[0]?.sha;
 if(tip.sha!==anchor||tip.parents?.length!==1||tip.parents[0].sha!==head||
    running.sha!==head||running.parents?.length!==1||!sha(stagedSha))
  throw Error("fresh_inquiry_claim_anchor_invalid");
 const staged=await read("/commits/"+stagedSha);
 if(staged.sha!==stagedSha||!sha(staged.tree?.sha)||tip.tree?.sha!==staged.tree.sha)
  throw Error("fresh_inquiry_claim_anchor_invalid");
 const tag="refs/tags/isolated-fresh-inquiry-"+quoteId;
 let response;
 try{
  response=await request(git+"/refs",{
   ...options,method:"POST",headers:{"Content-Type":"application/json"},
   body:JSON.stringify({ref:tag,sha:anchor})
  });
 }catch{
  throw Error("fresh_inquiry_claim_response_lost_do_not_retry");
 }
 if(response?.status!==201){
  const status=response?.status;
  const code=Number.isInteger(status)&&status>=100&&status<=599?status:"unknown";
  throw Error("fresh_inquiry_claim_http_"+code+"_do_not_retry");
 }
 let created;
 try{created=await response.json();}catch{throw Error("fresh_inquiry_claim_receipt_invalid_do_not_retry");}
 if(created.ref!==tag||created.object?.type!=="commit"||created.object?.sha!==anchor)
  throw Error("fresh_inquiry_claim_receipt_invalid_do_not_retry");
 return Object.freeze({tag,anchor,executionCommit:head});
}
