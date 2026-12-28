import {INQUIRY_FAILURE_STAGES,INQUIRY_OUTCOME_REASONS} from "../cloudflare/guesty-nonblocking-contract.js";
import {V2_ID} from "./v2-inquiry-identity.mjs";
// No implicit fetch, no CLI, no deployment or secret mutation.
import {QUOTE_FAILURES} from "../cloudflare/guesty-controlled-quote-read.js";
import {DB,TARGET} from "./nonblocking-upload-preflight.mjs";
import {EXISTING_CANDIDATE} from "./verify-nonblocking-uploaded-version.mjs";
import {PLATER_JAN13_TEST_BOOKING,TEST_BOOKING} from "./controlled-guesty-quote.mjs";
import {CONTROLLED_REQUEST_ID,PLATER_JAN13_REQUEST_ID,PROPERTY_ID} from "./controlled-booking-record.mjs";
import {DISABLED_FLAGS,assertControlledApproval,assertControlledCutoff} from "../cloudflare/guesty-nonblocking-controlled-guard.js";
export const RECOVERY_VERSION="2bf8a5a4-256f-4a90-bfb7-ca287200f4ff";
export const ISOLATED_INQUIRY_URL="https://zyenhomes-guesty-auth-test-isolated2.brendan-nguyen-90f.workers.dev/internal/inquiry-test";
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export async function verifyControlledDeployment({account,token,candidate,transport,now=Date.now()}={}){
 if(!/^[a-f0-9]{32}$/i.test(account??"")||typeof token!=="string"||!token.trim()||
    !uuid.test(candidate??"")||[RECOVERY_VERSION,EXISTING_CANDIDATE].includes(candidate.toLowerCase())||typeof transport!=="function"||!Number.isFinite(now))
   throw Error("controlled_deployment_input_invalid");
 const root="https://api.cloudflare.com/client/v4/accounts/"+account+"/workers/scripts/"+TARGET;
 async function get(path){
   const r=await transport(root+path,{method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),
     headers:{Authorization:"Bearer "+token,Accept:"application/json"}});
   if(!r?.ok)throw Error("controlled_deployment_read_failed");
   const j=await r.json();
   if(j?.success!==true||!j.result)throw Error("controlled_deployment_read_failed");
   return j.result;
 }
 const d=await get("/deployments"),rows=Array.isArray(d)?d:d.deployments;
 if(!Array.isArray(rows)||!rows.length)throw Error("controlled_deployment_missing");
 const latest=[...rows].sort((a,b)=>Date.parse(b.created_on)-Date.parse(a.created_on))[0];
 if(latest.versions?.length!==1||latest.versions[0].version_id!==candidate||
    latest.versions[0].percentage!==100)throw Error("controlled_deployment_mismatch");
 const v=await get("/versions/"+candidate),r=await get("/versions/"+RECOVERY_VERSION);
 if(v.id!==candidate||r.id!==RECOVERY_VERSION)throw Error("controlled_version_mismatch");
 const bindings=v.resources?.bindings,restore=r.resources?.bindings;
 if(!Array.isArray(bindings)||!Array.isArray(restore))throw Error("controlled_bindings_missing");
 function mapBindings(b){
   const m=new Map(b.map(x=>[x.name,x]));
   if(m.size!==b.length||b.some(x=>!["secret_text","plain_text","d1"].includes(x.type)))
     throw Error("controlled_bindings_unsafe");
   const databases=b.filter(x=>x.type==="d1");
   if(databases.length!==1||databases[0].name!=="ISOLATED_BOOKING_DB"||databases[0].id!==DB)
     throw Error("controlled_database_mismatch");
   return m;
 }
 const live=mapBindings(bindings),safe=mapBindings(restore);
 function text(m,k){const b=m.get(k);return b?.type==="plain_text"?b.text:null;}
 for(const flag of DISABLED_FLAGS)if(text(live,flag)!=="false"||text(safe,flag)!=="false")
   throw Error("controlled_flag_mismatch");
 if(text(safe,"GUESTY_ISOLATED_INQUIRY_TEST_ENABLED")!=="false"||text(safe,"GUESTY_TEST_MODE")!=="disabled"||
    text(live,"GUESTY_ISOLATED_INQUIRY_TEST_ENABLED")!=="true"||text(live,"GUESTY_TEST_MODE")!=="controlled_live"||
    text(live,"GUESTY_OPEN_API_AUTH_ENABLED")!=="true"||text(live,"GUESTY_EXPECTED_ACCOUNT_ID")!==TEST_BOOKING.accountId||
    live.get("GUESTY_CONTROLLED_INQUIRY_ACCESS_TOKEN")?.type!=="secret_text")
   throw Error("controlled_flag_mismatch");
 const deadline=text(live,"GUESTY_CONTROLLED_EXECUTION_DEADLINE");
 if(!(Date.parse(deadline)>now)||Date.parse(deadline)>now+900000)
   throw Error("controlled_deadline_invalid");
 return Object.freeze({candidate,deadline});
}
export function buildControlledApproval({record,expectedQuoteId,expectedRatePlanId,expectedTotalCents,
 guest,runId,deadline,requestId=CONTROLLED_REQUEST_ID,now=Date.now()}={}){
 if(!Number.isFinite(now)||typeof runId!=="string"||!/^[0-9]{1,30}$/.test(runId)||
    !/^[a-f0-9]{24}$/i.test(expectedQuoteId??"")||typeof expectedRatePlanId!=="string"||!expectedRatePlanId||
    !Number.isSafeInteger(expectedTotalCents)||expectedTotalCents<=0||
    record?.quoteId!==expectedQuoteId||record.ratePlanId!==expectedRatePlanId||
    record.totalCents!==expectedTotalCents||record.currency!=="CAD"||
    !(Date.parse(deadline)>now)||Date.parse(deadline)>now+900000)
   throw Error("controlled_approval_identity_mismatch");
 const expires=Math.min(now+300000,Date.parse(record.expiresAt),Date.parse(deadline));
 if(!(expires>now+120000))throw Error("controlled_approval_window_too_short");
 const booking=requestId===PLATER_JAN13_REQUEST_ID?PLATER_JAN13_TEST_BOOKING:TEST_BOOKING;
 const a={approved:true,requestId,attemptId:"attempt-"+runId,claimToken:"claim-"+runId,
   propertyId:requestId===PLATER_JAN13_REQUEST_ID?"109-plater":PROPERTY_ID,checkIn:booking.checkIn,checkOut:booking.checkOut,guests:booking.guests,
   accountId:booking.accountId,listingId:booking.listingId,quoteId:record.quoteId,
   quoteExpiresAt:record.expiresAt,ratePlanId:record.ratePlanId,currency:"CAD",totalCents:record.totalCents,
   guestEmail:guest?.email,guestPhone:guest?.phone,issuedAt:new Date(now).toISOString(),expiresAt:new Date(expires).toISOString()};
 assertControlledApproval(a,now);
 assertControlledCutoff({GUESTY_CONTROLLED_EXECUTION_DEADLINE:deadline,...(a?.requestId===V2_ID.requestId?{GUESTY_CONTROLLED_V2_QUOTE_ID:V2_ID.quoteId}:{})},a,now);
 return Object.freeze(a);
}
const invocationFailureReasons=new Set([...QUOTE_FAILURES,...INQUIRY_OUTCOME_REASONS,"LIVE_TEST_DISABLED","NOT_AUTHORIZED","LIVE_EXECUTION_DISABLED","CONTROLLED_APPROVAL_REJECTED","ISOLATED_RUNTIME_DISABLED","preflight_failed","preflight_environment","preflight_record_read","preflight_provenance","preflight_quote_read","preflight_quote_validation","preflight_payload","preflight_auth","record_mismatch","approved_booking_mismatch","listing_mismatch","approval_expired","transport_unavailable"]);
const invocationFailurePrefix="controlled_invocation_not_reconciled_do_not_retry:";

