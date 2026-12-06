// Disabled orchestration wiring, injected adapters only. No default network or side effects.
import {createHash} from "node:crypto";
import {V2_ID} from "./v2-inquiry-identity.mjs";
import {verifyV2RatePlan} from "./prepare-v2-inquiry.mjs";
import {registerV2,planV2Release} from "./v2-registration-adapter.mjs";
import {verifyDisabledSources,DISABLED_ACTIVE} from "./controlled-activation-release-plan.mjs";
import {verifySecretSource} from "./controlled-activation-artifact.mjs";
import {buildControlledApproval,invokeControlledInquiry} from "./controlled-inquiry-invocation.mjs";
export const V2_LIVE_ENABLED=false;
export function prepareV2Build({releaseInput,secretSource,sources}){
 const plan=planV2Release(releaseInput);verifySecretSource(secretSource);verifyDisabledSources(sources);
 const files=Object.fromEntries(plan.gateChanges.map(g=>[g.path,sources[g.path].replace(g.from,g.to)]));
 const entry=plan.gateChanges[0].path;
 const old='mode:"isolated_candidate",liveWritesEnabled:false,databaseWritesEnabled:false';
 if(files[entry].split(old).length!==2)throw Error("v2_entry_status_mismatch");
 files[entry]=files[entry].replace(old,'mode:"controlled_release",liveWritesEnabled:LIVE_EXECUTION_ENABLED&&Date.parse(env.GUESTY_CONTROLLED_EXECUTION_START)<=Date.now()&&Date.now()<Date.parse(env.GUESTY_CONTROLLED_EXECUTION_DEADLINE),databaseWritesEnabled:LIVE_EXECUTION_ENABLED&&Date.parse(env.GUESTY_CONTROLLED_EXECUTION_START)<=Date.now()&&Date.now()<Date.parse(env.GUESTY_CONTROLLED_EXECUTION_DEADLINE)');
 const flags=Object.freeze({...plan.flags,GUESTY_CONTROLLED_V2_QUOTE_ID:V2_ID.quoteId,GUESTY_CONTROLLED_V2_RATE_PLAN_ID:plan.ratePlanId});
 const hashes=Object.fromEntries(Object.entries(files).map(([k,v])=>[k,createHash("sha256").update(v).digest("hex")]));
 return Object.freeze({plan,files:Object.freeze(files),flags,hashes:Object.freeze(hashes),uploadAuthorized:false,deployAuthorized:false});
}
export async function runV2Sequence({deploy,invoke,restore,verifyDisabled}){
 if([deploy,invoke,restore,verifyDisabled].some(x=>typeof x!=="function"))throw Error("v2_missing_adapters");
 let result,failed=false;
 try{await deploy();result=await invoke();}catch{failed=true;}
 try{await restore();if(await verifyDisabled()!==true)throw Error("disabled_not_verified");}catch{throw Error("V2_RESTORE_NOT_VERIFIED_EMERGENCY_REQUIRED");}
 if(failed)throw Error("v2_execution_failed_do_not_retry");
 return result;
}
export async function runV2Registration(input){
 if(!V2_LIVE_ENABLED)throw Error("v2_live_disabled");
 const verified=await verifyV2RatePlan(input);
 return registerV2({...input,verified});
}
export async function runV2Inquiry(input){
 if(!V2_LIVE_ENABLED)throw Error("v2_live_disabled");
 const {record,guest,runId,deadline,token,transport,clock=Date.now}=input;
 if(record?.requestId!==V2_ID.requestId||record.readbackVerified!==true||record.inquiryAuthorized!==false)throw Error("v2_readback_required");
 const approval=()=>buildControlledApproval({record:{...record,expiresAt:record.expiry},expectedQuoteId:V2_ID.quoteId,expectedRatePlanId:record.ratePlanId,expectedTotalCents:V2_ID.totalCents,requestId:V2_ID.requestId,guest,runId,deadline,now:clock()});
 return runV2Sequence({deploy:input.deploy,restore:input.restore,verifyDisabled:input.verifyDisabled,invoke:()=>invokeControlledInquiry({approval:approval(),token,transport,deadline,now:clock})});
}
