import assert from "node:assert/strict";
import {RESERVATION_ID,VERIFY_COMMAND,verifyPlaterReservation} from "./verify-plater-jan13-reservation-readonly.mjs";
import {APPROVED_FRESH_PLATER_JAN13_QUOTE} from "./controlled-booking-identity.mjs";
import {PLATER_JAN13_TEST_BOOKING as booking} from "./controlled-guesty-quote.mjs";

const head="a".repeat(40);
const env={GITHUB_SHA:head,GITHUB_REPOSITORY:"zyenhomes/zyenhomes-website",GITHUB_REF:"refs/heads/fast-track/nonblocking-inquiry",
 GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_RUN_ATTEMPT:"1",APPROVAL:VERIFY_COMMAND+" "+head+" "+RESERVATION_ID,
 GUESTY_OPEN_API_AUTH_ENABLED:"true",GUESTY_OPEN_API_CLIENT_ID:"fixture-client",GUESTY_OPEN_API_CLIENT_SECRET:"fixture-secret"};
const quoteCases = {
 "quote-omitted": {fields:{}, result:"missing"},
 "quote-null": {fields:{quoteId:null}, result:"missing"},
 "quote-empty": {fields:{quoteId:""}, result:"missing"},
 "quote-invalid": {fields:{quoteId:{value:APPROVED_FRESH_PLATER_JAN13_QUOTE.quoteId}}, result:"invalid"},
 "quote-different": {fields:{quoteId:"c".repeat(24)}, result:"mismatch"}
};
for(const scenario of ["match","mismatch",...Object.keys(quoteCases),"wrong-id","auth-error","read-error","replay","wrong-ref"]){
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
   accountId:booking.accountId,...(quoteCases[scenario]?.fields??{quoteId:APPROVED_FRESH_PLATER_JAN13_QUOTE.quoteId}),
   stay:[{unitTypeId:booking.listingId,checkInDateLocalized:booking.checkIn,checkOutDateLocalized:booking.checkOut,
    guestsCount:scenario==="mismatch"?7:booking.guests}],privateFixture:"never report"}]);
 };
 const configured={...env,...(scenario==="replay"?{GITHUB_RUN_ATTEMPT:"2"}:
  scenario==="wrong-ref"?{APPROVAL:VERIFY_COMMAND+" "+head+" "+"b".repeat(24)}:{})};
 const run=()=>verifyPlaterReservation({env:configured,head,transport});
 if(scenario==="match"||scenario==="mismatch"||quoteCases[scenario])assert.deepEqual(await run(),{
  reservationId:RESERVATION_ID,inquiry:true,accountMatches:true,quoteMatches:!quoteCases[scenario],
  quoteLink:quoteCases[scenario]?.result??"match",listingMatches:true,
  datesMatch:true,guestCountMatches:scenario!=="mismatch"
 });
 else await assert.rejects(run,{message:{
  "wrong-id":"reservation_identity_mismatch","auth-error":"reservation_auth_failed","read-error":"reservation_read_failed",
  replay:"reservation_read_approval_required","wrong-ref":"reservation_read_approval_required"
 }[scenario]});
 assert.deepEqual(calls,["replay","wrong-ref"].includes(scenario)?[]:scenario==="auth-error"?["POST"]:["POST","GET"]);
}
console.log("PASS: exact reservation authorization, one OAuth request and one GET, strict identity, and sanitized quote evidence");
