import assert from "node:assert/strict";
import {RESERVATION_ID,SOURCE_QUOTE_ID,VERIFY_COMMAND,verifyPlaterReservation} from "./verify-plater-jan13-reservation-readonly.mjs";
import {APPROVED_FRESH_PLATER_JAN13_QUOTE} from "./controlled-booking-identity.mjs";
import {PLATER_JAN13_TEST_BOOKING as booking} from "./controlled-guesty-quote.mjs";

const head="a".repeat(40);
const env={GITHUB_SHA:head,GITHUB_REPOSITORY:"zyenhomes/zyenhomes-website",GITHUB_REF:"refs/heads/fast-track/nonblocking-inquiry",
 GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_RUN_ATTEMPT:"1",APPROVAL:VERIFY_COMMAND+" "+head+" "+RESERVATION_ID,
 GUESTY_OPEN_API_AUTH_ENABLED:"true",GUESTY_OPEN_API_CLIENT_ID:"fixture-client",GUESTY_OPEN_API_CLIENT_SECRET:"fixture-secret"};
const inquiryId = "6b180d02af17fd418ff8ca7f";
assert.equal(APPROVED_FRESH_PLATER_JAN13_QUOTE.quoteId,inquiryId);
assert.equal(SOURCE_QUOTE_ID,"6b180d028203a8bff00558ed");
const referenceCases = {
 "quote-omitted": {fields:{quoteId:undefined}, quote:"missing"},
 "quote-null": {fields:{quoteId:null}, quote:"missing"},
 "quote-empty": {fields:{quoteId:""}, quote:"missing"},
 "quote-invalid": {fields:{quoteId:{value:APPROVED_FRESH_PLATER_JAN13_QUOTE.quoteId}}, quote:"invalid"},
 "quote-different": {fields:{quoteId:"c".repeat(24)}, quote:"mismatch"},
 "run-48129467609": {fields:{inquiryId:undefined}, inquiry:"missing"},
 "inquiry-invalid": {fields:{inquiryId:[inquiryId]}, inquiry:"invalid"},
 "inquiry-different": {fields:{inquiryId:"c".repeat(24)}, inquiry:"mismatch"},
 "swapped-ids": {fields:{inquiryId:SOURCE_QUOTE_ID,quoteId:inquiryId}, inquiry:"mismatch",quote:"mismatch"}
};
for(const scenario of ["match","mismatch",...Object.keys(referenceCases),"wrong-id","auth-error","read-error","replay","wrong-ref"]){
 const calls=[];
 const transport=async(url,options)=>{
  calls.push(options.method);
  assert.equal(options.redirect,"error");
  assert.ok(options.signal instanceof AbortSignal);
  if(options.method==="POST"){
   assert.equal(url,"https://open-api.guesty.com/oauth2/token");
   return scenario==="auth-error"?new Response(null,{status:401}):Response.json({access_token:"fixture-token",expires_in:3600});
  }
  assert.equal(options.method,"GET");
  assert.equal(options.body,undefined);
  assert.equal(options.headers.Authorization,"Bearer fixture-token");
  assert.equal(url,"https://open-api.guesty.com/v1/reservations-v3?reservationIds%5B%5D="+RESERVATION_ID+
   "&includePaymentsTemplate=false&mergeAccommodationFarePriceComponents=false&applyGuestFacingMerges=false");
  if(scenario==="read-error")return new Response(null,{status:503});
  return Response.json([{_id:scenario==="wrong-id"?"b".repeat(24):RESERVATION_ID,status:"inquiry",
   accountId:booking.accountId,inquiryId,quoteId:SOURCE_QUOTE_ID,...referenceCases[scenario]?.fields,
   stay:[{unitTypeId:booking.listingId,checkInDateLocalized:booking.checkIn,checkOutDateLocalized:booking.checkOut,
    guestsCount:scenario==="mismatch"?7:booking.guests}],privateFixture:"never report"}]);
 };
 const configured={...env,...(scenario==="replay"?{GITHUB_RUN_ATTEMPT:"2"}:
  scenario==="wrong-ref"?{APPROVAL:VERIFY_COMMAND+" "+head+" "+"b".repeat(24)}:{})};
 const run=()=>verifyPlaterReservation({env:configured,head,transport});
 if(scenario==="match"||scenario==="mismatch"||referenceCases[scenario])assert.deepEqual(await run(),{
  reservationId:RESERVATION_ID,inquiry:true,accountMatches:true,apiInquiryIdMatches:!referenceCases[scenario]?.inquiry,
  apiInquiryLink:referenceCases[scenario]?.inquiry??"match",
  supportConfirmedInquiryId:inquiryId,
  apiQuoteMatches:!referenceCases[scenario]?.quote,
  apiQuoteLink:referenceCases[scenario]?.quote??"match",listingMatches:true,
  datesMatch:true,guestCountMatches:scenario!=="mismatch"
 });
 else await assert.rejects(run,{message:{
  "wrong-id":"reservation_identity_mismatch","auth-error":"reservation_auth_failed","read-error":"reservation_read_failed",
  replay:"reservation_read_approval_required","wrong-ref":"reservation_read_approval_required"
 }[scenario]});
 assert.deepEqual(calls,["replay","wrong-ref"].includes(scenario)?[]:scenario==="auth-error"?["POST"]:["POST","GET"]);
}
console.log("PASS: exact reservation authorization, one OAuth request and one GET, strict identity, and independent sanitized inquiry and quote evidence");
