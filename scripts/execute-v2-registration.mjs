// One approved registration release; no quote creation, OAuth, inquiry or upload path.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {BUILDS,freshFlags} from "./v2-pinned-builds.mjs";
import {makeCloudflareV2,verifyProtectedTag} from "./v2-concrete-transports.mjs";
import {makeRegistrationInvocation} from "./run-v2-registration-release.mjs";
import {runV2Sequence} from "./wire-v2-inquiry.mjs";
import {DISABLED_ACTIVE} from "./controlled-activation-release-plan.mjs";
import {V2_ID} from "./v2-inquiry-identity.mjs";
import {UPLOAD_CLAIM,UPLOAD_START,UPLOAD_CUTOFF} from "./run-v2-pinned-upload.mjs";
export const CANDIDATE="9912eb3f-e948-46b8-8c9a-bab2773881a0",UPLOAD_COMMIT="a068dd252f3255706f5d7a0b51436e1d302e7ec3",UPLOAD_RUN="46757037881";
export const REGISTRATION_CLAIM="refs/tags/guesty-v2-registration-execute-6b0ecf1f2d8983b0d82521ed-consumed";
export const REGISTRATION_EXECUTION_ENABLED=false;
const base="https://api.github.com/repos/zyenhomes/zyenhomes-website";
export function authorizeRegistration({env,head,now}){
 if(!REGISTRATION_EXECUTION_ENABLED||!env||! /^[a-f0-9]{40}$/.test(head??"")||env.GITHUB_SHA!==head||env.GITHUB_REPOSITORY!=="zyenhomes/zyenhomes-website"||env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_RUN_ATTEMPT!=="1"||env.APPROVAL!=="REGISTER_ONE_V2 "+head+" "+CANDIDATE||!Number.isFinite(now)||now<Date.parse(UPLOAD_START)||now+360000>=Date.parse(UPLOAD_CUTOFF))throw Error("v2_registration_approval_invalid");
}
export async function claimRegistration({head,token,transport}){
 if(!token||! /^[a-f0-9]{40}$/.test(head??""))throw Error("v2_registration_claim_denied");
 const r=await transport(base+"/git/refs",{method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","Content-Type":"application/json"},body:JSON.stringify({ref:REGISTRATION_CLAIM,sha:head})});
 if(r.status!==201)throw Error("v2_registration_claim_consumed_or_uncertain");
 const j=await r.json();if(j.ref!==REGISTRATION_CLAIM||j.object?.sha!==head||j.object?.type!=="commit")throw Error("v2_registration_claim_uncertain");return true;
}
export async function executeRegistration({env,head,transport,clock=Date.now}){
 authorizeRegistration({env,head,now:clock()});
 const guest={email:env.CONTROLLED_TEST_EMAIL,phone:env.CONTROLLED_TEST_PHONE},token=env.GUESTY_CONTROLLED_INQUIRY_ACCESS_TOKEN;
 if(! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guest.email??"")||! /^\+[1-9]\d{7,14}$/.test(guest.phone??"")||! /^[A-Za-z0-9_-]{48,256}$/.test(token??""))throw Error("v2_registration_contact_invalid");
 const gh=async path=>{const r=await transport(base+path,{method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),headers:{Authorization:"Bearer "+env.GITHUB_TOKEN,Accept:"application/vnd.github+json"}});if(r.status!==200)throw Error("v2_registration_provenance_unverified");return r.json()};
 const tag=await gh("/git/ref/"+UPLOAD_CLAIM.slice(5)),run=await gh("/actions/runs/"+UPLOAD_RUN);
 if(tag.ref!==UPLOAD_CLAIM||tag.object?.sha!==UPLOAD_COMMIT||tag.object?.type!=="commit"||run.head_sha!==UPLOAD_COMMIT||run.conclusion!=="success")throw Error("v2_registration_provenance_unverified");
 await verifyProtectedTag({transport,token:env.GITHUB_TOKEN});
 const cf=makeCloudflareV2({account:env.CLOUDFLARE_ACCOUNT_ID,token:env.CLOUDFLARE_API_TOKEN,transport,clock});
 const flags=freshFlags({mode:"registration",start:UPLOAD_START,cutoff:UPLOAD_CUTOFF,now:Date.parse(UPLOAD_START)-1});
 const checksum=BUILDS.registration.checksum;
 await cf.metadata();await cf.verifyRestore();await cf.verifyCandidate({candidate:CANDIDATE,checksum,flags,entry:BUILDS.registration.entry});
 if((await cf.traffic()).version!==DISABLED_ACTIVE)throw Error("v2_registration_active_mismatch");
 authorizeRegistration({env,head,now:clock()});
 await claimRegistration({head,token:env.GITHUB_TOKEN,transport});
 const operations=cf.operations({candidate:CANDIDATE,checksum,flags,guest,ratePlanId:V2_ID.ratePlanId,inquiryToken:token,runtimeTransport:transport,mode:"registration"});
 const invoke=makeRegistrationInvocation({token,guest,transport,clock});
 const result=await runV2Sequence({...operations,invoke:async()=>{
 if(clock()+120000>=Date.parse(UPLOAD_CUTOFF))throw Error("v2_registration_window_too_close");
 await invoke();return cf.readback({ratePlanId:V2_ID.ratePlanId,guest});
 }});
 return {requestId:result.requestId,quoteId:result.quoteId,ratePlanId:result.ratePlanId,totalCents:result.totalCents,readbackVerified:result.readbackVerified,restored:true,inquiryAuthorized:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(await executeRegistration({env:process.env,head:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),transport:fetch})));