export function safeControlledInvocationFailure(message){
 if(message==="controlled_invocation_uncertain_do_not_retry"||
    message==="controlled_approval_identity_mismatch"||message==="controlled_approval_window_too_short")
  return message;
 if(typeof message!=="string"||!message.startsWith(invocationFailurePrefix))return;
 const [status,reason,stage,...extra]=message.slice(invocationFailurePrefix.length).split(":");
 if(!extra.length&&(stage===undefined||INQUIRY_FAILURE_STAGES.includes(stage))&&/^[1-5][0-9]{2}$/.test(status??"")&&
    (reason==="unclassified"||invocationFailureReasons.has(reason)))return message;
}

export async function invokeControlledInquiry({approval,token,transport,deadline,now=Date.now}={}){
 if(typeof token!=="string"||!/^[A-Za-z0-9_-]{48,256}$/.test(token)||typeof transport!=="function"||typeof now!=="function")
   throw Error("controlled_invocation_dependencies_missing");
 assertControlledApproval(approval,now());
 assertControlledCutoff({GUESTY_CONTROLLED_EXECUTION_DEADLINE:deadline,...(approval?.requestId===V2_ID.requestId?{GUESTY_CONTROLLED_V2_QUOTE_ID:V2_ID.quoteId}:{})},approval,now());
 let response,data;
 try{
   response=await transport(ISOLATED_INQUIRY_URL,{method:"POST",redirect:"error",
     signal:AbortSignal.timeout(90000),headers:{Authorization:"Bearer "+token,"Content-Type":"application/json",Accept:"application/json"},
     body:JSON.stringify(approval)});
   data=await response.json();
 }catch{throw Error("controlled_invocation_uncertain_do_not_retry");}
 if(response.status!==202||data?.state!=="manual_review"||data.auditRecorded!==true||
    data.reconciled!==true||data.retryAutomatically!==false)
   {
    const reason=invocationFailureReasons.has(data?.code)?data.code:
      invocationFailureReasons.has(data?.reason)?data.reason:"unclassified";
    const status=/^[1-5][0-9]{2}$/.test(String(response.status))?response.status:500;
    const stage=INQUIRY_FAILURE_STAGES.includes(data?.failureStage)?":"+data.failureStage:"";
    throw Error(invocationFailurePrefix+status+":"+reason+stage);
   }
 return Object.freeze({state:data.state,auditRecorded:true,reconciled:true,retryAutomatically:false});
}
