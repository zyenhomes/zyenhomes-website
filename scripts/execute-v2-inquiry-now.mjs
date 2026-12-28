import {makeEphemeralInvocation} from "./v2-github-ephemeral-invocation.mjs";
import {verifyHandoffPrivacy,verifyRunnerPrivacy,maskGitHubToken,SCRIPT_SETTINGS_SUFFIX} from "./v2-handoff-privacy.mjs";
// Combined inquiry release. Exactly one version upload and one authenticated Worker invocation.
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {HANDOFF_BUILD,pinnedUploadPlan,freshFlags} from "./v2-pinned-builds.mjs";
import {makeCloudflareV2,verifyProtectedTag} from "./v2-concrete-transports.mjs";
import {verifyV2Receipt} from "./v2-version-artifact.mjs";
import {SECRET_SOURCE} from "./controlled-activation-artifact.mjs";
import {TARGET} from "./nonblocking-upload-preflight.mjs";
import {DISABLED_ACTIVE} from "./controlled-activation-release-plan.mjs";
import {REGISTRATION_CLAIM} from "./execute-v2-registration.mjs";
import {immediateWindow} from "./execute-v2-registration-now.mjs";
import {buildControlledApproval,invokeControlledInquiry} from "./controlled-inquiry-invocation.mjs";
import {runV2Sequence} from "./wire-v2-inquiry.mjs";
import {V2_ID} from "./v2-inquiry-identity.mjs";
export const INQUIRY_ENABLED=false;
export const REG_RUN="46770122472",REG_COMMIT="1d34c7a442ea866b3337e7b9bea7a56ff21f0dfa",REG_VERSION="d968a783-2767-4b0b-adf0-f4715a638bc9";
export const PREVIOUS_INQUIRY_CLAIM="refs/tags/guesty-v2-inquiry-execute-6b0ecf1f2d8983b0d82521ed-consumed";
export const CORRECTED_INQUIRY_CLAIM="refs/tags/guesty-v2-inquiry-corrected-8b4779d-6b0ecf1f2d8983b0d82521ed-consumed";
export const STABLE_INQUIRY_CLAIM="refs/tags/guesty-v2-inquiry-stable-0a64d0a-6b0ecf1f2d8983b0d82521ed-consumed";
export const INQUIRY_CLAIM="refs/tags/guesty-v2-inquiry-handoff-1ec6611-6b0ecf1f2d8983b0d82521ed-consumed";
const repo="zyenhomes/zyenhomes-website",ghBase="https://api.github.com/repos/"+repo;
export function authorizeInquiry({env,head,now}){
 if(!INQUIRY_ENABLED||!env||! /^[a-f0-9]{40}$/.test(head??"")||env.GITHUB_SHA!==head||env.GITHUB_REPOSITORY!==repo||env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_RUN_ATTEMPT!=="1"||! /^[0-9]{1,30}$/.test(env.GITHUB_RUN_ID??"")||env.APPROVAL!=="INQUIRE_V2_HANDOFF "+head+" "+HANDOFF_BUILD.checksum||!Number.isFinite(now)||now+1200000>=Date.parse(V2_ID.expiresAt))throw Error("v2_inquiry_approval_invalid");
}
export async function claimInquiryRelease({head,token,transport}){
 if(!token||! /^[a-f0-9]{40}$/.test(head??""))throw Error("v2_inquiry_claim_denied");
 const r=await transport(ghBase+"/git/refs",{method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json","Content-Type":"application/json"},body:JSON.stringify({ref:INQUIRY_CLAIM,sha:head})});
 if(r.status!==201)throw Error("v2_inquiry_claim_consumed_or_uncertain");
 const j=await r.json();if(j.ref!==INQUIRY_CLAIM||j.object?.sha!==head||j.object?.type!=="commit")throw Error("v2_inquiry_claim_uncertain");return true;
}
export function verifyInquiryAudit({record,attempts,approval}){
 if(!Array.isArray(attempts)||attempts.length!==1)throw Error("v2_inquiry_audit_count_invalid");
 const a=attempts[0];
 if(record?.request_id!==V2_ID.requestId||record.guesty_quote_id!==V2_ID.quoteId||record.quote_total_cents!==V2_ID.totalCents||record.quote_currency!=="CAD"||record.request_status!=="received"||record.guesty_sync_status!=="processing"||record.guesty_sync_attempt_count!==1||record.guesty_sync_claim_token!==approval.claimToken||record.guesty_reference!==null||a.request_id!==V2_ID.requestId||a.attempt_id!==approval.attemptId||a.claim_token!==approval.claimToken||a.outcome!=="manual_review"||! /^[a-f0-9]{24}$/i.test(a.guesty_reference??"")||!a.completed_at)throw Error("v2_inquiry_audit_invalid");
 return {reference:a.guesty_reference,attemptCount:1,auditVerified:true};
}
export async function executeInquiryNow({env,head,transport,clock=Date.now,sleep=ms=>new Promise(r=>setTimeout(r,ms))}){
 authorizeInquiry({env,head,now:clock()});
 verifyRunnerPrivacy(env);
 const guest={email:env.CONTROLLED_TEST_EMAIL,phone:env.CONTROLLED_TEST_PHONE},token=env.GUESTY_CONTROLLED_INQUIRY_ACCESS_TOKEN;
 if(! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guest.email??"")||! /^\+[1-9]\d{7,14}$/.test(guest.phone??"")||! /^[A-Za-z0-9_-]{48,256}$/.test(token??""))throw Error("v2_inquiry_contact_invalid");
 const gh=async path=>{const r=await transport(ghBase+path,{method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),headers:{Authorization:"Bearer "+env.GITHUB_TOKEN,Accept:"application/vnd.github+json"}});if(r.status!==200)throw Error("v2_inquiry_provenance_unverified");return r.json()};
 const tag=await gh("/git/ref/"+REGISTRATION_CLAIM.slice(5)),run=await gh("/actions/runs/"+REG_RUN);
 if(tag.ref!==REGISTRATION_CLAIM||tag.object?.sha!==REG_COMMIT||tag.object?.type!=="commit"||run.head_sha!==REG_COMMIT||run.conclusion!=="success")throw Error("v2_registration_provenance_unverified");
 const prior=await gh("/git/ref/"+PREVIOUS_INQUIRY_CLAIM.slice(5)),failed=await gh("/actions/runs/46774098487");
 if(prior.ref!==PREVIOUS_INQUIRY_CLAIM||prior.object?.sha!=="de201c786f07ab9dbb7eb783b033ae22254bb736"||prior.object?.type!=="commit"||failed.head_sha!==prior.object.sha||failed.conclusion!=="failure")throw Error("v2_prior_inquiry_provenance_invalid");
 const corrected=await gh("/git/ref/"+CORRECTED_INQUIRY_CLAIM.slice(5)),failedCorrected=await gh("/actions/runs/46786311225");
 if(corrected.ref!==CORRECTED_INQUIRY_CLAIM||corrected.object?.sha!=="8203c420abfa574e5c77853edc31ec877fc5420e"||corrected.object?.type!=="commit"||failedCorrected.head_sha!==corrected.object.sha||failedCorrected.conclusion!=="failure")throw Error("v2_corrected_inquiry_provenance_invalid");
 const stable=await gh("/git/ref/"+STABLE_INQUIRY_CLAIM.slice(5)),failedStable=await gh("/actions/runs/46790450144");
 if(stable.ref!==STABLE_INQUIRY_CLAIM||stable.object?.sha!=="f1dc170d5060e4d1112202c06bcaafd11698c387"||stable.object?.type!=="commit"||failedStable.head_sha!==stable.object.sha||failedStable.conclusion!=="failure")throw Error("v2_stable_inquiry_provenance_invalid");
 await verifyProtectedTag({transport,token:env.GITHUB_TOKEN});
 const account=env.CLOUDFLARE_ACCOUNT_ID,uploadToken=env.CLOUDFLARE_ISOLATED_UPLOAD_TOKEN;
 const cf=makeCloudflareV2({account,token:uploadToken,transport,clock}),base="https://api.cloudflare.com/client/v4/accounts/"+account+"/workers";
 const get=async url=>{const r=await transport(url,{method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),headers:{Authorization:"Bearer "+uploadToken,Accept:"application/json"}});if(!r.ok)throw Error("v2_metadata_failed");const j=await r.json();if(j.success!==true||!j.result)throw Error("v2_metadata_failed");return j.result};
 verifyHandoffPrivacy(await get(base+"/scripts/"+TARGET+SCRIPT_SETTINGS_SUFFIX));
 const before=await cf.traffic();if(before.version!==DISABLED_ACTIVE)throw Error("v2_active_mismatch");
 await cf.metadata();await cf.verifyRestore();const record=await cf.readback({ratePlanId:V2_ID.ratePlanId,guest});
 console.log("PASS: independent database readback, pending record, zero inquiry attempts");
 const pin=HANDOFF_BUILD,dir=env.V2_BUILD_DIR,receipt=JSON.parse(readFileSync(join(dir,"build-receipt.json"),"utf8")),bundle=readFileSync(join(dir,"bundle",pin.entry));
 const source=await get(base+"/scripts/"+TARGET+"/versions/"+SECRET_SOURCE);
 const now=clock(),{start,cutoff}=immediateWindow(now);
 const plan=pinnedUploadPlan({handoff:true,mode:"inquiry",bundle,receipt,account,secretSource:{version:source.id,bindings:source.resources?.bindings,activeVersion:before.version,traffic:100},start,cutoff,now});
 if(JSON.stringify(await cf.traffic())!==JSON.stringify(before))throw Error("v2_traffic_changed");
 await cf.readback({ratePlanId:V2_ID.ratePlanId,guest});
 authorizeInquiry({env,head,now:clock()});await claimInquiryRelease({head,token:env.GITHUB_TOKEN,transport});
 const r=await transport(plan.url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(30000),headers:{Authorization:"Bearer "+uploadToken,"Content-Type":"application/json"},body:JSON.stringify(plan.body)});
 if(!r.ok)throw Error("v2_inquiry_upload_uncertain_do_not_retry");const j=await r.json(),candidate=j.result?.id;
 if(j.success!==true||!candidate||candidate===REG_VERSION)throw Error("v2_inquiry_upload_uncertain_do_not_retry");
 const uploaded=verifyV2Receipt({version:await get(base+"/workers/"+TARGET+"/versions/"+candidate+"?include=modules"),plan,candidate});
 if(JSON.stringify(await cf.traffic())!==JSON.stringify(before))throw Error("v2_traffic_changed");
 console.log(JSON.stringify({candidate:uploaded.candidate,checksum:uploaded.checksum,start,cutoff,deployed:false}));
 const wait=Date.parse(start)-clock();if(wait>120000)throw Error("v2_clock_invalid");if(wait>0)await sleep(wait+100);
 const flags=freshFlags({handoff:true,mode:"inquiry",start,cutoff,now:Date.parse(start)-1});
 if(clock()<Date.parse(start)||clock()+360000>=Date.parse(cutoff))throw Error("v2_execution_window_invalid");
 const operations=cf.operations({candidate,checksum:pin.checksum,flags,guest,ratePlanId:V2_ID.ratePlanId,inquiryToken:token,runtimeTransport:transport,mode:"inquiry"});
 const result=await runV2Sequence({...operations,invoke:async()=>{
 const approval=buildControlledApproval({record:{...record,expiresAt:record.expiry},expectedQuoteId:V2_ID.quoteId,expectedRatePlanId:V2_ID.ratePlanId,expectedTotalCents:V2_ID.totalCents,requestId:V2_ID.requestId,guest,runId:env.GITHUB_RUN_ID,deadline:cutoff,now:clock()});
 await operations.verifyBeforeInvocation();
 verifyHandoffPrivacy(await get(base+"/scripts/"+TARGET+SCRIPT_SETTINGS_SUFFIX));
 verifyRunnerPrivacy(env);
 let result;try{result=await makeEphemeralInvocation({env,approval,workerToken:token,transport,clock,mask:maskGitHubToken,beforeSend:async()=>{verifyHandoffPrivacy(await get(base+"/scripts/"+TARGET+SCRIPT_SETTINGS_SUFFIX));await operations.verifyBeforeInvocation();}})();}catch(e){console.log("Inquiry invocation did not reconcile; no retry. "+(typeof e.message==="string"&&/^(?:controlled_invocation_[a-z_]+(?::[0-9]+:[a-zA-Z0-9_]+)?|v2_ephemeral_[a-z_]+(?::[0-9]+:[a-zA-Z0-9_]+)?|v2_handoff_privacy_unverified:[a-z_,]+)$/.test(e.message)?e.message:"unclassified"));throw Error("v2_inquiry_uncertain_do_not_retry")}
 const db=cf.binding();
 const audit=verifyInquiryAudit({record:await db.prepare("SELECT * FROM booking_requests WHERE request_id=?").bind(V2_ID.requestId).first(),attempts:(await db.prepare("SELECT attempt_id,request_id,claim_token,outcome,guesty_reference,completed_at FROM guesty_inquiry_sync_attempts WHERE request_id=?").bind(V2_ID.requestId).all()).results,approval});
 return {...result,...audit};
 }});
 return {candidate,requestId:V2_ID.requestId,quoteId:V2_ID.quoteId,...result,restored:true};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href)console.log(JSON.stringify(await executeInquiryNow({env:process.env,head:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),transport:fetch})));
