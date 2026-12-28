import {verifyRegistrationRuntime} from "./v2-pinned-builds.mjs";
import {RULESET_PINS,verifyPinnedRuleset} from "./v2-ruleset-verification.mjs";
// Concrete transport adapters, invoked only by separately authorized orchestration.
// No implicit fetch; never retry a mutation. No production endpoint.
import {createHash} from "node:crypto";
import {DB,TARGET,BASELINE_VERSION,FLAGS} from "./nonblocking-upload-preflight.mjs";
import {DISABLED_ACTIVE} from "./controlled-activation-release-plan.mjs";
import {SECRET_SOURCE,verifySecretSource} from "./controlled-activation-artifact.mjs";
import {APPROVED_FRESH_PLATER_JAN13_QUOTE,APPROVED_PLATER_QUOTE,APPROVED_PLATER_JAN10_QUOTE,APPROVED_PLATER_JAN13_QUOTE,APPROVED_FRESH_PLATER_QUOTE,VERIFIED_FRESH_QUOTE} from "./controlled-booking-identity.mjs";
import {openControlledBookingStore} from "./controlled-booking-record.mjs";
import {verifyPairedInquiryPrivacy} from "./isolated-privacy-settings.mjs";
import {V2_ID} from "./v2-inquiry-identity.mjs";
import {COMPARISON_EVIDENCE as e,INSERT_V2_AUDIT,INSERT_V2_RECORD,V2_KEY,V2_REQUEST} from "./prepare-v2-quote-registration.mjs";
import {ASSERT_ONE} from "./v2-registration-adapter.mjs";
import {requestGuestyOpenApiToken,OPEN_API_TOKEN_ENDPOINT} from "../cloudflare/guesty-open-api-auth.js";
import {authFailure} from "../cloudflare/guesty-controlled-quote-read.js";
import {verifyV2RatePlan,verifyV2Readback} from "./prepare-v2-inquiry.mjs";
import {waitRuntime,requireStableInquiryRuntime} from "./controlled-runtime-probe.mjs";
const repo="zyenhomes/zyenhomes-website";
const rootUrl="https://zyenhomes-guesty-auth-test-isolated2.brendan-nguyen-90f.workers.dev";
const sha=b=>createHash("sha256").update(b).digest("hex");
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export const RESTORE_SHA="41709ac99d346c2b02c04c2ade3a06858cd43a35a11fea40815e867ced41789c";
export async function verifyProtectedTag({transport,token}){
 const get=async path=>{const r=await transport("https://api.github.com/repos/"+repo+path,{method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),headers:{Authorization:"Bearer "+token,Accept:"application/vnd.github+json"}});if(r?.status!==200)throw Error("v2_github_read_failed");return r.json()};
 const tag=await get("/git/ref/"+e.tag.slice(5));
 const rule=await get("/rulesets/28479403");
 if(tag.ref!==e.tag)throw Error("v2_source_tag_ref_invalid");
 if(tag.object?.sha!==e.sourceCommit)throw Error("v2_source_tag_commit_invalid");
 if(tag.object?.type!=="commit")throw Error("v2_source_tag_type_invalid");
 const protection=verifyPinnedRuleset(rule,RULESET_PINS.comparison);
 console.log("PASS: source ruleset revision verified; bypass visibility="+protection.bypassVisibility);
 return tag;
}
export function authorizeV2Read({env,head,now=Date.now()}){
 if(!/^[a-f0-9]{40}$/.test(head??"")||env?.GITHUB_SHA!==head||env.GITHUB_REPOSITORY!==repo||env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_RUN_ATTEMPT!=="1"||env.APPROVAL!=="VERIFY_ONE_V2_RATE_PLAN "+head+" "+e.quoteId||!Number.isFinite(now)||now+60000>=Date.parse(e.expiresAt))throw Error("v2_read_not_authorized");
}
export function makeV2ReadSession({env,head,transport,githubTransport,claim,clock=Date.now}){
 let used=false;
 return async()=>{
 authorizeV2Read({env,head,now:clock()});if(used)throw Error("v2_read_consumed");used=true;
 if(typeof claim!=="function")throw Error("v2_durable_claim_required");
 const tag=await verifyProtectedTag({transport:githubTransport,token:env.GITHUB_TOKEN});
 if(await claim()!==true)throw Error("v2_durable_claim_denied");
 let calls=0;
 const auth=await requestGuestyOpenApiToken({env:{...env,GUESTY_OPEN_API_AUTH_ENABLED:"true"},now:clock(),transport:async(url,o)=>{if(calls++!==0||url!==OPEN_API_TOKEN_ENDPOINT||o.method!=="POST")throw Error("v2_auth_denied");return transport(url,{...o,redirect:"error",signal:AbortSignal.timeout(15000)})}});
 if(!auth.ok)throw Error(authFailure(auth));
 if(clock()+60000>=auth.expiresAt)throw Error("v2_token_expired");
 const verified=await verifyV2RatePlan({token:auth.accessToken,tag,now:clock(),transport:async(url,o)=>{if(calls++!==1||o.method!=="GET")throw Error("v2_read_denied");return transport(url,o)}});
 return {verified,tag};
 };
}
export function makeCloudflareV2(options){
 return openCloudflareV2(options,false);
}
export function makeCloudflareFreshInquiry(options){
 return openCloudflareV2(options,true);
}
function openCloudflareV2({account,token,transport,clock=Date.now,plater=false},fresh){
 if(!/^[a-f0-9]{32}$/i.test(account??"")||!token||typeof transport!=="function")throw Error("v2_cf_config_invalid");
 const base="https://api.cloudflare.com/client/v4/accounts/"+account,worker=base+"/workers/scripts/"+TARGET,versions=base+"/workers/workers/"+TARGET+"/versions",database=base+"/d1/database/"+DB;
 async function request(url,method="GET",body){
 const r=await transport(url,{method,redirect:"error",signal:AbortSignal.timeout(20000),headers:{Authorization:"Bearer "+token,Accept:"application/json","Content-Type":"application/json"},...(body===undefined?{}:{body:JSON.stringify(body)})});
 if(!r?.ok){const operation=url===worker+"/deployments"?(method==="GET"?"deployment_read":"deployment_write"):url===database?"database_metadata":url===database+"/query"?"database_read":url.startsWith(versions+"/")?"version_content":"version_metadata";let codes=[];try{const j=await r.json();codes=(Array.isArray(j.errors)?j.errors:[]).map(x=>x.code).filter(x=>Number.isSafeInteger(x)).slice(0,5)}catch{}throw Error("v2_cf_http_failure:"+operation+":"+ (Number.isInteger(r?.status)?r.status:"unknown")+":"+codes.join(","));}const j=await r.json();if(j?.success!==true||!j.result)throw Error("v2_cf_result_invalid");return j.result;
 }
 async function traffic(){const d=await request(worker+"/deployments");const rows=Array.isArray(d)?d:d.deployments;const x=[...rows].sort((a,b)=>Date.parse(b.created_on)-Date.parse(a.created_on))[0];if(!x?.id||x.versions?.length!==1||x.versions[0].percentage!==100)throw Error("v2_traffic_invalid");return {id:x.id,version:x.versions[0].version_id}}
 async function metadata(){const m=await request(database);if(m.uuid!==DB||m.name!=="zyenhomes-booking-test")throw Error("v2_wrong_db");return m;}
 // REST array batch format must be verified against real D1 contract before activation.
 // No sequential fallback: if service rejects the array, fail closed.
 function binding({allowBatch=false}={}){
 if(allowBatch)throw Error("v2_rest_atomicity_unverified");
 const allowedRead=new Set(["SELECT * FROM controlled_quote_attempts WHERE test_key=?","SELECT * FROM booking_requests WHERE request_id=?","SELECT attempt_id FROM guesty_inquiry_sync_attempts WHERE request_id=?","SELECT attempt_id,request_id,claim_token,outcome,guesty_reference,completed_at FROM guesty_inquiry_sync_attempts WHERE request_id=?"]);
 const issued=new WeakSet();let used=false;
 function prepare(sql){if(!allowedRead.has(sql)&&![INSERT_V2_AUDIT,INSERT_V2_RECORD,ASSERT_ONE].includes(sql))throw Error("v2_sql_denied");const x={sql,params:[],bind(...p){this.params=p;return this},async all(){if(!allowedRead.has(sql))throw Error("v2_single_write_denied");const rows=await request(database+"/query","POST",{sql,params:this.params});if(rows?.length!==1||rows[0].success!==true||!Array.isArray(rows[0].results))throw Error("v2_read_invalid");return rows[0]},async first(){const r=await this.all();if(r.results.length!==1)throw Error("v2_read_count_invalid");return r.results[0]}};issued.add(x);return x;}
 return {prepare,async batch(){throw Error("v2_rest_atomicity_unverified");}};
 }
 async function readback({ratePlanId,guest}){
 if(fresh){
  if(ratePlanId!==(plater?APPROVED_FRESH_PLATER_JAN13_QUOTE:VERIFIED_FRESH_QUOTE).ratePlanId)throw Error("fresh_inquiry_rate_plan_invalid");
  const store=await openControlledBookingStore({account,token,transport:async(url,options)=>{
   if(options.method==="POST"){
    const sql=JSON.parse(options.body).sql;
    if(typeof sql!=="string"||!/^SELECT\s/i.test(sql)||sql.includes(";"))
     throw Error("fresh_inquiry_read_only_sql_required");
   }else if(options.method!=="GET")throw Error("fresh_inquiry_read_only_method_required");
   return transport(url,options);
  }});
  if(plater)return store.verifyFreshPlaterJan13PreparedInquiry({guest,now:clock()});
  const audit=await store.inspectInquiryAudit();
  if(audit.syncStatus!=="pending"||audit.attemptCount!==0||audit.audit.length!==0)
   throw Error("fresh_inquiry_attempt_exists");
  return store.readFreshPreparedRecord({guest,now:clock()});
 }
 await metadata();const db=binding();return verifyV2Readback({audit:await db.prepare("SELECT * FROM controlled_quote_attempts WHERE test_key=?").bind(V2_KEY).first(),record:await db.prepare("SELECT * FROM booking_requests WHERE request_id=?").bind(V2_REQUEST).first(),attempts:(await db.prepare("SELECT attempt_id FROM guesty_inquiry_sync_attempts WHERE request_id=?").bind(V2_REQUEST).all()).results,ratePlanId,guest,now:clock()});}
 async function checkRecovery(id){const v=await request(worker+"/versions/"+id);const b=v.resources?.bindings;if(v.id!==id||!Array.isArray(b)||b.filter(x=>x.type==="d1").length!==1||!b.some(x=>x.name==="ISOLATED_BOOKING_DB"&&x.id===DB)||Object.entries(FLAGS).some(([k,val])=>!b.some(x=>x.name===k&&x.type==="plain_text"&&x.text===val)))throw Error("v2_recovery_invalid");}
 async function verifyRestore(){await checkRecovery(DISABLED_ACTIVE);await checkRecovery(BASELINE_VERSION);const v=await request(versions+"/"+DISABLED_ACTIVE+"?include=modules");if(v.id!==DISABLED_ACTIVE||v.modules?.length!==1||sha(Buffer.from(v.modules[0].content_base64,"base64"))!==RESTORE_SHA)throw Error("v2_recovery_checksum_invalid");}
 async function verifyCandidate({candidate,checksum,flags,entry="guesty-nonblocking-isolated-worker-candidate.js"}){if(!uuid.test(candidate??"")||[DISABLED_ACTIVE,BASELINE_VERSION,SECRET_SOURCE].includes(candidate)||! /^[a-f0-9]{64}$/.test(checksum??"")||!(fresh?[VERIFIED_FRESH_QUOTE.quoteId,APPROVED_FRESH_PLATER_JAN13_QUOTE.quoteId,APPROVED_PLATER_JAN13_QUOTE.quoteId,APPROVED_PLATER_JAN10_QUOTE.quoteId,APPROVED_FRESH_PLATER_QUOTE.quoteId,APPROVED_PLATER_QUOTE.quoteId]:[e.quoteId]).includes(flags?.GUESTY_CONTROLLED_V2_QUOTE_ID))throw Error("v2_candidate_invalid");const v=await request(versions+"/"+candidate+"?include=modules");if(v.id!==candidate||v.main_module!==entry||v.modules?.length!==1||v.modules[0].name!==v.main_module||sha(Buffer.from(v.modules[0].content_base64,"base64"))!==checksum)throw Error("v2_candidate_checksum_invalid");const b=v.bindings;if(!Array.isArray(b)||new Set(b.map(x=>x.name)).size!==b.length||b.some(x=>!["d1","plain_text","secret_text"].includes(x.type))||b.filter(x=>x.type==="d1").length!==1||!b.some(x=>x.name==="ISOLATED_BOOKING_DB"&&x.id===DB)||Object.entries(flags).some(([k,val])=>!b.some(x=>x.name===k&&x.type==="plain_text"&&x.text===val))||!["GUESTY_OPEN_API_CLIENT_ID","GUESTY_OPEN_API_CLIENT_SECRET","GUESTY_CONTROLLED_INQUIRY_ACCESS_TOKEN"].every(k=>b.some(x=>x.name===k&&x.type==="secret_text")))throw Error("v2_candidate_bindings_invalid");return true;}
 async function setTraffic(target){const x=await request(worker+"/deployments","POST",{strategy:"percentage",versions:[{version_id:target,percentage:100}]});if(!x.id||(await traffic()).version!==target)throw Error("v2_traffic_uncertain_do_not_retry");}
 function operations({candidate,checksum,flags,guest,ratePlanId,inquiryToken,runtimeTransport,privacyTransition,mode="inquiry"}){
 let attempted=false,restored=false,stable=null;
 return {async deploy(){if(attempted)throw Error("v2_deploy_consumed");attempted=true;await verifyRestore();if(!["registration","inquiry"].includes(mode))throw Error("v2_mode_invalid");await verifyCandidate({candidate,checksum,flags,entry:mode==="registration"?"guesty-v2-registration-worker.js":"guesty-nonblocking-isolated-worker-candidate.js"});if(mode==="inquiry")await readback({ratePlanId,guest});else await metadata();if(fresh)await verifyPrivacy(privacyTransition);if((await traffic()).version!==DISABLED_ACTIVE||clock()<Date.parse(flags.GUESTY_CONTROLLED_EXECUTION_START)||clock()+240000>=Date.parse(flags.GUESTY_CONTROLLED_EXECUTION_DEADLINE))throw Error("v2_deploy_preflight_invalid");await setTraffic(candidate);if(mode==="inquiry"){const active=await traffic();if(active.version!==candidate)throw Error("v2_stability_deployment_changed");stable=await requireStableInquiryRuntime({root:rootUrl,transport:runtimeTransport,token:inquiryToken,traffic,candidate,deploymentId:active.id,clock,deadline:Date.parse(flags.GUESTY_CONTROLLED_EXECUTION_DEADLINE)-120000});}else await verifyRegistrationRuntime({transport:runtimeTransport,clock,deadline:Date.parse(flags.GUESTY_CONTROLLED_EXECUTION_DEADLINE)-120000});},async verifyBeforeInvocation(){if(mode!=="inquiry"||!stable||clock()-stable.verifiedAt>30000||clock()+120000>=Date.parse(flags.GUESTY_CONTROLLED_EXECUTION_DEADLINE))throw Error("v2_stability_receipt_invalid");const active=await traffic();if(active.version!==candidate||active.id!==stable.deploymentId)throw Error("v2_stability_deployment_changed");if(fresh)await verifyPrivacy(privacyTransition);return true;},async restore(){if(restored)throw Error("v2_restore_consumed");restored=true;await verifyRestore();const t=await traffic();if(t.version===candidate)await setTraffic(DISABLED_ACTIVE);else if(t.version!==DISABLED_ACTIVE)throw Error("v2_unexpected_traffic");},async verifyDisabled(){if((await traffic()).version!==DISABLED_ACTIVE)return false;await waitRuntime({root:rootUrl,mode:"isolated_candidate",transport:runtimeTransport,clock});return true}};
 }
 async function verifyPrivacy(transition){
  const [script,version]=await Promise.all([request(worker+"/script-settings"),request(worker+"/settings")]);
  return verifyPairedInquiryPrivacy(script,version,transition);
 }
 async function recover({candidate,checksum,flags,runtimeTransport}={}){
  const active=await traffic();
  if(active.version!==DISABLED_ACTIVE&&active.version!==candidate)
   throw Error("fresh_inquiry_recovery_traffic_conflict");
  if(active.version===candidate)await verifyCandidate({candidate,checksum,flags});
  const op=operations({candidate,checksum,flags,runtimeTransport});
  await op.restore();
  if(await op.verifyDisabled()!==true)throw Error("V2_RESTORE_NOT_VERIFIED_EMERGENCY_REQUIRED");
  return true;
 }
 return Object.freeze({metadata,binding,readback,traffic,verifyRestore,verifyCandidate,operations,
  ...(fresh?{verifyPrivacy,recover}:{})});
}
