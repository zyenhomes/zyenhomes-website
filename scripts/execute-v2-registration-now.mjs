// One replacement version-only upload, then one native isolated registration.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {BUILDS,pinnedUploadPlan,freshFlags} from "./v2-pinned-builds.mjs";
import {makeCloudflareV2,verifyProtectedTag} from "./v2-concrete-transports.mjs";
import {verifyV2Receipt} from "./v2-version-artifact.mjs";
import {SECRET_SOURCE} from "./controlled-activation-artifact.mjs";
import {TARGET} from "./nonblocking-upload-preflight.mjs";
import {DISABLED_ACTIVE} from "./controlled-activation-release-plan.mjs";
import {CANDIDATE as OLD,claimRegistration,UPLOAD_COMMIT,UPLOAD_RUN} from "./execute-v2-registration.mjs";
import {UPLOAD_CLAIM,UPLOAD_START,UPLOAD_CUTOFF} from "./run-v2-pinned-upload.mjs";
import {makeRegistrationInvocation} from "./run-v2-registration-release.mjs";
import {runV2Sequence} from "./wire-v2-inquiry.mjs";
import {V2_ID} from "./v2-inquiry-identity.mjs";
export const IMMEDIATE_ENABLED=true;
export function authorizeImmediate({env,head,now}){
 if(!IMMEDIATE_ENABLED||!env||! /^[a-f0-9]{40}$/.test(head??"")||env.GITHUB_SHA!==head||env.GITHUB_REPOSITORY!=="zyenhomes/zyenhomes-website"||env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_RUN_ATTEMPT!=="1"||env.APPROVAL!=="REGISTER_V2_NOW "+head+" "+BUILDS.registration.checksum||!Number.isFinite(now)||now+1200000>=Date.parse(V2_ID.expiresAt))throw Error("v2_immediate_approval_invalid");
}
export function immediateWindow(now){
 if(!Number.isFinite(now)||now+1020000>=Date.parse(V2_ID.expiresAt))throw Error("v2_immediate_window_invalid");
 return {start:new Date(now+120000).toISOString(),cutoff:new Date(now+1020000).toISOString()};
}
export async function executeImmediate({env,head,transport,clock=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms))}){
 authorizeImmediate({env,head,now:clock()});
 const guest={email:env.CONTROLLED_TEST_EMAIL,phone:env.CONTROLLED_TEST_PHONE},token=env.GUESTY_CONTROLLED_INQUIRY_ACCESS_TOKEN;
 if(! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guest.email??"")||! /^\+[1-9]\d{7,14}$/.test(guest.phone??"")||! /^[A-Za-z0-9_-]{48,256}$/.test(token??""))throw Error("v2_registration_contact_invalid");
 const gh=async path=>{const r=await transport("https://api.github.com/repos/zyenhomes/zyenhomes-website"+path,{method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),headers:{Authorization:"Bearer "+env.GITHUB_TOKEN,Accept:"application/vnd.github+json"}});if(r.status!==200)throw Error("v2_registration_provenance_unverified");return r.json()};
 const tag=await gh("/git/ref/"+UPLOAD_CLAIM.slice(5)),run=await gh("/actions/runs/"+UPLOAD_RUN);
 if(tag.ref!==UPLOAD_CLAIM||tag.object?.sha!==UPLOAD_COMMIT||tag.object?.type!=="commit"||run.head_sha!==UPLOAD_COMMIT||run.conclusion!=="success")throw Error("v2_registration_provenance_unverified");
 await verifyProtectedTag({transport,token:env.GITHUB_TOKEN});
 const account=env.CLOUDFLARE_ACCOUNT_ID,uploadToken=env.CLOUDFLARE_ISOLATED_UPLOAD_TOKEN;
 const cf=makeCloudflareV2({account,token:env.CLOUDFLARE_API_TOKEN,transport,clock});
 if(!uploadToken)throw Error("v2_upload_token_missing");
 const base="https://api.cloudflare.com/client/v4/accounts/"+account+"/workers";
 const get=async url=>{const r=await transport(url,{method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),headers:{Authorization:"Bearer "+uploadToken,Accept:"application/json"}});if(!r.ok)throw Error("v2_metadata_failed");const j=await r.json();if(j.success!==true||!j.result)throw Error("v2_metadata_failed");return j.result};
 const before=await cf.traffic();if(before.version!==DISABLED_ACTIVE)throw Error("v2_active_mismatch");
 await cf.metadata();await cf.verifyRestore();
 const pin=BUILDS.registration;
 await cf.verifyCandidate({candidate:OLD,checksum:pin.checksum,flags:freshFlags({mode:"registration",start:UPLOAD_START,cutoff:UPLOAD_CUTOFF,now:Date.parse(UPLOAD_START)-1}),entry:pin.entry});
 const old=await get(base+"/workers/"+TARGET+"/versions/"+OLD+"?include=modules");
 if(old.id!==OLD||old.main_module!==pin.entry||old.modules?.length!==1||old.modules[0].name!==pin.entry)throw Error("v2_old_artifact_invalid");
 const bundle=Buffer.from(old.modules[0].content_base64,"base64");
 const source=await get(base+"/scripts/"+TARGET+"/versions/"+SECRET_SOURCE);
 const now=clock(),{start,cutoff}=immediateWindow(now);
 const plan=pinnedUploadPlan({mode:"registration",bundle,receipt:{head:"fa82b4a613a3fbf1312549868e97017dd80050b0",mode:"registration",...pin,uploadAuthorized:false,deployAuthorized:false},account,secretSource:{version:source.id,bindings:source.resources?.bindings,activeVersion:before.version,traffic:100},start,cutoff,now});
 if(JSON.stringify(await cf.traffic())!==JSON.stringify(before))throw Error("v2_traffic_changed");
 // Same durable execution claim as the superseded scheduled path; claim before ANY upload.
 authorizeImmediate({env,head,now:clock()});await claimRegistration({head,token:env.GITHUB_TOKEN,transport});
 const r=await transport(plan.url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(30000),headers:{Authorization:"Bearer "+uploadToken,"Content-Type":"application/json"},body:JSON.stringify(plan.body)});
 if(!r.ok)throw Error("v2_replacement_upload_uncertain_do_not_retry");const j=await r.json(),candidate=j.result?.id;
 if(j.success!==true||!candidate||candidate===OLD)throw Error("v2_replacement_upload_uncertain_do_not_retry");
 const receipt=verifyV2Receipt({version:await get(base+"/workers/"+TARGET+"/versions/"+candidate+"?include=modules"),plan,candidate});
 if(JSON.stringify(await cf.traffic())!==JSON.stringify(before))throw Error("v2_traffic_changed");
 console.log(JSON.stringify({replacement:receipt.candidate,checksum:receipt.checksum,start,cutoff,deployed:false}));
 const wait=Date.parse(start)-clock();if(wait>120000)throw Error("v2_clock_invalid");if(wait>0)await sleep(wait+100);
 const flags=freshFlags({mode:"registration",start,cutoff,now:Date.parse(start)-1});
 if(clock()<Date.parse(start)||clock()+360000>=Date.parse(cutoff))throw Error("v2_execution_window_invalid");
 const operations=cf.operations({candidate,checksum:pin.checksum,flags,guest,ratePlanId:V2_ID.ratePlanId,inquiryToken:token,runtimeTransport:transport,mode:"registration"});
 const invoke=makeRegistrationInvocation({token,guest,transport,clock});
 const result=await runV2Sequence({...operations,invoke:async()=>{if(clock()+120000>=Date.parse(cutoff))throw Error("v2_registration_window_too_close");await invoke();return cf.readback({ratePlanId:V2_ID.ratePlanId,guest})}});
 return {candidate,requestId:result.requestId,quoteId:result.quoteId,ratePlanId:result.ratePlanId,totalCents:result.totalCents,readbackVerified:result.readbackVerified,restored:true,inquiryAuthorized:false};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(await executeImmediate({env:process.env,head:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),transport:fetch})));
