// Separate protected marker for one read authorization. No actual tag is created by CI.
export const READ_CLAIM_REF="refs/tags/guesty-v2-rate-plan-6b0ecf1f2d8983b0d82521ed-consumed";
export async function claimV2Read({env,head,transport}){
 if(env?.GITHUB_REPOSITORY!=="zyenhomes/zyenhomes-website"||env.GITHUB_SHA!==head||! /^[a-f0-9]{40}$/.test(head)||!env.GITHUB_TOKEN||typeof transport!=="function")throw Error("v2_claim_config_invalid");
 const root="https://api.github.com/repos/zyenhomes/zyenhomes-website";
 const headers={Authorization:"Bearer "+env.GITHUB_TOKEN,Accept:"application/vnd.github+json","Content-Type":"application/json"};
 const r=await transport(root+"/rulesets",{method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),headers});
 if(r.status!==200)throw Error("v2_claim_rules_unverified");
 const rules=await r.json();
 if(!Array.isArray(rules)||rules.length>30)throw Error("v2_claim_rules_unverified");
 let protectedTag=false;
 for(const rule of rules.filter(x=>x.target==="tag"&&x.enforcement==="active")){
  if(!Number.isSafeInteger(rule.id))continue;
  const response=await transport(root+"/rulesets/"+rule.id,{method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),headers});
  if(response.status!==200)throw Error("v2_claim_rules_unverified");
  const d=await response.json();
  if(d.target==="tag"&&d.enforcement==="active"&&d.conditions?.ref_name?.include?.length===1&&d.conditions.ref_name.include[0]===READ_CLAIM_REF&&d.conditions.ref_name.exclude?.length===0&&d.bypass_actors?.length===0&&d.rules?.length===2&&["deletion","update"].every(k=>d.rules.some(x=>x.type===k)))protectedTag=true;
 }
 if(!protectedTag)throw Error("v2_claim_tag_unprotected");
 let response;
 try{response=await transport(root+"/git/refs",{method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),headers,body:JSON.stringify({ref:READ_CLAIM_REF,sha:head})});}catch{throw Error("v2_claim_uncertain_do_not_retry")}
 if(response.status!==201)throw Error("v2_claim_denied_do_not_retry");
 const body=await response.json();
 if(body.ref!==READ_CLAIM_REF||body.object?.sha!==head||body.object?.type!=="commit")throw Error("v2_claim_uncertain_do_not_retry");
 return true;
}
