// One approved version-only request, using the prior remote executable bytes.
import {execFileSync} from "node:child_process";
import {pathToFileURL} from "node:url";
import {prepareNextVersion,PRIOR} from "./controlled-next-window.mjs";
import {BUILD_SHA,START,TAG,verifyUploadedVersion} from "./controlled-activation-version-only.mjs";
import {SECRET_SOURCE} from "./controlled-activation-artifact.mjs";
import {RESTORE,verifyRecovery} from "./controlled-activation-deployment.mjs";
import {TARGET,DB,BASELINE_VERSION} from "./nonblocking-upload-preflight.mjs";
import {readMetadata} from "./controlled-activation-metadata.mjs";
import {APPROVED_QUOTE} from "./controlled-booking-identity.mjs";
import {openControlledBookingStore} from "./controlled-booking-record.mjs";
export function authorizeNextUpload(env,head,now=Date.now()){
 if(!/^[a-f0-9]{40}$/.test(head??"")||env.GITHUB_SHA!==head||env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_RUN_ATTEMPT!=="1"||env.APPROVAL!=="UPLOAD_ONE_NEXT_WINDOW "+head+" "+BUILD_SHA||!Number.isFinite(now)||now>=Date.parse(START))throw Error("next_upload_approval_invalid");
}
export async function uploadNext({env,head,account,token,guest,transport,now=Date.now,report=console.log}){
 authorizeNextUpload(env,head,now());
 if(!/^[a-f0-9]{32}$/i.test(account??"")||!token||typeof transport!=="function")throw Error("missing_credentials");
 const base="https://api.cloudflare.com/client/v4/accounts/"+account,root=base+"/workers/scripts/"+TARGET,versions=base+"/workers/workers/"+TARGET+"/versions";
 const get=(url,label)=>readMetadata({url,label,token,transport,report});
 async function traffic(){const d=await get(root+"/deployments","traffic"),rows=Array.isArray(d)?d:d.deployments;const latest=[...rows].sort((a,b)=>Date.parse(b.created_on)-Date.parse(a.created_on))[0];if(!latest?.id||latest.versions?.length!==1||latest.versions[0].version_id!==RESTORE||latest.versions[0].percentage!==100)throw Error("disabled_traffic_mismatch");return latest.id;}
 const before=await traffic();
 const db=await get(base+"/d1/database/"+DB,"isolated-database");if(db.uuid!==DB||db.name!=="zyenhomes-booking-test")throw Error("database_mismatch");
 for(const id of [RESTORE,BASELINE_VERSION])verifyRecovery(await get(root+"/versions/"+id,"recovery-"+id),id);
 const source=await get(root+"/versions/"+SECRET_SOURCE,"secret-source");
 const secretSource={version:source.id,activeVersion:RESTORE,traffic:100,bindings:source.resources?.bindings};
 const prior=await get(versions+"/"+PRIOR+"?include=modules","prior-executable");
 async function latestOnly(){const rows=[];for(let page=1;page<=100;page++){const r=await get(versions+"?page="+page+"&per_page=100","versions-"+page);if(!Array.isArray(r)||r.length>100)throw Error("version_list_invalid");rows.push(...r);if(r.length<100)break;if(page===100)throw Error("version_list_limit");}if(!rows.length||new Set(rows.map(r=>r.id)).size!==rows.length||rows.some(r=>!Number.isInteger(r.number)||r.annotations?.["workers/tag"]===TAG)||[...rows].sort((a,b)=>b.number-a.number)[0].id!==PRIOR)throw Error("new_version_already_exists_or_latest_changed_do_not_retry");}
 await latestOnly();
 const store=await openControlledBookingStore({account,token,transport:async(url,o)=>{if(o.method==="POST"){const sql=JSON.parse(o.body).sql;if(typeof sql!=="string"||!/^(SELECT|PRAGMA)\b/i.test(sql.trim())||sql.includes(";"))throw Error("read_only_sql_required");}else if(o.method!=="GET")throw Error("read_only_method_required");return transport(url,o);}});
 await store.readPreparedRecord({approvedQuoteId:APPROVED_QUOTE.quoteId,expectedAudit:APPROVED_QUOTE,guest});
 const audit=await store.inspectInquiryAudit();if(audit.syncStatus!=="pending"||audit.attemptCount!==0||audit.audit.length!==0)throw Error("inquiry_already_attempted");
 const request=prepareNextVersion({account,prior,secretSource,active:RESTORE,attemptCount:0,now:now()});
 await latestOnly();if(await traffic()!==before)throw Error("traffic_changed");
 authorizeNextUpload(env,head,now());
 let candidate;
 try{const r=await transport(request.url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(30000),headers:{Authorization:"Bearer "+token,Accept:"application/json","Content-Type":"application/json"},body:JSON.stringify(request.body)});if(!r.ok)throw Error("upload_http_"+r.status);const j=await r.json();if(j.success!==true||!/^[a-f0-9-]{36}$/i.test(j.result?.id??"")||j.result.id===PRIOR)throw Error("upload_response_invalid");candidate=j.result.id;}catch{throw Error("UPLOAD_UNCERTAIN_DO_NOT_RETRY_VERIFY_VERSIONS");}
 report("Created new undeployed candidate: "+candidate);
 const v=await get(versions+"/"+candidate+"?include=modules","new-executable");
 if(await traffic()!==before)throw Error("traffic_changed_do_not_retry");
 const result=verifyUploadedVersion({version:v,candidate,secretSource,activeVersion:RESTORE,traffic:100});
 report("PASS: exact reused executable, new fixed window, inherited binding names/types, disabled traffic unchanged");report(JSON.stringify(result));return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){const env=process.env;await uploadNext({env,head:execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim(),account:env.CLOUDFLARE_ACCOUNT_ID,token:env.CLOUDFLARE_API_TOKEN,guest:{email:env.CONTROLLED_TEST_EMAIL,phone:env.CONTROLLED_TEST_PHONE},transport:fetch});}
