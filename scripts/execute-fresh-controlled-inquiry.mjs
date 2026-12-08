// Protected workflow entry point. The exact-head command is required before any request.
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {APPROVED_FRESH_PLATER_JAN13_QUOTE,VERIFIED_FRESH_QUOTE} from "./controlled-booking-identity.mjs";
import {CONTROLLED_REQUEST_ID,PLATER_JAN13_REQUEST_ID} from "./controlled-booking-record.mjs";
import {BASELINE_VERSION,TARGET} from "./nonblocking-upload-preflight.mjs";
import {DISABLED_ACTIVE,planFreshInquiryExecution} from "./controlled-activation-release-plan.mjs";
import {SECRET_SOURCE} from "./controlled-activation-artifact.mjs";
import {makeCloudflareFreshInquiry} from "./v2-concrete-transports.mjs";
import {planFreshInquiryVersion,verifyV2Receipt} from "./v2-version-artifact.mjs";
import {createGithubPrivacyStore} from "./isolated-privacy-github-store.mjs";
import {createIsolatedPrivacySettings} from "./isolated-privacy-settings.mjs";
import {createFreshInquiryRecovery} from "./fresh-inquiry-recovery.mjs";
import {claimFreshInquiry} from "./claim-fresh-controlled-inquiry.mjs";
import {safeControlledInvocationFailure} from "./controlled-inquiry-invocation.mjs";
import {verifyRunnerPrivacy} from "./v2-handoff-privacy.mjs";

const repository="zyenhomes/zyenhomes-website";
const branch="refs/heads/fast-track/nonblocking-inquiry";

export function authorizeFreshControlledInquiry({env,head,now=Date.now()}={}){
 const [command,sha,quoteId,checksum,start,cutoff,...extra]=(env?.APPROVAL??"").split(" ");
 const plater=command==="RUN_ONE_PLATER_CONTROLLED_INQUIRY";
 const quote=plater?APPROVED_FRESH_PLATER_JAN13_QUOTE:VERIFIED_FRESH_QUOTE;
 if((!plater&&command!=="RUN_ONE_FRESH_CONTROLLED_INQUIRY")||sha!==head||quoteId!==quote.quoteId||
    extra.length||!/^[a-f0-9]{40}$/.test(head??"")||!/^[a-f0-9]{64}$/.test(checksum??"")||
    env.GITHUB_SHA!==head||env.GITHUB_REPOSITORY!==repository||env.GITHUB_REF!==branch||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_RUN_ATTEMPT!=="1"||
    !/^[1-9][0-9]{0,19}$/.test(env.GITHUB_RUN_ID??""))
  throw Error("fresh_inquiry_workflow_approval_invalid");
 const plan=planFreshInquiryExecution({start,cutoff,now,quoteId,ratePlanId:quote.ratePlanId,
  totalCents:quote.totalCents,sourceCommit:head,activeVersion:DISABLED_ACTIVE,
  recoveryVersion:BASELINE_VERSION,attemptCount:0});
 return {checksum,start,cutoff,plan,plater};
}

// Expose only fixed error families and explicitly enumerated privacy field names.
const publicError=/^(?:fresh_inquiry_[a-z_0-9]+|isolated_privacy_[a-z_]+|v2_version_(?:receipt|bindings)_invalid|v2_execution_failed_do_not_retry|V2_RESTORE_NOT_VERIFIED_EMERGENCY_REQUIRED|activation_release_plan_invalid|approved_quote_audit_mismatch|verified_unexpired_quote_required|controlled_record_(?:mismatch|not_ready))$/;
const privacyFields=new Set(["observability","logs","invocation_logs","traces","logpush",
 "tail_consumers","log_destinations","trace_destinations","agents","issues"]);

export function freshInquiryFailureCode(error){
 const message=error?.message;
 if(typeof message!=="string"||message.length>250)return "fresh_inquiry_workflow_failed";
 if(publicError.test(message))return message;
 const invocation=safeControlledInvocationFailure(message);
 if(invocation)return invocation;
 const prefix="v2_handoff_privacy_unverified:";
 if(message.startsWith(prefix)){
  const fields=message.slice(prefix.length).split(",");
  if(fields.length<=privacyFields.size&&fields.every(field=>privacyFields.has(field)))return message;
 }
 if(/^v2_cf_http_failure:[a-z_]+:[1-5][0-9]{2}:[0-9]{1,8}$/.test(message))
  return message;
 return "fresh_inquiry_workflow_failed";
}

