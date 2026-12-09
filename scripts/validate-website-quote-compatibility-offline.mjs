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
const urls=["https://booking.guesty.com/oauth2/token","https://open-api.guesty.com/oauth2/token",
 "https://booking.guesty.com/api/reservations/quotes",
 "https://open-api.guesty.com/v1/quotes/"+id+"?includePaymentsTemplate=false&mergeAccommodationFarePriceComponents=false&applyGuestFacingMerges=false"];
for(const [scenario,expected,calls] of [
 ["match",{verified:true},4],
 ["no-approval",{verified:false,reason:"quote_check_approval_required"},0],
 ["invalid-date",{verified:false,reason:"quote_check_approval_required"},0],
 ["missing-config",{verified:false,reason:"quote_check_configuration_invalid"},0],
 ["open-auth",{verified:false,reason:"open_api_auth_failed"},2],
 ["booking-auth",{verified:false,reason:"booking_engine_auth_rejected",httpStatus:401,oauthError:"invalid_client"},1],
 ["booking-limit",{verified:false,reason:"booking_engine_auth_rejected",httpStatus:429,oauthError:undefined},1],
 ["booking-timeout",{verified:false,reason:"booking_engine_auth_timeout"},1],
 ["booking-transport",{verified:false,reason:"booking_engine_auth_transport"},1],
 ["booking-invalid-json",{verified:false,reason:"booking_engine_auth_invalid_json"},1],
 ["booking-missing-token",{verified:false,reason:"booking_engine_auth_missing_token"},1],
 ["quote-blocked",{verified:false,reason:"booking_engine_quote_unverified"},3],
 ["missing-evidence",{verified:false,reason:"booking_engine_quote_provenance_incomplete"},3],
 ["equivalent-expiry",{verified:true},4],
 ["status-omitted",{verified:true},4],
 ["status-omitted-wrong-expiry",{verified:false,reason:"quote_identity_unverified",identityFailures:[
  {field:"expiry",issue:"mismatch"}]},4],
 ["status-omitted-wrong-amount",{verified:false,reason:"quote_amount_unverified"},4],
 ["status-omitted-blocked-plan",{verified:false,reason:"quote_rate_plan_unverified"},4],
 ["status-omitted-non-200",{verified:false,reason:"quote_identity_unverified",identityFailures:[
  {field:"status",issue:"missing"}]},4],
 ["status-expired",{verified:false,reason:"quote_identity_unverified",identityFailures:[
  {field:"status",issue:"mismatch"}]},4],
 ["expired-http",{verified:false,reason:"quote_read_410"},4],
 ["mismatch",{verified:false,reason:"quote_identity_unverified",identityFailures:[
  {field:"guest_count",issue:"mismatch"}]},4],
 ["multiple-identity-failures",{verified:false,reason:"quote_identity_unverified",identityFailures:[
  {field:"account_id",issue:"missing"},{field:"listing_id",issue:"mismatch"},
  {field:"expiry",issue:"mismatch"},{field:"status",issue:"missing"}]},4]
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
   if(step===0){
    const form=new URLSearchParams(opt.body);
    assert.equal(form.get("scope"),"booking_engine:api");
    assert.equal(form.get("client_id"),"engine-id");
    if(scenario==="booking-auth")return Response.json({error:"invalid_client",error_description:"private"}, {status:401});
    if(scenario==="booking-limit")return Response.json({error:"untrusted provider content"}, {status:429});
    if(scenario==="booking-timeout")throw new DOMException("private", "TimeoutError");
    if(scenario==="booking-transport")throw Error("private");
    if(scenario==="booking-invalid-json")return new Response("private");
    if(scenario==="booking-missing-token")return Response.json({});
    return Response.json({access_token:"engine-token"});
   }
   if(step===1)return scenario==="open-auth"?new Response(null,{status:403}):
    Response.json({access_token:"open-token",expires_in:3600});
   if(step===2){
    assert.equal(opt.headers.Authorization,"Bearer engine-token");
    assert.deepEqual(JSON.parse(opt.body),{listingId,checkInDateLocalized:checkIn,checkOutDateLocalized:checkOut,guestsCount:6});
    if(scenario==="quote-blocked")return new Response(null,{status:503});
    return Response.json(scenario==="missing-evidence"?{_id:id}:quote);
   }
   assert.equal(opt.headers.Authorization,"Bearer open-token");
   assert.equal(opt.body,undefined);
   if(scenario==="expired-http")return new Response(null,{status:410});
   if(scenario==="status-expired")return Response.json({...evidence,status:"expired"});
   const {status,...withoutStatus}=evidence;
   if(scenario==="status-omitted")return Response.json(withoutStatus);
   if(scenario==="status-omitted-non-200")return Response.json(withoutStatus,{status:201});
   if(scenario==="status-omitted-wrong-expiry")
    return Response.json({...withoutStatus,expiresAt:"2026-12-08T14:59:59Z"});
   if(scenario==="status-omitted-blocked-plan")
    return Response.json({...withoutStatus,rates:{ratePlans:[{...rates.ratePlans[0],notApplicable:{closed:true}}]}});
   if(scenario==="status-omitted-wrong-amount")
    return Response.json({...withoutStatus,rates:{ratePlans:[{ratePlan:{
     id:"default-rateplan-id",money:{hostPayout:101,currency:"CAD"}}}]}});
   if(scenario==="equivalent-expiry")
    return Response.json({...evidence,expiresAt:"2026-12-08T11:00:00.000-05:00"});
   if(scenario==="mismatch")return Response.json({...evidence,guestsCount:7});
   if(scenario==="multiple-identity-failures")
    return Response.json({...evidence,accountId:null,unitTypeId:"private-listing",status:null,
     expiresAt:"2026-12-08T16:00:01Z"});
   return Response.json(evidence);
 }});
 assert.equal(n,calls);
 assert.deepEqual(result,expected);
}
console.log("PASS: exact approval, separate OAuth calls, one Booking Engine quote, one Open API GET, no retries");
