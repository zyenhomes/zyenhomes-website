import {pathToFileURL} from "node:url";
import {lookupBookingRequestListing} from "../cloudflare/booking-request-listings.js";
import {bookingRequestQuoteProvenance} from "../cloudflare/booking-request-quote-provenance.js";
import {OPEN_API_TOKEN_ENDPOINT,requestGuestyOpenApiToken} from "../cloudflare/guesty-open-api-auth.js";
import {readWebsiteInquiryQuote} from "./read-website-inquiry-quote-readonly.mjs";

const PROPERTY="109-plater";
const GUESTS=6;
const BOOKING_AUTH="https://booking.guesty.com/oauth2/token";
const BOOKING_QUOTES="https://booking.guesty.com/api/reservations/quotes";
const date=value=>typeof value==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(value)&&
 Number.isFinite(Date.parse(value))&&new Date(value).toISOString().slice(0,10)===value;

export async function checkWebsiteQuoteCompatibility({env,sha,checkIn,checkOut,approval,transport,clock=Date.now}={}){
 const blocked=reason=>({verified:false,reason});
 const now=clock();
 if(!/^[a-f0-9]{40}$/.test(sha??"")||!date(checkIn)||!date(checkOut)||
    !Number.isFinite(now)||checkIn<new Date(now).toISOString().slice(0,10)||checkOut<=checkIn||
    Date.parse(checkOut)-Date.parse(checkIn)>30*86400000||
    approval!==["CHECK_ONE_WEBSITE_QUOTE",sha,PROPERTY,checkIn,checkOut,GUESTS].join(" "))
  return blocked("quote_check_approval_required");
 const keys=["GUESTY_CLIENT_ID","GUESTY_CLIENT_SECRET","GUESTY_OPEN_API_CLIENT_ID","GUESTY_OPEN_API_CLIENT_SECRET"];
 if(typeof transport!=="function"||!(/^[a-f0-9]{24}$/i.test(env?.GUESTY_EXPECTED_ACCOUNT_ID??""))||
    keys.some(key=>typeof env?.[key]!=="string"||!env[key].trim()))
  return blocked("quote_check_configuration_invalid");

 const bounded=(url,options)=>transport(url,{...options,redirect:"error",signal:AbortSignal.timeout(15000)});
 let auth;
 try {
  auth=await bounded(BOOKING_AUTH,{method:"POST",
   headers:{Accept:"application/json","Content-Type":"application/x-www-form-urlencoded"},
   body:new URLSearchParams({grant_type:"client_credentials",scope:"booking_engine:api",
    client_id:env.GUESTY_CLIENT_ID,client_secret:env.GUESTY_CLIENT_SECRET}).toString()});
 }catch(error){
  return blocked(error?.name==="TimeoutError"||error?.name==="AbortError"?
   "booking_engine_auth_timeout":"booking_engine_auth_transport");
 }
 if(!auth?.ok){
  const httpStatus=Number.isInteger(auth?.status)&&auth.status>=300&&auth.status<=599?auth.status:undefined;
  let code;
  try{code=(await auth?.json())?.error;}catch{}
  const oauthError=["invalid_client","invalid_grant","invalid_scope","invalid_request",
   "unauthorized_client","unsupported_grant_type"].includes(code)?code:undefined;
  return {verified:false,reason:"booking_engine_auth_rejected",httpStatus,oauthError};
 }
 let tokenPayload;
 try{tokenPayload=await auth.json();}catch{return blocked("booking_engine_auth_invalid_json");}
 const bookingToken=tokenPayload?.access_token;
 if(typeof bookingToken!=="string"||!bookingToken.trim())return blocked("booking_engine_auth_missing_token");
 const open=await requestGuestyOpenApiToken({env:{...env,GUESTY_OPEN_API_AUTH_ENABLED:"true"},now,transport:(url,options)=>{
  if(url!==OPEN_API_TOKEN_ENDPOINT||options.method!=="POST")throw Error("open_api_transport_denied");
  return bounded(url,options);
 }});
 if(!open.ok)return blocked("open_api_auth_failed");

 const listingId=lookupBookingRequestListing(PROPERTY);
 let quote;
 try {
  const response=await bounded(BOOKING_QUOTES,{method:"POST",
   headers:{Authorization:"Bearer "+bookingToken,Accept:"application/json","Content-Type":"application/json"},
   body:JSON.stringify({listingId,checkInDateLocalized:checkIn,checkOutDateLocalized:checkOut,guestsCount:GUESTS})});
  if(!response?.ok)return blocked("booking_engine_quote_unverified");
  const raw=await response.json();
  const payload=raw?.results??raw;
  if(Array.isArray(payload)&&payload.length!==1)return blocked("booking_engine_quote_unverified");
  quote=Array.isArray(payload)?payload[0]:payload;
 }catch{return blocked("booking_engine_quote_unverified");}

 const plan=quote?.rates?.ratePlans?.[0];
 const money=plan?.ratePlan?.money??plan?.money?.money;
 const {ratePlanId,expiresAt}=bookingRequestQuoteProvenance(quote,plan);
 const amount=Number.isFinite(money?.hostPayout)?Math.round(money.hostPayout*100):0;
 if(!/^[a-f0-9]{24}$/i.test(quote?._id??"")||!ratePlanId||!expiresAt||
    !(Date.parse(expiresAt)>clock())||money?.currency!=="CAD"||!Number.isSafeInteger(amount)||amount<=0)
  return blocked("booking_engine_quote_provenance_incomplete");
 return readWebsiteInquiryQuote({record:{property_id:PROPERTY,check_in:checkIn,check_out:checkOut,guests:GUESTS,
   guesty_quote_id:quote._id,guesty_quote_rate_plan_id:ratePlanId,guesty_quote_expires_at:expiresAt,
   quote_total_cents:amount,quote_currency:"CAD"},accountId:env.GUESTY_EXPECTED_ACCOUNT_ID,
  token:open.accessToken,transport,clock});
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try {
  const env=process.env;
  if(env.GITHUB_REPOSITORY!=="zyenhomes/zyenhomes-website"||env.GITHUB_REF!=="refs/heads/main"||
     env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_RUN_ATTEMPT!=="1"||env.GITHUB_SHA!==env.REVIEWED_COMMIT)
   throw Error("quote_check_approval_required");
  const result=await checkWebsiteQuoteCompatibility({env,sha:env.GITHUB_SHA,checkIn:env.QUOTE_CHECK_IN,
   checkOut:env.QUOTE_CHECK_OUT,approval:env.QUOTE_APPROVAL,transport:fetch});
  console.log(JSON.stringify(result));
  if(!result.verified)process.exitCode=1;
 }catch{
  console.error("website_quote_compatibility_check_blocked");
  process.exitCode=1;
 }
}
