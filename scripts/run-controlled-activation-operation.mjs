// Separately approved operations. Workflow gates remain disabled in this revision.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {createHash} from "node:crypto";
import {inspectDeployment,deploymentPlan,restorePlan,verifyRecovery,CANDIDATE,RESTORE} from "./controlled-activation-deployment.mjs";
import {BUILD_SHA,START,CUTOFF,ENTRY} from "./controlled-activation-version-only.mjs";
import {TARGET,DB} from "./nonblocking-upload-preflight.mjs";
import {readMetadata} from "./controlled-activation-metadata.mjs";
import {APPROVED_QUOTE} from "./controlled-booking-identity.mjs";
import {openControlledBookingStore} from "./controlled-booking-record.mjs";
import {buildControlledApproval,invokeControlledInquiry} from "./controlled-inquiry-invocation.mjs";
const RESTORE_SHA="41709ac99d346c2b02c04c2ade3a06858cd43a35a11fea40815e867ced41789c";
const rootUrl="https://zyenhomes-guesty-auth-test-isolated2.brendan-nguyen-90f.workers.dev";
export function authorizeOperation(env,head,operation,now=Date.now()){
 const commands={deploy:"DEPLOY_ONE_RESTRICTED_ACTIVATION",inquiry:"EXECUTE_ONE_CONTROLLED_INQUIRY",restore:"RESTORE_EXACT_DISABLED_WORKER"};
 if(!/^[a-f0-9-]{36}$/i.test(CANDIDATE)||!Object.hasOwn(commands,operation)||!Number.isFinite(now)||!/^[a-f0-9]{40}$/.test(head??"")||env.GITHUB_SHA!==head||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||env.GITHUB_RUN_ATTEMPT!=="1"||env.APPROVAL!==commands[operation]+" "+head+" "+CANDIDATE+" "+BUILD_SHA)throw Error("explicit_operation_approval_required");
 if(operation!=="restore"&&(now<Date.parse(START)||now+240000>=Date.parse(CUTOFF)))throw Error("activation_window_unavailable");
}
export async function changeTrafficOnce({url,token,target,transport}){
 if(!/^[a-f0-9-]{36}$/i.test(target??"")||![CANDIDATE,RESTORE].includes(target)||!/^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/[a-f0-9]{32}\/workers\/scripts\/zyenhomes-guesty-auth-test-isolated2\/deployments$/i.test(url)||!token||typeof transport!=="function")throw Error("unsafe_deployment_request");
 try{
 const r=await transport(url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(20000),headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",Accept:"application/json"},body:JSON.stringify({strategy:"percentage",versions:[{version_id:target,percentage:100}]})});
 if(!r.ok)throw Error("deployment_http_"+r.status);
 const j=await r.json();if(j.success!==true||!j.result?.id)throw Error("deployment_response_uncertain");
 return j.result.id;
 }catch{throw Error("TRAFFIC_CHANGE_UNCERTAIN_DO_NOT_RETRY_VERIFY_ACTIVE_VERSION");}
}
export async function runOperation({operation,env,head,account,token,guest,transport,now=Date.now,report=console.log}){
 authorizeOperation(env,head,operation,now());
 if(!/^[a-f0-9]{32}$/i.test(account??"")||!token||typeof transport!=="function")throw Error("missing_credentials");
 const base="https://api.cloudflare.com/client/v4/accounts/"+account,root=base+"/workers/scripts/"+TARGET,versions=base+"/workers/workers/"+TARGET+"/versions";
 const get=(url,label)=>readMetadata({url,label,token,transport,report});
 async function traffic(){
 const d=await get(root+"/deployments","traffic"),rows=Array.isArray(d)?d:d.deployments;
 const latest=[...rows].sort((a,b)=>Date.parse(b.created_on)-Date.parse(a.created_on))[0];
 if(!latest?.id||latest.versions?.length!==1||latest.versions[0].percentage!==100)throw Error("unexpected_traffic");
 return {id:latest.id,version:latest.versions[0].version_id};
 }
 async function smokeDisabled(){
 const r=await transport(rootUrl+"/",{method:"GET",redirect:"error",signal:AbortSignal.timeout(10000)});
 const j=await r.json();if(r.status!==200||j.mode!=="isolated_candidate"||j.liveWritesEnabled!==false||j.databaseWritesEnabled!==false)throw Error("disabled_runtime_not_verified");
 const q=await transport(rootUrl+"/internal/inquiry-test",{method:"GET",redirect:"error",signal:AbortSignal.timeout(10000)});
 if(q.status!==403||(await q.json()).code!=="ISOLATED_WRITES_DISABLED")throw Error("disabled_route_not_verified");
 }
 const before=await traffic();
 if(operation==="restore"){
 const plan=restorePlan({active:before.version});
 verifyRecovery(await get(root+"/versions/"+RESTORE,"restore-bindings"),RESTORE);
 const v=await get(versions+"/"+RESTORE+"?include=modules","restore-code");
 if(v.id!==RESTORE||v.main_module!==ENTRY||v.modules?.length!==1||v.modules[0].name!==ENTRY||typeof v.modules[0].content_base64!=="string"||createHash("sha256").update(Buffer.from(v.modules[0].content_base64,"base64")).digest("hex")!==RESTORE_SHA)throw Error("restore_code_mismatch");
 if(JSON.stringify(await traffic())!==JSON.stringify(before))throw Error("traffic_changed");
 if(!plan.alreadyRestored)await changeTrafficOnce({url:root+"/deployments",token,target:RESTORE,transport});
 if((await traffic()).version!==RESTORE)throw Error("RESTORE_NOT_VERIFIED");
 await smokeDisabled();report("PASS: exact disabled recovery active at 100%; no inquiry retry");return;
 }
 const expectedActive=operation==="deploy"?RESTORE:CANDIDATE;
 if(before.version!==expectedActive)throw Error("unexpected_active_version");
 await inspectDeployment({account,token,guest,transport,report,now:now(),expectedActive});
 authorizeOperation(env,head,operation,now());
 if(JSON.stringify(await traffic())!==JSON.stringify(before))throw Error("traffic_changed");
 if(operation==="deploy"){
 deploymentPlan({now:now(),active:before.version,attemptCount:0});
 await changeTrafficOnce({url:root+"/deployments",token,target:CANDIDATE,transport});
 if((await traffic()).version!==CANDIDATE)throw Error("DEPLOYMENT_NOT_VERIFIED_RESTORE_REQUIRED");
 report("PASS: exact restricted version at 100%; separate inquiry approval required");return;
 }
 // Only read-only D1 checks before the single authenticated Worker invocation.
 const store=await openControlledBookingStore({account,token,transport:async(url,options)=>{if(options.method==="POST"){const sql=JSON.parse(options.body).sql;if(typeof sql!=="string"||!/^(SELECT|PRAGMA)\b/i.test(sql.trim())||sql.includes(";"))throw Error("read_only_sql_required");}else if(options.method!=="GET")throw Error("read_only_method_required");return transport(url,options);}});
 const record=await store.readPreparedRecord({approvedQuoteId:APPROVED_QUOTE.quoteId,expectedAudit:APPROVED_QUOTE,guest});
 const audit=await store.inspectInquiryAudit();if(audit.syncStatus!=="pending"||audit.attemptCount!==0||audit.audit.length!==0)throw Error("inquiry_already_attempted");
 authorizeOperation(env,head,operation,now());
 if(JSON.stringify(await traffic())!==JSON.stringify(before))throw Error("traffic_changed");
 const approval=buildControlledApproval({record,expectedQuoteId:APPROVED_QUOTE.quoteId,expectedRatePlanId:APPROVED_QUOTE.ratePlanId,expectedTotalCents:APPROVED_QUOTE.totalCents,guest,runId:env.GITHUB_RUN_ID,deadline:CUTOFF,now:now()});
 const result=await invokeControlledInquiry({approval,token:env.CONTROLLED_INQUIRY_TOKEN,transport,deadline:CUTOFF,now});
 report("PASS: controlled inquiry returned reconciled manual review; restore disabled Worker next");return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 const env=process.env;
 await runOperation({operation:process.argv[2],env,head:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),account:env.CLOUDFLARE_ACCOUNT_ID,token:env.CLOUDFLARE_API_TOKEN,guest:{email:env.CONTROLLED_TEST_EMAIL,phone:env.CONTROLLED_TEST_PHONE},transport:fetch});
}
