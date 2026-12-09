import {savedQuoteContext,verifyWebsiteInquiryQuote} from "../cloudflare/booking-request-quote-provenance.js";
import {quoteHttpFailure,quoteReadUrl} from "../cloudflare/guesty-controlled-quote-read.js";

const QUOTE_ID=/^[a-f0-9]{24}$/i;

// Read-only compatibility check. Its caller must supply independently reviewed
// Booking Engine creation evidence and an existing Open API bearer token.
export async function readWebsiteInquiryQuote({record,accountId,token,transport,clock=Date.now}={}) {
 const blocked=reason=>({verified:false,reason});
 const context=savedQuoteContext(record,clock());
 if(!context)return blocked("saved_quote_provenance_unverified");
 if(typeof accountId!=="string"||!QUOTE_ID.test(accountId)||typeof token!=="string"||!token.trim()||
    typeof transport!=="function")return blocked("quote_read_configuration_invalid");
 let response;
 try {
  response=await transport(quoteReadUrl(context.id),{
   method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),
   headers:{Authorization:"Bearer "+token,Accept:"application/json"}
  });
 }catch{return blocked("quote_read_transport");}
 if(!response?.ok)return blocked(quoteHttpFailure(response?.status));
 let raw;
 try {raw=await response.json();}catch{return blocked("quote_read_json_invalid");}
 // Compatibility evidence is limited to booleans and fixed diagnostic codes.
 const result=verifyWebsiteInquiryQuote({record,quote:raw?.results??raw,accountId,now:clock(),
  reportIdentityFields:true,allowOmittedStatus:response.status===200});
 return result.verified?{verified:true}:result;
}
