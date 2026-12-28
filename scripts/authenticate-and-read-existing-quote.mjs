// One explicitly authorized OAuth exchange followed by one existing quote GET. No persistence.
import {requestGuestyOpenApiToken,OPEN_API_TOKEN_ENDPOINT} from "../cloudflare/guesty-open-api-auth.js";
import {authFailure,quoteReadUrl} from "../cloudflare/guesty-controlled-quote-read.js";
import {APPROVED_QUOTE as q} from "./controlled-booking-identity.mjs";
import {diagnoseExistingQuote} from "./diagnose-existing-guesty-quote.mjs";
export function authorizeFreshDiagnostic(env,head,now=Date.now()){
 if(!/^[a-f0-9]{40}$/.test(head??"")||env.GITHUB_SHA!==head||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||env.GITHUB_RUN_ATTEMPT!=="1"||env.APPROVAL!=="AUTH_ONCE_READ_EXISTING_QUOTE "+head+" "+q.quoteId||!Number.isFinite(now)||now+60000>=Date.parse(q.expiresAt))throw Error("fresh_diagnostic_approval_or_expiry_invalid");
}
export async function authenticateAndRead({env,head,transport,clock=Date.now,report=console.log}){
 authorizeFreshDiagnostic(env,head,clock());
 if(typeof transport!=="function")throw Error("diagnostic_transport_missing");
 const id=env.GUESTY_OPEN_API_CLIENT_ID,secret=env.GUESTY_OPEN_API_CLIENT_SECRET;
 if(typeof id!=="string"||!id.trim()||typeof secret!=="string"||!secret.trim())throw Error("quote_auth_missing_credentials");
 let authCalls=0,readCalls=0;
 const auth=await requestGuestyOpenApiToken({env:{GUESTY_OPEN_API_AUTH_ENABLED:"true",GUESTY_OPEN_API_CLIENT_ID:id,GUESTY_OPEN_API_CLIENT_SECRET:secret},now:clock(),transport:async(url,o)=>{
 if(url!==OPEN_API_TOKEN_ENDPOINT||o.method!=="POST"||authCalls!==0||clock()+60000>=Date.parse(q.expiresAt))throw Error("oauth_transport_denied");
 authCalls++;return transport(url,{...o,redirect:"error",signal:AbortSignal.timeout(15000)});
 }});
 if(!auth.ok)throw Error(authFailure(auth));
 report("PASS: Open API authentication; exactly one OAuth request; token not logged");
 const result=await diagnoseExistingQuote({token:auth.accessToken,tokenExpiresAt:new Date(auth.expiresAt).toISOString(),clock,transport:async(url,o)=>{
 if(url!==quoteReadUrl(q.quoteId)||o.method!=="GET"||readCalls!==0)throw Error("quote_transport_denied");
 readCalls++;return transport(url,o);
 }});
 return Object.freeze({...result,tokenGenerated:true,oauthRequests:authCalls,quoteRequests:readCalls});
}
