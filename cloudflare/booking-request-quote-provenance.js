import {lookupBookingRequestListing} from "./booking-request-listings.js";
import {selectedRatePlan} from "./guesty-nonblocking-contract.js";

const QUOTE_ID=/^[a-f0-9]{24}$/i;
const RATE_PLAN=/^(?:[a-f0-9]{24}|default-rateplan-id)$/i;

export function bookingRequestQuoteProvenance(quote,selectedPlan) {
 const plan=selectedPlan?.ratePlan;
 const id=plan?.id??plan?._id;
 return {
  ratePlanId:typeof id==="string"&&RATE_PLAN.test(id)&&(!plan.id||!plan._id||plan.id===plan._id)?id:null,
  expiresAt:typeof quote?.expiresAt==="string"&&Number.isFinite(Date.parse(quote.expiresAt))?quote.expiresAt:null
 };
}

// Verifies the Reservations V3 quote lookup shape. This prepares evidence
// for review and does not create an inquiry or authorize writes.
export function savedQuoteContext(record,now) {
 const id=record?.guesty_quote_id;
 const listing=lookupBookingRequestListing(record?.property_id);
 const ratePlanId=record?.guesty_quote_rate_plan_id;
 const expiresAt=record?.guesty_quote_expires_at;
 if(!QUOTE_ID.test(id??"")||!RATE_PLAN.test(ratePlanId??"")||!listing||
    !Number.isSafeInteger(record.quote_total_cents)||record.quote_total_cents<=0||
    record.quote_currency!=="CAD"||!Number.isFinite(now)||
    typeof expiresAt!=="string"||!(Date.parse(expiresAt)>now))
  return null;
 return {id,listing,ratePlanId,expiresAt};
}

export function verifyWebsiteInquiryQuote({record,quote,accountId,now=Date.now(),reportIdentityFields=false,allowOmittedStatus=false}={}) {
 const fail=reason=>({verified:false,reason});
 const context=savedQuoteContext(record,now);
 if(!context)return fail("saved_quote_provenance_unverified");
 const {id,listing,ratePlanId,expiresAt}=context;
 // Compare timezone-qualified expiration timestamps as instants. All other
 // identity checks still require the documented fields and exact values.
 const readExpiry=quote?.expiresAt;
 const expiryMatches=typeof readExpiry==="string"&&
  /T\d{2}:\d{2}:\d{2}(?:\.\d{1,3})?(?:Z|[+-]\d{2}:\d{2})$/.test(readExpiry)&&
  Date.parse(readExpiry)===Date.parse(expiresAt);
 // A successful exact-ID GET can omit status. A matching future expiry
 // still has to pass, along with every identity, plan and amount check.
 const statusOmitted=quote!=null&&!Object.hasOwn(quote,"status");
 const identity=[
  ["quote_id",quote?._id,quote?._id===id],
  ["account_id",quote?.accountId,Boolean(accountId)&&quote?.accountId===accountId],
  ["listing_id",quote?.unitTypeId,quote?.unitTypeId===listing],
  ["check_in",quote?.checkInDateLocalized,quote?.checkInDateLocalized===record.check_in],
  ["check_out",quote?.checkOutDateLocalized,quote?.checkOutDateLocalized===record.check_out],
  ["guest_count",quote?.guestsCount,quote?.guestsCount===record.guests],
  ["expiry",readExpiry,expiryMatches],
  ["status",quote?.status,quote?.status==="valid"||(allowOmittedStatus&&statusOmitted)]
 ];
 const failures=identity.filter(([, ,matches])=>!matches);
 if(failures.length){
  const result=fail("quote_identity_unverified");
  if(reportIdentityFields)result.identityFailures=failures.map(([field,value])=>({
   field,issue:value==null?"missing":"mismatch"
  }));
  return result;
 }
 let plan;
 // The selector requires a validity marker. Supply it only after the
 // read-only fallback has passed the same future-expiry and identity checks.
 const eligibleQuote=statusOmitted?{...quote,status:"valid"}:quote;
 try {({plan}=selectedRatePlan(eligibleQuote,ratePlanId));} catch {return fail("quote_rate_plan_unverified");}
 // Website intake records the Booking Engine host payout. An invoice sum
 // measures a different amount and cannot substitute for that comparison.
 const money=plan.ratePlan?.money??plan.money?.money??plan.money;
 if(money?.currency!=="CAD"||!Number.isFinite(money.hostPayout)||
    Math.round(money.hostPayout*100)!==record.quote_total_cents)
  return fail("quote_amount_unverified");
 return {verified:true,quoteId:id,ratePlanId,listingId:listing,expiresAt};
}
