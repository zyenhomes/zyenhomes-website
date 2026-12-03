// Protected workflow entry point. The exact-head command is required before any request.
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {VERIFIED_FRESH_QUOTE as quote} from "./controlled-booking-identity.mjs";
import {CONTROLLED_REQUEST_ID} from "./controlled-booking-record.mjs";
import {BASELINE_VERSION,TARGET} from "./nonblocking-upload-preflight.mjs";
import {DISABLED_ACTIVE,planFreshRestrictedRelease} from "./controlled-activation-release-plan.mjs";
import {SECRET_SOURCE} from "./controlled-activation-artifact.mjs";
import {makeCloudflareFreshInquiry} from "./v2-concrete-transports.mjs";
import {planFreshInquiryVersion,verifyV2Receipt} from "./v2-version-artifact.mjs";
import {createGithubPrivacyStore} from "./isolated-privacy-github-store.mjs";
import {createIsolatedPrivacySettings} from "./isolated-privacy-settings.mjs";
import {createFreshInquiryRecovery} from "./fresh-inquiry-recovery.mjs";
import {verifyRunnerPrivacy} from "./v2-handoff-privacy.mjs";

const repository="zyenhomes/zyenhomes-website";
const branch="refs/heads/fast-track/nonblocking-inquiry";

export function authorizeFreshControlledInquiry({env,head,now=Date.now()}={}){
 const [command,sha,quoteId,checksum,start,cutoff,...extra]=(env?.APPROVAL??"").split(" ");
 if(command!=="RUN_ONE_FRESH_CONTROLLED_INQUIRY"||sha!==head||quoteId!==quote.quoteId||
    extra.length||!/^[a-f0-9]{40}$/.test(head??"")||!/^[a-f0-9]{64}$/.test(checksum??"")||
    env.GITHUB_SHA!==head||env.GITHUB_REPOSITORY!==repository||env.GITHUB_REF!==branch||
    env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_RUN_ATTEMPT!=="1"||
    !/^[1-9][0-9]{0,19}$/.test(env.GITHUB_RUN_ID??""))
  throw Error("fresh_inquiry_workflow_approval_invalid");
 const plan=planFreshRestrictedRelease({start,cutoff,now,quoteId,ratePlanId:quote.ratePlanId,
  totalCents:quote.totalCents,sourceCommit:head,activeVersion:DISABLED_ACTIVE,
  recoveryVersion:BASELINE_VERSION,attemptCount:0});
 return {checksum,start,cutoff,plan};
}

