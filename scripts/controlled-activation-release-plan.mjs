// Offline release plan only. Does not write files, start processes or contact services.
import {APPROVED_FRESH_PLATER_JAN13_QUOTE,APPROVED_QUOTE,VERIFIED_FRESH_QUOTE} from "./controlled-booking-identity.mjs";
import {TARGET,DB,FLAGS,ACCOUNT_ID,BASELINE_VERSION} from "./nonblocking-upload-preflight.mjs";
export const DISABLED_ACTIVE="673b1e7d-f603-4c4f-9564-c9901cc03717";
export const GATE_CHANGES=Object.freeze([
 ["cloudflare/guesty-nonblocking-isolated-worker-candidate.js","LIVE_EXECUTION_ENABLED"],
 ["cloudflare/guesty-nonblocking-authenticated-route.js","LIVE_EXECUTION_ENABLED"],
 ["cloudflare/guesty-nonblocking-execution-candidate.js","EXECUTION_ENABLED"],
 ["cloudflare/guesty-nonblocking-live-test-candidate.js","LIVE_TEST_TRANSPORT_ENABLED"]
].map(([path,flag])=>Object.freeze({path,from:"export const "+flag+"=false;",to:"export const "+flag+"=true;"})));
const canonical=s=>typeof s==="string"&&Number.isFinite(Date.parse(s))&&new Date(s).toISOString()===s;
export function planRestrictedRelease(input){
 return planRelease(input,APPROVED_QUOTE,120000);
}

export function planFreshRestrictedRelease(input){
 return planRelease(input,VERIFIED_FRESH_QUOTE,480000);
}

export function planFreshInquiryExecution(input){
 return planRelease(input,input?.quoteId===APPROVED_FRESH_PLATER_JAN13_QUOTE.quoteId?APPROVED_FRESH_PLATER_JAN13_QUOTE:VERIFIED_FRESH_QUOTE,480000,true);
}

function planRelease({start,cutoff,now=Date.now(),quoteId,ratePlanId,totalCents,sourceCommit,activeVersion,recoveryVersion,attemptCount}={},quote,minWindowMs,allowOpen=false){
 if(!Number.isFinite(now)||!canonical(start)||!canonical(cutoff)||
    (!allowOpen&&Date.parse(start)<now)||(allowOpen&&now+360000>=Date.parse(cutoff))||
    Date.parse(cutoff)<=Date.parse(start)||
    Date.parse(cutoff)-Date.parse(start)>900000||Date.parse(cutoff)-Date.parse(start)<minWindowMs||
    Date.parse(cutoff)>Date.parse(quote.expiresAt)||
    quoteId!==quote.quoteId||ratePlanId!==quote.ratePlanId||totalCents!==quote.totalCents||
    !/^[a-f0-9]{40}$/.test(sourceCommit??"")||activeVersion!==DISABLED_ACTIVE||recoveryVersion!==BASELINE_VERSION||attemptCount!==0)
  throw Error("activation_release_plan_invalid");
 return Object.freeze({sourceCommit,worker:TARGET,databaseId:DB,quoteId,ratePlanId,totalCents,start,cutoff,
  restoreVersion:DISABLED_ACTIVE,historicalRecovery:BASELINE_VERSION,
  flags:Object.freeze({...FLAGS,GUESTY_ISOLATED_INQUIRY_TEST_ENABLED:"true",GUESTY_TEST_MODE:"controlled_live",GUESTY_OPEN_API_AUTH_ENABLED:"true",GUESTY_EXPECTED_ACCOUNT_ID:ACCOUNT_ID,GUESTY_CONTROLLED_EXECUTION_START:start,GUESTY_CONTROLLED_EXECUTION_DEADLINE:cutoff}),
  requiredSecretBindings:Object.freeze(["GUESTY_OPEN_API_CLIENT_ID","GUESTY_OPEN_API_CLIENT_SECRET","GUESTY_CONTROLLED_INQUIRY_ACCESS_TOKEN"]),
  gateChanges:GATE_CHANGES,uploadAuthorized:false,deployAuthorized:false,inquiryAuthorized:false});
}
export function verifyDisabledSources(sources){
 for(const {path,from,to} of GATE_CHANGES){
  const s=sources?.[path];
  if(typeof s!=="string"||s.split(from).length!==2||s.includes(to))throw Error("default_gate_not_disabled");
 }
 return true;
}
