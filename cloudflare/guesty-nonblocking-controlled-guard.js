import {V2_ID,isV2Approval,assertV2Identity} from "../scripts/v2-inquiry-identity.mjs";
// Exact controlled test only. No network, database writes or production fallback.
import {PLATER_JAN10_TEST_BOOKING,TEST_BOOKING,validateControlledQuote} from "../scripts/controlled-guesty-quote.mjs";
import {QUOTE_TEST_KEY} from "../scripts/controlled-guesty-quote-claim.mjs";
import {CONTROLLED_REQUEST_ID,PLATER_JAN10_REQUEST_ID,PROPERTY_ID,READ_QUOTE_SQL} from "../scripts/controlled-booking-record.mjs";
export const DISABLED_FLAGS=Object.freeze([
 "GUESTY_QUOTE_CREATE_TEST_ENABLED","GUESTY_QUOTE_READONLY_DIAGNOSTIC_ENABLED",
 "GUESTY_OPEN_API_AUTH_DIAGNOSTIC_ENABLED","BOOKING_REQUESTS_ENABLED","GUESTY_WEBHOOKS_ENABLED"
]);
export function assertControlledEnvironment(env){
 if(env?.GUESTY_TEST_MODE!=="controlled_live"||
    env.GUESTY_ISOLATED_INQUIRY_TEST_ENABLED!=="true"||
    env.GUESTY_OPEN_API_AUTH_ENABLED!=="true"||
    env.GUESTY_EXPECTED_ACCOUNT_ID!==TEST_BOOKING.accountId||
    DISABLED_FLAGS.some(key=>env[key]!=="false"))
   throw Error("controlled_environment_invalid");
}
// A release-specific absolute cutoff cannot be extended by a caller.
export function assertControlledCutoff(env,approval,now){
 if(isV2Approval(approval)&&env?.GUESTY_CONTROLLED_V2_QUOTE_ID!==V2_ID.quoteId)throw Error("v2_release_not_pinned");
 if(!isV2Approval(approval)&&env?.GUESTY_CONTROLLED_V2_QUOTE_ID)throw Error("v1_not_allowed_in_v2_release");
 const deadline=Date.parse(env?.GUESTY_CONTROLLED_EXECUTION_DEADLINE);
 if(!Number.isFinite(now)||!Number.isFinite(deadline)||deadline<=now||
    !Number.isFinite(Date.parse(approval?.expiresAt))||
    Date.parse(approval.expiresAt)>deadline)
   throw Error("controlled_execution_cutoff");
}
function bookingFor(approval){
 if(isV2Approval(approval)&&V2_ID.requestId===PLATER_JAN10_REQUEST_ID)
   return {propertyId:"109-plater",booking:PLATER_JAN10_TEST_BOOKING};
 return {propertyId:PROPERTY_ID,booking:TEST_BOOKING};
}
export function assertControlledApproval(a,now){
 const {propertyId,booking}=bookingFor(a);
 if(!Number.isFinite(now)||a?.approved!==true||(!isV2Approval(a)&&a.requestId!==CONTROLLED_REQUEST_ID)||
    a.propertyId!==propertyId||a.checkIn!==booking.checkIn||
    a.checkOut!==booking.checkOut||a.guests!==booking.guests||
    a.accountId!==booking.accountId||a.listingId!==booking.listingId||
    typeof a.quoteId!=="string"||!/^[a-f0-9]{24}$/i.test(a.quoteId)||
    typeof a.ratePlanId!=="string"||!a.ratePlanId.trim()||
    a.currency!=="CAD"||!Number.isSafeInteger(a.totalCents)||a.totalCents<=0||
    typeof a.guestEmail!=="string"||!a.guestEmail.trim()||
    typeof a.guestPhone!=="string"||!/^\+[1-9]\d{7,14}$/.test(a.guestPhone)||
    ![a.attemptId,a.claimToken].every(v=>typeof v==="string"&&/^[a-zA-Z0-9_-]{8,128}$/.test(v))||
    a.attemptId===a.claimToken||
    !(Date.parse(a.quoteExpiresAt)>now))
   throw Error("controlled_approval_invalid");
 if(isV2Approval(a))assertV2Identity(a);
 const issued=Date.parse(a.issuedAt),expires=Date.parse(a.expiresAt);
 if(!Number.isFinite(issued)||!Number.isFinite(expires)||issued>now||
    expires<=now||expires<=issued||expires-issued>300000||
    expires>Date.parse(a.quoteExpiresAt))
   throw Error("controlled_approval_expired");
}
export async function verifyControlledProvenance({db,approval:a,record,quote,now,claimed=false}){
 assertControlledApproval(a,now);
 const key=isV2Approval(a)?V2_ID.testKey:QUOTE_TEST_KEY;
 const audit=await db.prepare(READ_QUOTE_SQL).bind(key).first();
 if(isV2Approval(a)&&(audit?.run_id!==V2_ID.sourceRun||audit?.commit_sha!==V2_ID.sourceCommit))throw Error("v2_source_provenance_invalid");
 if(audit?.test_key!==key||audit.state!=="verified"||
    audit.quote_id!==a.quoteId||audit.quote_expires_at!==a.quoteExpiresAt||
    audit.rate_plan_id!==a.ratePlanId||audit.currency!==a.currency||
    audit.total_cents!==a.totalCents)
   throw Error("controlled_quote_audit_mismatch");
 const {propertyId,booking}=bookingFor(a);
 const expected={request_id:a.requestId,property_id:propertyId,
   guest_name:"Zyen Test",guest_email:a.guestEmail,guest_phone:a.guestPhone,
   check_in:a.checkIn,check_out:a.checkOut,guests:a.guests,
   quote_total_cents:a.totalCents,quote_currency:a.currency,
   request_status:"received",guesty_reference:null,marketing_consent:0,
   guesty_quote_id:a.quoteId,guesty_sync_status:claimed?"processing":"pending",
   guesty_sync_claim_token:claimed?a.claimToken:null,
   guesty_sync_attempt_count:claimed?1:0};
 if(!record||!Object.entries(expected).every(([k,v])=>record[k]===v))
   throw Error("controlled_booking_record_mismatch");
 if(quote!==undefined){
   const q=validateControlledQuote(quote,now,booking);
   if(q.quoteId!==a.quoteId||q.expiresAt!==a.quoteExpiresAt||
      q.ratePlanId!==a.ratePlanId||q.currency!==a.currency||q.totalCents!==a.totalCents)
     throw Error("controlled_live_quote_mismatch");
 }
 return Object.freeze({...record,approved_rate_plan_id:a.ratePlanId});
}
