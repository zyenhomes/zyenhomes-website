// Deployment/recovery preparation only: GET-only remote verification; no mutation transport.
import {createHash} from "node:crypto";
import {BUILD_SHA,START,CUTOFF,ENTRY,verifyUploadedVersion} from "./controlled-activation-version-only.mjs";
import {SECRET_SOURCE} from "./controlled-activation-artifact.mjs";
import {DISABLED_ACTIVE} from "./controlled-activation-release-plan.mjs";
import {TARGET,DB,FLAGS,BASELINE_VERSION} from "./nonblocking-upload-preflight.mjs";
import {readMetadata} from "./controlled-activation-metadata.mjs";
import {APPROVED_QUOTE} from "./controlled-booking-identity.mjs";
import {openControlledBookingStore} from "./controlled-booking-record.mjs";
export const PRIOR_CANDIDATE="69a0ec03-001f-47ef-b27d-a7cbc33ef20e";
// Verified exact remote executable and bindings in upload run 46516491118.
export const CANDIDATE="d01aa5a2-3749-4485-a7a8-787b0da152dd";
export const RESTORE=DISABLED_ACTIVE;
const RECOVERY_SHA="41709ac99d346c2b02c04c2ade3a06858cd43a35a11fea40815e867ced41789c";
export function deploymentPlan({now=Date.now(),active,attemptCount}={}){
 if(!/^[a-f0-9-]{36}$/i.test(CANDIDATE)||!Number.isFinite(now)||now<Date.parse(START)||now+240000>=Date.parse(CUTOFF)||active!==RESTORE||attemptCount!==0)throw Error("deployment_window_or_state_invalid");
 return Object.freeze({worker:TARGET,candidate:CANDIDATE,restore:RESTORE,percentage:100,sha256:BUILD_SHA,start:START,cutoff:CUTOFF,authorized:false});
}
export function restorePlan({active}={}){
 if(active!==CANDIDATE&&active!==RESTORE)throw Error("unexpected_active_version");
 return Object.freeze({worker:TARGET,version:RESTORE,percentage:100,alreadyRestored:active===RESTORE,authorized:false});
}
export function verifyRecovery(version,id){
 const b=version?.resources?.bindings;
 if(version?.id!==id||!Array.isArray(b)||new Set(b.map(x=>x.name)).size!==b.length||b.some(x=>!["d1","plain_text","secret_text"].includes(x.type))||b.filter(x=>x.type==="d1").length!==1||!b.some(x=>x.type==="d1"&&x.name==="ISOLATED_BOOKING_DB"&&x.id===DB)||Object.entries(FLAGS).some(([name,val])=>!b.some(x=>x.name===name&&x.type==="plain_text"&&x.text===val)))throw Error("unsafe_recovery:"+id);
}
export async function inspectDeployment({account,token,guest,transport,report=console.log,now=Date.now(),expectedActive=RESTORE}={}){
 if(![RESTORE,CANDIDATE].includes(expectedActive))throw Error("invalid_expected_active");
 if(!/^[a-f0-9]{32}$/i.test(account??"")||!token||typeof transport!=="function")throw Error("missing_read_dependencies");
 const base="https://api.cloudflare.com/client/v4/accounts/"+account,root=base+"/workers/scripts/"+TARGET,versions=base+"/workers/workers/"+TARGET+"/versions";
 const get=(url,label)=>readMetadata({url,label,token,transport,report});
 async function traffic(){const d=await get(root+"/deployments","active-traffic"),rows=Array.isArray(d)?d:d.deployments;const latest=[...rows].sort((a,b)=>Date.parse(b.created_on)-Date.parse(a.created_on))[0];if(!latest?.id||latest.versions?.length!==1||latest.versions[0].percentage!==100)throw Error("traffic_not_exact");return {id:latest.id,version:latest.versions[0].version_id};}
 const before=await traffic();if(before.version!==expectedActive)throw Error("expected_worker_not_active");
 const db=await get(base+"/d1/database/"+DB,"isolated-database");if(db.uuid!==DB||db.name!=="zyenhomes-booking-test")throw Error("database_mismatch");
 for(const id of [RESTORE,BASELINE_VERSION])verifyRecovery(await get(root+"/versions/"+id,"recovery-"+id),id);
 const recovery=await get(versions+"/"+RESTORE+"?include=modules","recovery-code");
 if(recovery.id!==RESTORE||recovery.main_module!==ENTRY||recovery.modules?.length!==1||recovery.modules[0].name!==ENTRY||typeof recovery.modules[0].content_base64!=="string"||createHash("sha256").update(Buffer.from(recovery.modules[0].content_base64,"base64")).digest("hex")!==RECOVERY_SHA)throw Error("recovery_code_mismatch");
 const source=await get(root+"/versions/"+SECRET_SOURCE,"secret-source");
 const candidate=await get(versions+"/"+CANDIDATE+"?include=modules","candidate-code");
 verifyUploadedVersion({version:candidate,candidate:CANDIDATE,secretSource:{version:source.id,activeVersion:RESTORE,traffic:100,bindings:source.resources?.bindings},activeVersion:RESTORE,traffic:100});
 // D1 query API uses POST for SELECT/PRAGMA only; reject all other SQL.
 const store=await openControlledBookingStore({account,token,transport:async(url,options)=>{if(options.method==="POST"){const sql=JSON.parse(options.body).sql;if(typeof sql!=="string"||!/^(SELECT|PRAGMA)\b/i.test(sql.trim())||sql.includes(";"))throw Error("read_only_sql_required");}else if(options.method!=="GET")throw Error("read_only_method_required");return transport(url,options);}});
 await store.readPreparedRecord({approvedQuoteId:APPROVED_QUOTE.quoteId,expectedAudit:APPROVED_QUOTE,guest});
 const audit=await store.inspectInquiryAudit();if(audit.syncStatus!=="pending"||audit.attemptCount!==0||audit.audit.length!==0)throw Error("inquiry_already_attempted");
 const after=await traffic();if(JSON.stringify(before)!==JSON.stringify(after))throw Error("traffic_changed");
 report("PASS: exact uploaded code and binding metadata, both disabled recoveries, pending record and zero attempts");
 return {candidate:CANDIDATE,restore:RESTORE,start:START,cutoff:CUTOFF,active:before.version,deploymentId:before.id,record:undefined,windowExpired:now>=Date.parse(CUTOFF),deploymentAuthorized:false};
}
