// Disabled executable entrypoint. All mutations require a later reviewed activation.
import {runV2Sequence} from "./wire-v2-inquiry.mjs";
import {verifyV2Receipt} from "./v2-version-artifact.mjs";
import {V2_ID} from "./v2-inquiry-identity.mjs";
export const RELEASE_RUNNER_ENABLED=false;
export async function uploadV2Once({plan,transport,token,readVersion}){
 if(!RELEASE_RUNNER_ENABLED)throw Error("v2_release_disabled");
 const r=await transport(plan.url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(30000),headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},body:JSON.stringify(plan.body)});
 if(!r.ok)throw Error("v2_upload_uncertain_do_not_retry");
 const j=await r.json(),candidate=j.result?.id;if(j.success!==true||!candidate)throw Error("v2_upload_uncertain_do_not_retry");
 return verifyV2Receipt({candidate,plan,version:await readVersion(candidate)});
}
export async function runV2Release({authorization,operations}){
 if(!RELEASE_RUNNER_ENABLED)throw Error("v2_release_disabled");
 if(authorization?.approved!==true||authorization.quoteId!==V2_ID.quoteId)throw Error("v2_release_not_authorized");
 return runV2Sequence(operations);
}