export async function executeFreshControlledInquiry({
 env,head,transport,clock=Date.now,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
}={}){
 const {checksum,start,cutoff,plan}=authorizeFreshControlledInquiry({env,head,now:clock()});
 verifyRunnerPrivacy(env);
 const {GITHUB_TOKEN:gitToken,GITHUB_RUN_ID:runId,CLOUDFLARE_ACCOUNT_ID:account,
  CLOUDFLARE_ISOLATED_UPLOAD_TOKEN:token,ISOLATED_PRIVACY_RECOVERY_KEY:key,
  GUESTY_CONTROLLED_INQUIRY_ACCESS_TOKEN:inquiryToken,FRESH_INQUIRY_BUILD_DIR:dir}=env;
 const guest={email:env.CONTROLLED_TEST_EMAIL,phone:env.CONTROLLED_TEST_PHONE};
 if(!gitToken||!token||!dir||typeof transport!=="function"||
    !/^[A-Za-z0-9_-]{48,256}$/.test(inquiryToken??""))
  throw Error("fresh_inquiry_workflow_dependencies_missing");
 const receipt=JSON.parse(readFileSync(join(dir,"build-receipt.json"),"utf8"));
 const bundle=readFileSync(join(dir,"bundle","guesty-nonblocking-isolated-worker-candidate.js"));
 const staged=await import(pathToFileURL(join(dir,"source","scripts","run-fresh-inquiry-sequence.mjs")));
 staged.verifyFreshInquiryBuild({head,receipt,bundle,checksum});

 const authenticate=secret=>(url,options)=>transport(url,{
  ...options,headers:{...options.headers,Authorization:"Bearer "+secret,Accept:"application/json"}
 });
 const cfRequest=authenticate(token),gitRequest=authenticate(gitToken);
 const cf=makeCloudflareFreshInquiry({account,token,transport,clock});
 const store=createGithubPrivacyStore({request:gitRequest,baseSha:head,accountId:account,
  key:key?.trim().toLowerCase()});
 const settings=createIsolatedPrivacySettings({accountId:account,request:cfRequest});
 const recovery=createFreshInquiryRecovery({accountId:account,store,settings,operations:{
  recover:candidate=>cf.recover({...candidate,runtimeTransport:transport})
 }});
 if(await store.load()!==null)throw Error("fresh_inquiry_checkpoint_pending");
 const active=await cf.traffic();
 if(active.version!==DISABLED_ACTIVE)throw Error("fresh_inquiry_active_version_invalid");
 await cf.verifyRestore();
 await cf.readback({ratePlanId:quote.ratePlanId,guest});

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
 const ref="refs/tags/isolated-fresh-inquiry-"+quote.quoteId;
 const claim=await gitRequest("https://api.github.com/repos/"+repository+"/git/refs",{
  method:"POST",redirect:"error",signal:AbortSignal.timeout(15000),
  headers:{"Content-Type":"application/json"},body:JSON.stringify({ref,sha:head})
 });
 if(claim.status!==201)throw Error("fresh_inquiry_claim_unverified_do_not_retry");
 const claimed=await claim.json();
 if(claimed.ref!==ref||claimed.object?.sha!==head)throw Error("fresh_inquiry_claim_unverified_do_not_retry");
 const candidate=(await cloudflare(versionPlan.url,versionPlan.body)).id;
 if(!/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(candidate??""))
  throw Error("fresh_inquiry_candidate_unverified");
 verifyV2Receipt({version:await cloudflare(base+"/workers/"+TARGET+"/versions/"+candidate+"?include=modules"),
  plan:versionPlan,candidate});
 if(JSON.stringify(await cf.traffic())!==JSON.stringify(active))throw Error("fresh_inquiry_active_version_changed");
 const ops=cf.operations({candidate,checksum,flags,guest,ratePlanId:quote.ratePlanId,
  inquiryToken,runtimeTransport:transport,mode:"inquiry"});
 const result=await recovery.execute({runId,candidate:{candidate,checksum,flags,restoreVersion:DISABLED_ACTIVE},
  operation:()=>staged.runFreshInquirySequence({
   head,receipt,bundle,checksum,start,cutoff,guest,runId,token:inquiryToken,transport,clock,
   async preflight(){
    const current=await cf.traffic();
    await cf.verifyRestore();
    await cf.verifyPrivacy();
    const record=await cf.readback({ratePlanId:quote.ratePlanId,guest});
    return {activeVersion:current.version,recoveryVersion:BASELINE_VERSION,attemptCount:0,record};
   },
   async waitForStart(){
    const wait=Date.parse(start)-clock();
    if(wait>60000)throw Error("fresh_inquiry_start_not_ready");
    if(wait>0)await sleep(wait+50);
   },
   deploy:ops.deploy,verifyBeforeInvocation:ops.verifyBeforeInvocation,
   verifyAudit:async approval=>{
    const db=cf.binding();
    const record=await db.prepare("SELECT * FROM booking_requests WHERE request_id=?").bind(CONTROLLED_REQUEST_ID).first();
    const attempts=(await db.prepare("SELECT attempt_id,request_id,claim_token,outcome,guesty_reference,completed_at FROM guesty_inquiry_sync_attempts WHERE request_id=?")
      .bind(CONTROLLED_REQUEST_ID).all()).results;
    const audit=attempts[0];
    return attempts.length===1&&record.request_id===CONTROLLED_REQUEST_ID&&
     record.guesty_quote_id===quote.quoteId&&record.quote_total_cents===quote.totalCents&&record.quote_currency==="CAD"&&
     record.request_status==="received"&&record.guesty_sync_status==="processing"&&
     record.guesty_sync_attempt_count===1&&record.guesty_sync_claim_token===approval.claimToken&&record.guesty_reference===null&&
     audit.request_id===CONTROLLED_REQUEST_ID&&audit.attempt_id===approval.attemptId&&
     audit.claim_token===approval.claimToken&&audit.outcome==="manual_review"&&
     /^[a-f0-9]{24}$/i.test(audit.guesty_reference??"")&&!!audit.completed_at;
   },
   restore:ops.restore,verifyDisabled:ops.verifyDisabled
  })
 });
 return {candidate,quoteId:quote.quoteId,...result,restored:true};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const head=execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim();
 try{console.log(JSON.stringify(await executeFreshControlledInquiry({env:process.env,head,transport:fetch})));}catch(error){
  console.error(/^(?:fresh_inquiry_[a-z_]+|V2_RESTORE_NOT_VERIFIED_EMERGENCY_REQUIRED|isolated_privacy_[a-z_]+)$/.test(error?.message)
   ?error.message:"fresh_inquiry_workflow_failed");
  process.exitCode=1;
 }
}