export async function waitForInquiryStart({start,cutoff,clock,sleep}){
 const wait=Date.parse(start)-clock();
 if(wait>300000)throw Error("fresh_inquiry_start_not_ready");
 if(wait>0)await sleep(wait+50);
 const now=clock();
 if(now<Date.parse(start)||now+360000>=Date.parse(cutoff))
  throw Error("fresh_inquiry_execution_window_unavailable");
}

export async function executeFreshControlledInquiry({
 env,head,transport,clock=Date.now,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms)),
 report=()=>{}
}={}){
 const {checksum,start,cutoff,plan,plater}=authorizeFreshControlledInquiry({env,head,now:clock()});
 const quote=plater?APPROVED_FRESH_PLATER_JAN13_QUOTE:VERIFIED_FRESH_QUOTE;
 const requestId=plater?PLATER_JAN13_REQUEST_ID:CONTROLLED_REQUEST_ID;
 verifyRunnerPrivacy(env);
 const phase=async(name,action)=>{
  report({phase:name,status:"started"});
  try{
   const value=await action();
   report({phase:name,status:"passed"});
   return value;
  }catch(error){
   report({phase:name,status:"failed",code:freshInquiryFailureCode(error)});
   throw error;
  }
 };
 const {GITHUB_TOKEN:gitToken,GITHUB_RUN_ID:runId,CLOUDFLARE_ACCOUNT_ID:account,
  CLOUDFLARE_ISOLATED_UPLOAD_TOKEN:token,ISOLATED_PRIVACY_RECOVERY_KEY:key,
  GUESTY_CONTROLLED_INQUIRY_ACCESS_TOKEN:inquiryToken,FRESH_INQUIRY_BUILD_DIR:dir}=env;
 const guest={email:env.CONTROLLED_TEST_EMAIL,phone:env.CONTROLLED_TEST_PHONE};
 if(!gitToken||!token||!dir||typeof transport!=="function"||
    !/^[A-Za-z0-9_-]{48,256}$/.test(inquiryToken??""))
  throw Error("fresh_inquiry_workflow_dependencies_missing");
 const receipt=JSON.parse(readFileSync(join(dir,"build-receipt.json"),"utf8"));
 if(receipt.mode!==(plater?"plater-inquiry-worker-oauth":"fresh-inquiry-worker-oauth"))throw Error("fresh_inquiry_build_mismatch");
 const bundle=readFileSync(join(dir,"bundle","guesty-nonblocking-isolated-worker-candidate.js"));
 const staged=await import(pathToFileURL(join(dir,"source","scripts","run-fresh-inquiry-sequence.mjs")));
 await phase("verify_artifact",()=>staged.verifyFreshInquiryBuild({head,receipt,bundle,checksum}));
 await phase("wait_for_approved_start",()=>waitForInquiryStart({start,cutoff,clock,sleep}));

 const authenticate=secret=>(url,options)=>transport(url,{
  ...options,headers:{...options.headers,Authorization:"Bearer "+secret,Accept:"application/json"}
 });
 const cfRequest=authenticate(token),gitRequest=authenticate(gitToken);
 const cf=makeCloudflareFreshInquiry({account,token,transport,clock,plater});
 const store=createGithubPrivacyStore({request:gitRequest,baseSha:head,accountId:account,
  key:key?.trim().toLowerCase()});
 const settings=createIsolatedPrivacySettings({accountId:account,request:cfRequest});
 const recovery=createFreshInquiryRecovery({accountId:account,store,settings,report,operations:{
  recover:candidate=>cf.recover({...candidate,runtimeTransport:transport})
 }});
 await phase("verify_recovery_store",async()=>{
  if(await store.load()!==null)throw Error("fresh_inquiry_checkpoint_pending");
 });
 const active=await phase("read_active_worker",()=>cf.traffic());
 if(active.version!==DISABLED_ACTIVE)throw Error("fresh_inquiry_active_version_invalid");
 await phase("verify_original_and_recovery_versions",()=>cf.verifyRestore());
 await phase("verify_preupload_booking",()=>cf.readback({ratePlanId:quote.ratePlanId,guest}));

 const base="https://api.cloudflare.com/client/v4/accounts/"+account+"/workers";
 async function cloudflare(url,body){
  const response=await cfRequest(url,{method:body?"POST":"GET",redirect:"error",signal:AbortSignal.timeout(30000),
   ...(body?{headers:{"Content-Type":"application/json"},body:JSON.stringify(body)}:{})});
  if(!response.ok)throw Error(body?"fresh_inquiry_upload_uncertain_do_not_retry":"fresh_inquiry_metadata_failed");
  const data=await response.json();
  if(data.success!==true||!data.result)throw Error("fresh_inquiry_cloudflare_result_invalid");
  return data.result;
 }
 const source=await cloudflare(base+"/scripts/"+TARGET+"/versions/"+SECRET_SOURCE);
 const flags={...plan.flags,GUESTY_V2_AUTH_MODE:"worker_oauth",GUESTY_V2_REGISTRATION_ENABLED:"false",
  GUESTY_CONTROLLED_V2_QUOTE_ID:quote.quoteId,GUESTY_CONTROLLED_V2_RATE_PLAN_ID:quote.ratePlanId};
 const versionPlan=planFreshInquiryVersion({account,bundle,checksum,entry:receipt.entry,flags,
  secretSource:{version:source.id,bindings:source.resources?.bindings,activeVersion:active.version,traffic:100},
  sourceCommit:head,now:clock()});
 if(JSON.stringify(await cf.traffic())!==JSON.stringify(active))throw Error("fresh_inquiry_active_version_changed");
 authorizeFreshControlledInquiry({env,head,now:clock()});
 await phase("claim_one_inquiry",()=>claimFreshInquiry({request:gitRequest,head,quoteId:quote.quoteId}));
 const candidate=(await phase("upload_undeployed_candidate",()=>cloudflare(versionPlan.url,versionPlan.body))).id;
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(candidate??""))
  throw Error("fresh_inquiry_candidate_unverified");
 await phase("verify_candidate_receipt",async()=>verifyV2Receipt({
  version:await cloudflare(base+"/workers/"+TARGET+"/versions/"+candidate+"?include=modules"),
  plan:versionPlan,candidate}));
 if(JSON.stringify(await cf.traffic())!==JSON.stringify(active))throw Error("fresh_inquiry_active_version_changed");
 const result=await phase("execute_with_recovery_checkpoint",()=>recovery.execute({runId,candidate:{candidate,checksum,flags,restoreVersion:DISABLED_ACTIVE},
  operation:mode=>{
   report({phase:"privacy_settings_applied",status:"passed",mode:mode==="explicit_disabled_flags"
    ?"explicit_disabled_flags":"omitted_after_acknowledged_patch"});
   const ops=cf.operations({candidate,checksum,flags,guest,ratePlanId:quote.ratePlanId,
    inquiryToken,runtimeTransport:transport,privacyTransition:mode,mode:"inquiry"});
   return staged.runFreshInquirySequence({
   head,receipt,bundle,checksum,start,cutoff,guest,runId,token:inquiryToken,transport,clock,phase,
   async preflight(){
    const current=await cf.traffic();
    await phase("verify_rollback_baseline",()=>cf.verifyRestore());
    await phase("verify_paired_worker_privacy",()=>cf.verifyPrivacy(mode));
    const record=await phase("recheck_booking_and_audit",()=>cf.readback({ratePlanId:quote.ratePlanId,guest}));
    return {activeVersion:current.version,recoveryVersion:BASELINE_VERSION,attemptCount:0,record};
   },
   waitForStart:async()=>{},
   deploy:()=>phase("activate_and_verify_worker",ops.deploy),
   verifyBeforeInvocation:()=>phase("verify_active_runtime_and_privacy",ops.verifyBeforeInvocation),
   verifyAudit:async approval=>{
    const db=cf.binding();
    const record=await db.prepare("SELECT * FROM booking_requests WHERE request_id=?").bind(requestId).first();
    const attempts=(await db.prepare("SELECT attempt_id,request_id,claim_token,outcome,guesty_reference,completed_at FROM guesty_inquiry_sync_attempts WHERE request_id=?")
      .bind(requestId).all()).results;
    const audit=attempts[0];
    return attempts.length===1&&record.request_id===requestId&&
     record.guesty_quote_id===quote.quoteId&&record.quote_total_cents===quote.totalCents&&record.quote_currency==="CAD"&&
     record.request_status==="received"&&record.guesty_sync_status==="processing"&&
     record.guesty_sync_attempt_count===1&&record.guesty_sync_claim_token===approval.claimToken&&record.guesty_reference===null&&
     audit.request_id===requestId&&audit.attempt_id===approval.attemptId&&
     audit.claim_token===approval.claimToken&&audit.outcome==="manual_review"&&
     /^[a-f0-9]{24}$/i.test(audit.guesty_reference??"")&&!!audit.completed_at;
   },
   restore:()=>phase("restore_original_worker",ops.restore),
   verifyDisabled:()=>phase("verify_original_worker_disabled",ops.verifyDisabled)
   });
  }
 }));
 return {candidate,quoteId:quote.quoteId,...result,restored:true};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const head=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
 try{console.log(JSON.stringify(await executeFreshControlledInquiry({env:process.env,head,transport:fetch,report:event=>console.log(JSON.stringify(event))})));}catch(error){
  console.error(freshInquiryFailureCode(error));
  process.exitCode=1;
 }
}
