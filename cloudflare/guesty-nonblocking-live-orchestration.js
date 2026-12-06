// Unwired candidate. No default network transport. Never enable without review.
import {QUOTE_FAILURES} from "./guesty-controlled-quote-read.js";
import {LIVE_TEST_TRANSPORT_ENABLED} from "./guesty-nonblocking-live-test-candidate.js";
import {assertControlledEnvironment,assertControlledApproval,assertControlledCutoff,verifyControlledProvenance} from "./guesty-nonblocking-controlled-guard.js";
import {EXECUTION_ENABLED,executeIsolatedInquiry} from "./guesty-nonblocking-execution-candidate.js";
import {lookupBookingRequestListing} from "./booking-request-listings.js";
import {prepareNonblockingInquiry} from "./guesty-nonblocking-inquiry-candidate.js";
import {executeInquiryClaimWithAudit} from "./guesty-d1-claim-executor.js";
import {recordNonblockingOutcome} from "./guesty-nonblocking-outcome-candidate.js";
export async function runIsolatedLiveCandidate({env,db,readQuote,readReservation,getToken,transport}={}){
 const stop=reason=>({state:"blocked",reason,retryAutomatically:false});
 if(!EXECUTION_ENABLED||!LIVE_TEST_TRANSPORT_ENABLED||env?.GUESTY_ISOLATED_INQUIRY_TEST_ENABLED!=="true")return stop("execution_disabled");
 return runControlledOrchestration({env,db,readQuote,readReservation,getToken,transport,send:executeIsolatedInquiry});
}
// Controlled production-facing path always enforces the audited test identity.
export function runControlledOrchestration(input={}){
 return runOrchestration({...input,controlled:true});
}
// Dependency-injected testable core; production route retains hard gate.
export async function runOrchestration({env,db,readQuote,readReservation,getToken,transport,send,clock=Date.now,controlled=false}={}){
 let stage="environment";
 const stop=reason=>({state:"blocked",reason,failureStage:stage,retryAutomatically:false});
 if(typeof send!=="function")return stop("missing_sender");
 let a;try{a=JSON.parse(env.GUESTY_ISOLATED_APPROVAL_JSON)}catch{return stop("invalid_approval")}
 if(!a?.requestId||!a.attemptId||!a.claimToken||!a.quoteId||!(Date.parse(a.expiresAt)>clock()))return stop("approval_invalid");
  const issuedAt=Date.parse(a.issuedAt);
 const expiresAt=Date.parse(a.expiresAt);
 const currentTime=clock();

 if(!Number.isFinite(issuedAt)||
    !Number.isFinite(expiresAt)||
    issuedAt>currentTime||
    expiresAt<=currentTime||
    expiresAt<=issuedAt||
    expiresAt-issuedAt>300000)
   return stop("approval_window_invalid");
 let record,prepared,token,quoteExpiry,listing,quote;
 try{
 if(controlled){assertControlledEnvironment(env);assertControlledApproval(a,clock());assertControlledCutoff(env,a,clock());}
 stage="record_read";
 record=await db.prepare("SELECT * FROM booking_requests WHERE request_id=?").bind(a.requestId).first();
 if(record?.request_id!==a.requestId||record.guesty_quote_id!==a.quoteId)return stop("record_mismatch");
  if(record.property_id!==a.propertyId||
    record.check_in!==a.checkIn||
    record.check_out!==a.checkOut||
    record.guests!==a.guests)
   return stop("approved_booking_mismatch");
 stage="provenance";
 if(controlled)record=await verifyControlledProvenance({db,approval:a,record,now:clock()});
  listing=lookupBookingRequestListing(record.property_id);
 stage="quote_read";quote=await readQuote(a.quoteId,controlled?Object.freeze({quoteId:a.quoteId,ratePlanId:a.ratePlanId,currency:a.currency,totalCents:a.totalCents,expiresAt:a.quoteExpiresAt}):undefined);
 stage="quote_validation";
 if(controlled)record=await verifyControlledProvenance({db,approval:a,record,quote,now:clock()});
 quoteExpiry=Date.parse(quote?.expiresAt);
 if(!listing||quote?.unitTypeId!==listing)return stop("listing_mismatch");
 stage="payload";
 const names=String(record.guest_name??"").trim().split(/\s+/);
 prepared=prepareNonblockingInquiry({now:clock(),record,quote:{...quote,unitTypeId:record.property_id},guest:{firstName:names.shift(),lastName:names.join(" "),email:record.guest_email,phones:[record.guest_phone]}});
 stage="auth";token=await getToken();
 if(typeof token!=="string"||!token.trim()||typeof transport!=="function")return stop("transport_unavailable");
 if(!(Date.parse(a.expiresAt)>clock()))return stop("approval_expired");
 }catch(e){return stop(controlled&&stage==="quote_read"&&QUOTE_FAILURES.includes(e?.message)?e.message:controlled?"preflight_"+stage:"preflight_failed")}
 stage="claim";
 const claim=await executeInquiryClaimWithAudit({db,ids:{requestId:a.requestId,attemptId:a.attemptId,claimToken:a.claimToken},authorization:{approvedForDatabaseClaim:true,approvedRequestId:a.requestId,approvedAttemptId:a.attemptId}});
 if(!claim.claimed)return stop(claim.reason);
 let result;
 stage="submission_preflight";
 try{
 if(controlled){
   assertControlledEnvironment(env);
   assertControlledCutoff(env,a,clock());
   const claimedRecord=await db.prepare("SELECT * FROM booking_requests WHERE request_id=?").bind(a.requestId).first();
   await verifyControlledProvenance({db,approval:a,record:claimedRecord,quote,now:clock(),claimed:true});
   if(prepared.body.ratePlanId!==a.ratePlanId)throw Error("controlled_rate_plan_mismatch");
   assertControlledCutoff(env,a,clock());
 }
 }catch{result={state:"uncertain",reference:null,reason:"submission_preflight_failed"};}
 if(!result){
  try{
   stage="submission_window";
   if(clock()>=Math.min(Date.parse(a.expiresAt),quoteExpiry)){
    result={state:"manual_review",reference:null,reason:"submission_window_elapsed"};
   }else{
    stage="submission";
    result=await send({env,body:prepared.body,token,transport,expectedUnitTypeId:listing});
   }
  }catch{result={state:"uncertain",reference:null,reason:"submission_execution_failed"};}
 }
 if(result?.state==="needs_verification"){
 stage="reservation_read";
 try{
 const r=await readReservation(result.reference);
 const stay = Array.isArray(r?.stay) && r.stay.length === 1
  ? r.stay[0]
  : null;

const matched =
  r?._id === result.reference &&
  r.status === "inquiry" &&
  r.quoteId === a.quoteId &&
  !!env.GUESTY_EXPECTED_ACCOUNT_ID &&
  r.accountId === env.GUESTY_EXPECTED_ACCOUNT_ID &&
  stay !== null &&
  stay?.unitTypeId === listing &&
  stay?.checkInDateLocalized === record.check_in &&
  stay?.checkOutDateLocalized === record.check_out &&
  stay?.guestsCount === record.guests;
 result={...result,state:"manual_review",reconciled:matched,...(!matched?{reason:"reservation_identity_unverified"}:{})};
 }catch{result={...result,state:"manual_review",reconciled:false,reason:"reservation_read_failed"};}
 }
 const audit=await recordNonblockingOutcome({db,requestId:a.requestId,attemptId:a.attemptId,claimToken:a.claimToken,result});
 const failureStage=result?.reconciled===true ? (audit.recorded ? undefined : "outcome_audit") : stage;
 return {failureStage,state:audit.recorded?audit.outcome:"manual_review",auditRecorded:audit.recorded,reason:audit.recorded?audit.reason:"outcome_write_unverified",reconciled:result?.reconciled===true,retryAutomatically:false};
}
