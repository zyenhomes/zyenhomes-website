// One explicitly approved version-only creation. Never deploy or invoke Guesty.
import {execFileSync} from "node:child_process";
import {readFileSync} from "node:fs";
import {BUILD_SHA,START,ENTRY,TAG,planVersionOnly,verifyUploadedVersion} from "./controlled-activation-version-only.mjs";
import {SECRET_SOURCE} from "./controlled-activation-artifact.mjs";
import {DISABLED_ACTIVE} from "./controlled-activation-release-plan.mjs";
import {TARGET,DB,FLAGS,BASELINE_VERSION} from "./nonblocking-upload-preflight.mjs";
import {APPROVED_QUOTE} from "./controlled-booking-identity.mjs";
import {openControlledBookingStore} from "./controlled-booking-record.mjs";
import {pathToFileURL} from "node:url";
import {readMetadata} from "./controlled-activation-metadata.mjs";
export function authorizeUpload(env,head,now=Date.now()){
 if(!/^[a-f0-9]{40}$/.test(head??"")||env.GITHUB_SHA!==head||env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_RUN_ATTEMPT!=="1"||env.APPROVAL!=="UPLOAD_ONE_RESTRICTED_ACTIVATION_VERSION "+head+" "+BUILD_SHA||!Number.isFinite(now)||now>=Date.parse(START))throw Error("upload_approval_invalid");
}
export async function uploadOnce({account,token,bundle,transport,guest,now=Date.now,report=console.log}){
 if(!/^[a-f0-9]{32}$/i.test(account??"")||!token||typeof transport!=="function")throw Error("upload_credentials_missing");
 const base="https://api.cloudflare.com/client/v4/accounts/"+account;
 const root=base+"/workers/scripts/"+TARGET,versions=base+"/workers/workers/"+TARGET+"/versions";
 async function get(url,label){return readMetadata({url,label,token,transport,report});}
 async function traffic(){
  const d=await get(root+"/deployments","active-deployment"),rows=Array.isArray(d)?d:d.deployments;
  const latest=[...rows].sort((a,b)=>Date.parse(b.created_on)-Date.parse(a.created_on))[0];
  if(!latest?.id||latest.versions?.length!==1||latest.versions[0].version_id!==DISABLED_ACTIVE||latest.versions[0].percentage!==100)throw Error("disabled_traffic_mismatch");
  return latest.id;
 }
 const before=await traffic();
 const db=await get(base+"/d1/database/"+DB,"isolated-database");if(db.uuid!==DB||db.name!=="zyenhomes-booking-test")throw Error("database_mismatch");
 for(const id of [DISABLED_ACTIVE,BASELINE_VERSION]){
  const v=await get(root+"/versions/"+id,"disabled-recovery-"+id),b=v.resources?.bindings;
  if(v.id!==id||!Array.isArray(b)||b.filter(x=>x.type==="d1").length!==1||!b.some(x=>x.type==="d1"&&x.name==="ISOLATED_BOOKING_DB"&&x.id===DB)||Object.entries(FLAGS).some(([k,val])=>!b.some(x=>x.name===k&&x.type==="plain_text"&&x.text===val)))throw Error("recovery_mismatch");
 }
 const source=await get(root+"/versions/"+SECRET_SOURCE,"secret-source");
 const secretSource={version:source.id,activeVersion:DISABLED_ACTIVE,traffic:100,bindings:source.resources?.bindings};
 const request=planVersionOnly({account,bundle,secretSource,now:now()});
 // Entire bounded listing, not just first page. Fail closed on unexpected pagination or any newer version.
 const rows=[];
 for(let page=1;page<=100;page++){
  const r=await get(versions+"?page="+page+"&per_page=100","version-list-page-"+page);
  if(!Array.isArray(r)||r.length>100)throw Error("version_list_shape_invalid");
  rows.push(...r);if(r.length<100)break;if(page===100)throw Error("version_list_limit");
 }
 if(!rows.length||new Set(rows.map(r=>r.id)).size!==rows.length||rows.some(r=>!Number.isInteger(r.number)||r.annotations?.["workers/tag"]===TAG))throw Error("version_already_exists_or_listing_uncertain_do_not_retry");
 const latest=[...rows].sort((a,b)=>b.number-a.number)[0];
 if(latest.id!=="d01aa5a2-3749-4485-a7a8-787b0da152dd")throw Error("latest_version_changed_do_not_retry");
 const store=await openControlledBookingStore({account,token,transport:async(url,o)=>{if(o.method==="POST"){const sql=JSON.parse(o.body).sql;if(typeof sql!=="string"||!/^(SELECT|PRAGMA)\b/i.test(sql.trim())||sql.includes(";"))throw Error("read_only_sql_required");}else if(o.method!=="GET")throw Error("read_only_method_required");return transport(url,o);}});
 await store.readPreparedRecord({approvedQuoteId:APPROVED_QUOTE.quoteId,expectedAudit:APPROVED_QUOTE,guest});
 const audit=await store.inspectInquiryAudit();
 if(audit.syncStatus!=="pending"||audit.attemptCount!==0||audit.audit.length!==0)throw Error("inquiry_already_attempted");
 if(await traffic()!==before||now()>=Date.parse(START))throw Error("pre_upload_state_changed");
 // Exactly one POST, no retries. Do not print request or response bodies.
 let candidate;
 try{
  const r=await transport(request.url,{method:"POST",redirect:"error",signal:AbortSignal.timeout(30000),headers:{Authorization:"Bearer "+token,Accept:"application/json","Content-Type":"application/json"},body:JSON.stringify(request.body)});
  if(!r.ok)throw Error("upload_http_"+r.status);
  const j=await r.json();if(j.success!==true||!/^[a-f0-9-]{36}$/i.test(j.result?.id??""))throw Error("upload_response_invalid");
  candidate=j.result.id;
 }catch(e){throw Error("UPLOAD_UNCERTAIN_DO_NOT_RETRY: "+(e.message.startsWith("upload_http_")?e.message:"inspect Cloudflare versions"));}
 report("Created candidate version (not deployment): "+candidate);
 const version=await get(versions+"/"+candidate+"?include=modules","uploaded-candidate-"+candidate);
 if(await traffic()!==before)throw Error("traffic_changed_stop_do_not_retry");
 const result=verifyUploadedVersion({version,candidate,secretSource,activeVersion:DISABLED_ACTIVE,traffic:100});
 report("PASS: exact remote executable SHA-256, inherited binding names/types, unchanged disabled deployment");
 report(JSON.stringify(result));return result;
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 authorizeUpload(process.env,execFileSync("git",["rev-parse","HEAD"],{encoding:"utf8"}).trim());
 await uploadOnce({account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN,bundle:readFileSync(process.env.RUNNER_TEMP+"/activation-bundle/"+ENTRY),transport:fetch,guest:{email:process.env.CONTROLLED_TEST_EMAIL,phone:process.env.CONTROLLED_TEST_PHONE}});
}
