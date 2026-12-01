// Standalone read-only quote diagnostic. Never requests or refreshes an OAuth token.
import {retrieveControlledQuote,quoteReadUrl,QUOTE_FAILURES} from "../cloudflare/guesty-controlled-quote-read.js";
import {APPROVED_QUOTE as expected} from "./controlled-booking-identity.mjs";
import {TEST_BOOKING,validateControlledQuote} from "./controlled-guesty-quote.mjs";
export function authorizeDiagnostic(env,head,now=Date.now()){
 if(!/^[a-f0-9]{40}$/.test(head??"")||env.GITHUB_SHA!==head||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||env.GITHUB_RUN_ATTEMPT!=="1"||env.APPROVAL!=="READ_ONE_EXISTING_GUESTY_QUOTE "+head+" "+expected.quoteId||!Number.isFinite(now)||now>=Date.parse(expected.expiresAt))throw Error("diagnostic_approval_or_quote_expired");
}
export async function diagnoseExistingQuote({token,tokenExpiresAt,transport,clock=Date.now}={}){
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
 try{quote=await retrieveControlledQuote({id:expected.quoteId,account:TEST_BOOKING.accountId,getToken:async()=>token,transport:checkedTransport,clock});}
 catch(e){throw Error(QUOTE_FAILURES.includes(e?.message)?e.message:"diagnostic_read_failed");}
 const q=validateControlledQuote(quote,clock());
 for(const k of ["quoteId","ratePlanId","currency","totalCents","expiresAt"])if(q[k]!==expected[k])throw Error("diagnostic_exact_quote_mismatch:"+k);
 return Object.freeze({quoteId:q.quoteId,ratePlanId:q.ratePlanId,currency:q.currency,totalCents:q.totalCents,expiresAt:q.expiresAt,requests,tokenGenerated:false,quoteGenerated:false,readOnly:true});
}
