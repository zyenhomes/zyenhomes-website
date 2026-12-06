// Exact read contract and finite diagnostic vocabulary. No implicit network or token issuance.
import {TEST_BOOKING,validateControlledQuote} from "../scripts/controlled-guesty-quote.mjs";
export const QUOTE_QUERY="?includePaymentsTemplate=false&mergeAccommodationFarePriceComponents=false&applyGuestFacingMerges=false";
const OAUTH_DIAGNOSTICS=Object.freeze(["window","redirect","method","sequence","body","content_type","keys","grant","scope","client_id","client_secret","timeout_setup","network_timeout","network_failure"]);
export const QUOTE_FAILURES=Object.freeze([...OAUTH_DIAGNOSTICS.map(x=>"quote_auth_transport_"+x),"quote_auth_disabled","quote_auth_missing_credentials","quote_auth_transport","quote_auth_rejected","quote_auth_401","quote_auth_403","quote_auth_429","quote_auth_5xx","quote_auth_response_invalid","quote_read_transport","quote_read_redirect","quote_read_400","quote_read_401","quote_read_403","quote_read_404","quote_read_410","quote_read_429","quote_read_5xx","quote_read_http_other","quote_read_json_invalid","quote_read_shape_invalid","quote_read_identity_invalid","quote_read_identity_id_invalid","quote_read_identity_account_invalid","quote_read_identity_status_invalid","quote_read_status_missing","quote_read_status_expired","quote_read_status_malformed","quote_read_status_unknown","quote_read_identity_listing_invalid","quote_read_identity_check_in_invalid","quote_read_identity_check_out_invalid","quote_read_identity_guests_invalid","quote_read_expiry_invalid","quote_read_invoice_invalid"]);
export function quoteReadUrl(id){if(!/^[a-f0-9]{24}$/i.test(id??""))throw Error("quote_read_identity_invalid");return "https://open-api.guesty.com/v1/quotes/"+id+QUOTE_QUERY;}
export function authFailure(result){
 const reason=result?.reason,status=result?.status;
 if(reason==="disabled")return "quote_auth_disabled";
 if(reason==="missing_open_api_credentials")return "quote_auth_missing_credentials";
 if(reason==="transport_error"||reason==="missing_transport")return OAUTH_DIAGNOSTICS.includes(result?.diagnostic)?"quote_auth_transport_"+result.diagnostic:"quote_auth_transport";
 if(reason==="authentication_rejected"){
 if(Number.isInteger(status)&&status>=300&&status<400)return "quote_auth_transport_redirect";
 if([401,403,429].includes(status))return "quote_auth_"+status;
 if(Number.isInteger(status)&&status>=500&&status<=599)return "quote_auth_5xx";
 return "quote_auth_rejected";
 }
 return "quote_auth_response_invalid";
}
export function quoteHttpFailure(status){
 if(Number.isInteger(status)&&status>=300&&status<400)return "quote_read_redirect";
 return [400,401,403,404,410,429].includes(status)?"quote_read_"+status:Number.isInteger(status)&&status>=500&&status<=599?"quote_read_5xx":"quote_read_http_other";
}
export function boundedSignal(ms){
 if(typeof AbortSignal.timeout==="function")return {signal:AbortSignal.timeout(ms),dispose:()=>{}};
 const controller=new AbortController();
 const timer=setTimeout(()=>controller.abort(),ms);
 return {signal:controller.signal,dispose:()=>clearTimeout(timer)};
}
// Only finite classifications; never log the provider's actual value.
export function quoteStatusFailure(q){
 if(!Object.hasOwn(q,"status"))return "quote_read_status_missing";
 if(typeof q.status!=="string"||!q.status.trim())return "quote_read_status_malformed";
 if(q.status==="expired")return "quote_read_status_expired";
 return q.status==="valid"?null:"quote_read_status_unknown";
}
// Diagnostic-only inspection of every independent field; never grants write authorization.
export function inspectRetrievedQuote(raw,{id,account,now=Date.now(),expected}={}){
 const q=raw?.results??raw;
 if(!q||typeof q!=="object"||Array.isArray(q))return Object.freeze({shapeValid:false,writeAuthorized:false});
 const status=quoteStatusFailure(q)??"valid";
 const checks={id:q._id===id,account:!!account&&q.accountId===account,listing:q.unitTypeId===TEST_BOOKING.listingId,checkIn:q.checkInDateLocalized===TEST_BOOKING.checkIn,checkOut:q.checkOutDateLocalized===TEST_BOOKING.checkOut,guests:q.guestsCount===TEST_BOOKING.guests,createdAt:Number.isFinite(now)&&Date.parse(q.createdAt)<=now,expiresAt:Number.isFinite(now)&&Date.parse(q.expiresAt)>now&&Date.parse(q.expiresAt)>Date.parse(q.createdAt)};
 // A synthetic copy may test financial shape independently of status, but cannot authorize execution.
 let financial=null;
 try{financial=validateControlledQuote({...q,status:"valid"},now);}catch{}
 return Object.freeze({shapeValid:true,status,checks:Object.freeze(checks),financialValidated:financial!==null,expectedRatePlanMatches:!!financial&&financial.ratePlanId===expected?.ratePlanId,expectedCurrencyMatches:!!financial&&financial.currency===expected?.currency,expectedTotalMatches:!!financial&&financial.totalCents===expected?.totalCents,expectedExpiryMatches:!!financial&&financial.expiresAt===expected?.expiresAt,writeAuthorized:false});
}
export function parseRetrievedQuote(raw,{id,account,now=Date.now(),expected,httpStatus,booking=TEST_BOOKING}={}){
 const q=raw?.results??raw;
 if(!q||typeof q!=="object"||Array.isArray(q))throw Error("quote_read_shape_invalid");
 // Guesty documents these exact top-level fields; do not infer missing values from the request.
 for(const [field,matched] of Object.entries({id:q._id===id,account:!!account&&q.accountId===account,listing:q.unitTypeId===booking.listingId,check_in:q.checkInDateLocalized===booking.checkIn,check_out:q.checkOutDateLocalized===booking.checkOut,guests:q.guestsCount===booking.guests}))if(!matched)throw Error("quote_read_identity_"+field+"_invalid");
 const statusFailure=quoteStatusFailure(q);
 const omitted=statusFailure==="quote_read_status_missing";
 if(statusFailure&&(!omitted||httpStatus!==200||!expected))throw Error(statusFailure);
 if(!Number.isFinite(now)||!(Date.parse(q.createdAt)<=now)||!(Date.parse(q.expiresAt)>now)||!(Date.parse(q.expiresAt)>Date.parse(q.createdAt)))throw Error("quote_read_expiry_invalid");
 // Normalize only a successful GET with independently verified creation provenance.
 const normalized=omitted?{...q,status:"valid"}:q;
 let verified;try{verified=validateControlledQuote(normalized,now,booking);}catch(e){throw Error(e?.message==="quote_identity_mismatch"?"quote_read_identity_invalid":"quote_read_invoice_invalid");}
 if(omitted&&(!expected||expected.quoteId!==id||!Number.isSafeInteger(expected.totalCents)||expected.totalCents<=0||expected.currency!=="CAD"||typeof expected.ratePlanId!=="string"||!expected.ratePlanId.trim()||!(Date.parse(expected.expiresAt)>now)))throw Error("quote_read_identity_invalid");
 if(omitted&&["quoteId","ratePlanId","currency","totalCents","expiresAt"].some(k=>verified[k]!==expected[k]))throw Error("quote_read_identity_invalid");
 return normalized;
}
export async function retrieveControlledQuote({id,account,getToken,transport,clock=Date.now,onDiagnostic,expected,booking=TEST_BOOKING}){
 const url=quoteReadUrl(id);
 const token=await getToken();
 if(typeof token!=="string"||!token.trim())throw Error("quote_auth_response_invalid");
 let deadline,response,raw;
 try{
  try{
   deadline=boundedSignal(15000);
   response=await transport(url,{method:"GET",redirect:"error",signal:deadline.signal,headers:{Authorization:"Bearer "+token,Accept:"application/json"}});
  }catch{throw Error("quote_read_transport");}
  if(!response?.ok)throw Error(quoteHttpFailure(response?.status));
  try{raw=await response.json();}catch{throw Error("quote_read_json_invalid");}
 }finally{deadline?.dispose();}
 const now=clock();
 if(typeof onDiagnostic==="function")onDiagnostic(raw,{id,account,now});
 return parseRetrievedQuote(raw,{id,account,now,expected,httpStatus:response.status,booking});
}
