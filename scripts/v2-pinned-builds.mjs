import {createHash} from "node:crypto";
import {DB,TARGET,FLAGS,ACCOUNT_ID} from "./nonblocking-upload-preflight.mjs";
import {V2_ID} from "./v2-inquiry-identity.mjs";
import {planV2Version} from "./v2-version-artifact.mjs";
export const BUILD_SOURCE="fa82b4a613a3fbf1312549868e97017dd80050b0";
export const BUILD_RUN="46724454761";
export const BUILDS=Object.freeze({
 registration:Object.freeze({entry:"guesty-v2-registration-worker.js",checksum:"701756d137ed1f55a69ba92bf66c02b9c9a8ed29714b815faec95809df0595f2",byteLength:15975}),
 inquiry:Object.freeze({entry:"guesty-nonblocking-isolated-worker-candidate.js",checksum:"e6d280d5404a45b41ef5190fcc9e311c0d1c7a58ceee0a7eed67996f81036418",byteLength:61119})
});
const canonical=x=>typeof x==="string"&&Number.isFinite(Date.parse(x))&&new Date(x).toISOString()===x;
export function freshFlags({mode,start,cutoff,now=Date.now()}){
 if(!Object.hasOwn(BUILDS,mode)||!canonical(start)||!canonical(cutoff)||!Number.isFinite(now)||Date.parse(start)<=now||Date.parse(cutoff)-Date.parse(start)!==900000||Date.parse(cutoff)>Date.parse(V2_ID.expiresAt))throw Error("v2_fresh_window_invalid");
 const reg=mode==="registration";
 return Object.freeze({...FLAGS,GUESTY_ISOLATED_INQUIRY_TEST_ENABLED:reg?"false":"true",GUESTY_TEST_MODE:reg?"disabled":"controlled_live",GUESTY_OPEN_API_AUTH_ENABLED:reg?"false":"true",GUESTY_EXPECTED_ACCOUNT_ID:ACCOUNT_ID,GUESTY_V2_REGISTRATION_ENABLED:reg?"true":"false",GUESTY_CONTROLLED_V2_QUOTE_ID:V2_ID.quoteId,GUESTY_CONTROLLED_V2_RATE_PLAN_ID:V2_ID.ratePlanId,GUESTY_CONTROLLED_EXECUTION_START:start,GUESTY_CONTROLLED_EXECUTION_DEADLINE:cutoff});
}
export function pinnedUploadPlan({mode,bundle,receipt,account,secretSource,start,cutoff,now=Date.now()}){
 const p=BUILDS[mode];
 if(!p||receipt?.head!==BUILD_SOURCE||receipt.mode!==mode||receipt.entry!==p.entry||receipt.checksum!==p.checksum||receipt.byteLength!==p.byteLength||receipt.uploadAuthorized!==false||receipt.deployAuthorized!==false||!Buffer.isBuffer(bundle)||bundle.length!==p.byteLength||createHash("sha256").update(bundle).digest("hex")!==p.checksum)throw Error("v2_pinned_build_mismatch");
 return planV2Version({account,bundle,checksum:p.checksum,entry:p.entry,flags:freshFlags({mode,start,cutoff,now}),secretSource,sourceCommit:BUILD_SOURCE,now});
}
// Existing compiled registration Worker has a nonmutating GET denial, not an authenticated probe.
// This proves route propagation only; authentication remains unverified until authorized invocation.
export async function verifyRegistrationRuntime({transport,clock=Date.now,deadline,sleep=ms=>new Promise(r=>setTimeout(r,ms))}){
 for(let i=0;i<5;i++){
 if(clock()+5000>=deadline)throw Error("v2_registration_probe_expired");
 try{const r=await transport("https://zyenhomes-guesty-auth-test-isolated2.brendan-nguyen-90f.workers.dev/internal/v2-register",{method:"GET",redirect:"error",cache:"no-store",signal:AbortSignal.timeout(4000)});if(r.status===403){const j=await r.json();if(j.code==="REGISTRATION_ONLY"&&j.writeAuthorized===false)return true;}}catch{}
 if(i<4)await sleep(2000);
 }
 throw Error("v2_registration_runtime_not_verified");
}
