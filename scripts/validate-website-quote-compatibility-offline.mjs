import assert from "node:assert/strict";
import {checkWebsiteQuoteCompatibility} from "./check-website-quote-compatibility.mjs";

const sha="a".repeat(40),checkIn="2027-01-13",checkOut="2027-01-15";
const approval="CHECK_ONE_WEBSITE_QUOTE "+sha+" 109-plater "+checkIn+" "+checkOut+" 6";
const clock=()=>Date.parse("2026-12-08T15:00:00Z");
const account="c".repeat(24),listingId="69140412df75040043bc8c0d",id="b".repeat(24);
const rates={ratePlans:[{ratePlan:{id:"default-rateplan-id",money:{hostPayout:100,currency:"CAD"}}}]};
const expiresAt="2026-12-08T16:00:00Z";
const quote={_id:id,expiresAt,rates};
const evidence={...quote,accountId:account,unitTypeId:listingId,checkInDateLocalized:checkIn,
 checkOutDateLocalized:checkOut,guestsCount:6,status:"valid"};
const env={GUESTY_EXPECTED_ACCOUNT_ID:account,GUESTY_CLIENT_ID:"engine-id",GUESTY_CLIENT_SECRET:"engine-secret",
 GUESTY_OPEN_API_CLIENT_ID:"open-id",GUESTY_OPEN_API_CLIENT_SECRET:"open-secret"};
const urls=["https://open-api.guesty.com/oauth2/token","https://booking.guesty.com/oauth2/token",
 "https://booking.guesty.com/api/reservations/quotes",
 "https://open-api.guesty.com/v1/quotes/"+id+"?includePaymentsTemplate=false&mergeAccommodationFarePriceComponents=false&applyGuestFacingMerges=false"];
for(const [scenario,expected,calls] of [
 ["match",{verified:true},4],
 ["no-approval",{verified:false,reason:"quote_check_approval_required"},0],
 ["invalid-date",{verified:false,reason:"quote_check_approval_required"},0],
 ["missing-config",{verified:false,reason:"quote_check_configuration_invalid"},0],
 ["open-auth",{verified:false,reason:"open_api_auth_failed"},1],
 ["booking-auth",{verified:false,reason:"booking_engine_auth_failed"},2],
 ["quote-blocked",{verified:false,reason:"booking_engine_quote_unverified"},3],
 ["missing-evidence",{verified:false,reason:"booking_engine_quote_provenance_incomplete"},3],
 ["mismatch",{verified:false,reason:"quote_identity_unverified"},4]
]){
 let n=0;
 const result=await checkWebsiteQuoteCompatibility({env:scenario==="missing-config"?{}:env,sha,
  checkIn:scenario==="invalid-date"?"2027-02-30":checkIn,checkOut,
  approval:scenario==="no-approval"?"":approval,clock,transport:async(url,opt)=>{
   const step=n++;
   assert.equal(url,urls[step]);
   assert.equal(opt.method,step===3?"GET":"POST");
   assert.equal(opt.redirect,"error");
   assert.ok(opt.signal instanceof AbortSignal);
   if(step===0)return scenario==="open-auth"?new Response(null,{status:403}):
    Response.json({access_token:"open-token",expires_in:3600});
   if(step===1)return scenario==="booking-auth"?new Response(null,{status:403}):Response.json({access_token:"engine-token"});
   if(step===2){
    assert.equal(opt.headers.Authorization,"Bearer engine-token");
    assert.deepEqual(JSON.parse(opt.body),{listingId,checkInDateLocalized:checkIn,checkOutDateLocalized:checkOut,guestsCount:6});
    if(scenario==="quote-blocked")return new Response(null,{status:503});
    return Response.json(scenario==="missing-evidence"?{_id:id}:quote);
   }
   assert.equal(opt.headers.Authorization,"Bearer open-token");
   assert.equal(opt.body,undefined);
   return Response.json(scenario==="mismatch"?{...evidence,guestsCount:7}:evidence);
 }});
 assert.equal(n,calls);
 assert.deepEqual(result,expected);
}
console.log("PASS: exact approval, separate OAuth calls, one Booking Engine quote, one Open API GET, no retries");
