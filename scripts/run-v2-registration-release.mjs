// Registration and recovery orchestration. No default network or enabled live entry.
import {RATE_PLAN_EVIDENCE as e,assertRatePlanEvidence} from "./v2-rate-plan-evidence.mjs";
import {COMPARISON_EVIDENCE as c,V2_REQUEST} from "./prepare-v2-quote-registration.mjs";
import {runV2Sequence} from "./wire-v2-inquiry.mjs";
export const REGISTRATION_RUNNER_ENABLED=false;
export function makeRegistrationInvocation({token,guest,transport,clock=Date.now}){
 let used=false;
 return async()=>{
 assertRatePlanEvidence(e,clock());if(used||! /^[A-Za-z0-9_-]{48,256}$/.test(token??"")||typeof transport!=="function")throw Error("v2_registration_invocation_denied");
 used=true;
 const body={quoteId:e.quoteId,ratePlanId:e.ratePlanId,sourceRun:c.sourceRun,sourceCommit:c.sourceCommit,tag:{ref:c.tag,object:{sha:c.sourceCommit,type:"commit"}},evidence:e,guest};
 const response=await transport("https://zyenhomes-guesty-auth-test-isolated2.brendan-nguyen-90f.workers.dev/internal/v2-register",{method:"POST",redirect:"error",signal:AbortSignal.timeout(90000),headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(body)});
 const r=await response.json();if(response.status!==200||r.requestId!==V2_REQUEST||r.quoteId!==e.quoteId||r.ratePlanId!==e.ratePlanId||r.readbackVerified!==true||r.inquiryAuthorized!==false)throw Error("v2_registration_uncertain_do_not_retry");
 return r;
 };
}
export async function runRegistrationRelease({operations,invoke,readback}){
 if(!REGISTRATION_RUNNER_ENABLED)throw Error("v2_registration_runner_disabled");
 return runV2Sequence({...operations,invoke:async()=>{await invoke();return readback();}});
}
