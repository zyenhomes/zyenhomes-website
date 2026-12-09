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

export function verifyWebsiteInquiryQuote({record,quote,accountId,now=Date.now()}={}) {
 const fail=reason=>({verified:false,reason});
 const context=savedQuoteContext(record,now);
 if(!context)return fail("saved_quote_provenance_unverified");
 const {id,listing,ratePlanId,expiresAt}=context;
 if(!accountId||quote?._id!==id||quote.accountId!==accountId||quote.unitTypeId!==listing||
    quote.checkInDateLocalized!==record.check_in||quote.checkOutDateLocalized!==record.check_out||
    quote.guestsCount!==record.guests||quote.expiresAt!==expiresAt||quote.status!=="valid")
  return fail("quote_identity_unverified");
 let plan;
 try {({plan}=selectedRatePlan(quote,ratePlanId));} catch {return fail("quote_rate_plan_unverified");}
 // Website intake records the Booking Engine host payout. An invoice sum
 // measures a different amount and cannot substitute for that comparison.
 const money=plan.ratePlan?.money??plan.money?.money??plan.money;
 if(money?.currency!=="CAD"||!Number.isFinite(money.hostPayout)||
    Math.round(money.hostPayout*100)!==record.quote_total_cents)
  return fail("quote_amount_unverified");
 return {verified:true,quoteId:id,ratePlanId,listingId:listing,expiresAt};
}
