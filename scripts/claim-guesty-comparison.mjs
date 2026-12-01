// Durable create-only reference. Never update, delete, or retry it.
export const CLAIM_REF="refs/tags/guesty-quote-comparison-149-20270118-20270120-6-v2-consumed";
export async function claimComparison({env,head,transport}){
 if(env.GITHUB_REPOSITORY!=="zyenhomes/zyenhomes-website"||env.GITHUB_SHA!==head||! /^[a-f0-9]{40}$/.test(head)||!env.COMPARISON_GITHUB_TOKEN||typeof transport!=="function")throw Error("comparison_claim_configuration_invalid");
 let response;
 try{response=await transport("https://api.github.com/repos/zyenhomes/zyenhomes-website/git/refs",{method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),headers:{Authorization:"Bearer "+env.COMPARISON_GITHUB_TOKEN,Accept:"application/vnd.github+json","Content-Type":"application/json","X-GitHub-Api-Version":"2022-11-28"},body:JSON.stringify({ref:CLAIM_REF,sha:head})});}catch{throw Error("comparison_claim_uncertain_do_not_retry");}
 if(response?.status!==201)throw Error("comparison_claim_denied_do_not_retry");
 let body;try{body=await response.json();}catch{throw Error("comparison_claim_uncertain_do_not_retry");}
 if(body?.ref!==CLAIM_REF||body.object?.sha!==head||body.object?.type!=="commit")throw Error("comparison_claim_uncertain_do_not_retry");
 return true;
}
