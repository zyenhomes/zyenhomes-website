// Standalone read-only quote diagnostic. Never requests or refreshes an OAuth token.
import {retrieveControlledQuote,quoteReadUrl,QUOTE_FAILURES,inspectRetrievedQuote} from "../cloudflare/guesty-controlled-quote-read.js";
import {APPROVED_QUOTE as expected} from "./controlled-booking-identity.mjs";
import {TEST_BOOKING,validateControlledQuote} from "./controlled-guesty-quote.mjs";
// Accept only explicitly provisioned Open API tokens, never Booking Engine cache or client credentials.
export function selectExistingOpenApiToken(env,now=Date.now()){
 if(!Number.isFinite(now))throw Error("invalid_token_clock");
 const pairs=[
 {token:env.EXISTING_OPEN_API_TOKEN,expiry:env.EXISTING_OPEN_API_TOKEN_EXPIRES_AT,format:"iso"},
 {token:env.LEGACY_OPEN_API_TOKEN,expiry:env.LEGACY_OPEN_API_TOKEN_EXPIRES_AT,format:"milliseconds"}
 ].filter(p=>p.token||p.expiry);
 if(pairs.length!==1)throw Error(pairs.length?"ambiguous_open_api_token_source":"existing_open_api_token_unavailable");
 const {token,expiry,format}=pairs[0];
 const time=format==="milliseconds"&&/^[0-9]{13}$/.test(expiry??"")?Number(expiry):format==="iso"&&typeof expiry==="string"&&Number.isFinite(Date.parse(expiry))&&new Date(expiry).toISOString()===expiry?Date.parse(expiry):NaN;
 if(typeof token!=="string"||token.length<20||/\s/.test(token)||!Number.isSafeInteger(time)||time-now<300000||time-now>86400000)throw Error("existing_open_api_token_invalid_or_expired");
 return Object.freeze({token,tokenExpiresAt:new Date(time).toISOString()});
}
export function authorizeDiagnostic(env,head,now=Date.now()){
 if(!/^[a-f0-9]{40}$/.test(head??"")||env.GITHUB_SHA!==head||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||env.GITHUB_RUN_ATTEMPT!=="1"||env.APPROVAL!=="READ_ONE_EXISTING_GUESTY_QUOTE "+head+" "+expected.quoteId||!Number.isFinite(now)||now>=Date.parse(expected.expiresAt))throw Error("diagnostic_approval_or_quote_expired");
}
export async function diagnoseExistingQuote({token,tokenExpiresAt,transport,clock=Date.now,report=console.log}={}){
 const now=clock(),expiry=Date.parse(tokenExpiresAt);
 if(!Number.isFinite(now)||now>=Date.parse(expected.expiresAt))throw Error("diagnostic_quote_expired");
 // Existing operator-provided token only. No fallback to credentials, no refresh, no token persistence.
 if(typeof token!=="string"||!token.trim()||/[\r\n\s]/.test(token)||!Number.isFinite(expiry)||expiry<=now+60000)throw Error("existing_valid_open_api_token_required");
 if(typeof transport!=="function")throw Error("diagnostic_transport_missing");
 let requests=0;
 const checkedTransport=async(url,options)=>{
  if(url!==quoteReadUrl(expected.quoteId)||options.method!=="GET"||options.redirect!=="error"||options.body!==undefined||requests!==0)throw Error("diagnostic_transport_denied");
  requests++;
  if(clock()>=Math.min(expiry,Date.parse(expected.expiresAt)))throw Error("diagnostic_window_expired");
  return transport(url,options);
 };
 let quote;
 try{quote=await retrieveControlledQuote({id:expected.quoteId,account:TEST_BOOKING.accountId,getToken:async()=>token,transport:checkedTransport,clock,expected,onDiagnostic:(raw,context)=>report(JSON.stringify(inspectRetrievedQuote(raw,{...context,expected})))});}
 catch(e){throw Error(QUOTE_FAILURES.includes(e?.message)?e.message:"diagnostic_read_failed");}
 const q=validateControlledQuote(quote,clock());
 for(const k of ["quoteId","ratePlanId","currency","totalCents","expiresAt"])if(q[k]!==expected[k])throw Error("diagnostic_exact_quote_mismatch:"+k);
 return Object.freeze({quoteId:q.quoteId,ratePlanId:q.ratePlanId,currency:q.currency,totalCents:q.totalCents,expiresAt:q.expiresAt,requests,tokenGenerated:false,quoteGenerated:false,readOnly:true});
}
