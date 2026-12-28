// Offline-prepared GitHub OAuth handoff. Call only inside a later authorized, claimed release.
import {requestGuestyOpenApiToken,OPEN_API_TOKEN_ENDPOINT} from "../cloudflare/guesty-open-api-auth.js";
import {validateHandoff,HANDOFF_HEADER} from "../cloudflare/guesty-v2-ephemeral-auth.js";
import {QUOTE_FAILURES} from "../cloudflare/guesty-controlled-quote-read.js";
import {ISOLATED_INQUIRY_URL} from "./controlled-inquiry-invocation.mjs";
export const GITHUB_HANDOFF_ENABLED=true;
export function makeEphemeralInvocation({env,approval,workerToken,transport,clock=Date.now,enabled=GITHUB_HANDOFF_ENABLED,mask=()=>{},beforeSend=async()=>{}}){
 let used=false;
 return async()=>{
 if(!enabled||used||! /^[A-Za-z0-9_-]{48,256}$/.test(workerToken??"")||typeof transport!=="function"||!approval||Date.parse(approval.expiresAt)<=clock()+120000)throw Error("v2_ephemeral_invocation_denied");
 used=true;let sent=false;
 const auth=await requestGuestyOpenApiToken({env:{...env,GUESTY_OPEN_API_AUTH_ENABLED:"true"},now:clock(),transport:async(url,o)=>{
 if(sent||url!==OPEN_API_TOKEN_ENDPOINT||o.method!=="POST")throw Error("v2_ephemeral_oauth_denied");sent=true;return transport(url,{...o,redirect:"error",signal:AbortSignal.timeout(15000)});
 }});
 if(!auth.ok)throw Error("v2_ephemeral_oauth_failed");
 if(typeof auth.accessToken==="string"&&/^[A-Za-z0-9._~+\/-]{16,4096}={0,2}$/.test(auth.accessToken))mask(auth.accessToken);
 const h=validateHandoff({token:auth.accessToken,expiresAt:Math.min(auth.expiresAt,Date.parse(approval.expiresAt)),approval,now:clock()});
 // TLS only, fixed endpoint, no token in URL, JSON approval, environment, logs or artifacts.
 await beforeSend();
 validateHandoff({...h,approval,now:clock()});
 let response,data;try{response=await transport(ISOLATED_INQUIRY_URL,{method:"POST",redirect:"error",signal:AbortSignal.timeout(90000),headers:{Authorization:"Bearer "+workerToken,"Content-Type":"application/json",Accept:"application/json",[HANDOFF_HEADER]:h.token,"X-Zyen-Guesty-Access-Expires":String(h.expiresAt)},body:JSON.stringify(approval)});data=await response.json();}catch{throw Error("v2_ephemeral_invocation_uncertain_do_not_retry")}
 if(response.status!==202||data?.state!=="manual_review"||data.auditRecorded!==true||data.reconciled!==true||data.retryAutomatically!==false){const allowed=new Set([...QUOTE_FAILURES,"LIVE_TEST_DISABLED","NOT_AUTHORIZED","LIVE_EXECUTION_DISABLED","CONTROLLED_APPROVAL_REJECTED","ISOLATED_RUNTIME_DISABLED","preflight_environment","preflight_record_read","preflight_provenance","preflight_quote_read","preflight_quote_validation","preflight_payload","preflight_auth"]);const code=allowed.has(data?.code)?data.code:allowed.has(data?.reason)?data.reason:"unclassified";throw Error("v2_ephemeral_invocation_not_reconciled_do_not_retry:"+response.status+":"+code);}
 return {state:"manual_review",auditRecorded:true,reconciled:true,retryAutomatically:false};
 };
}
