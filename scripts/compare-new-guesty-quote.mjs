import {claimComparison} from "./claim-guesty-comparison.mjs";
// Diagnostic only. No persistence, inquiry, payment or deployment.
import {requestGuestyOpenApiToken,OPEN_API_TOKEN_ENDPOINT} from "../cloudflare/guesty-open-api-auth.js";
import {authFailure,QUOTE_QUERY,quoteReadUrl,quoteHttpFailure,inspectRetrievedQuote,parseRetrievedQuote} from "../cloudflare/guesty-controlled-quote-read.js";
import {TEST_BOOKING as b,createControlledQuote,validateControlledQuote} from "./controlled-guesty-quote.mjs";
const CREATE="https://open-api.guesty.com/v1/quotes"+QUOTE_QUERY;
export function authorizeComparison(env,head){
 if(!/^[a-f0-9]{40}$/.test(head??"")||env.GITHUB_SHA!==head||env.GITHUB_EVENT_NAME!=="workflow_dispatch"||env.GITHUB_REF!=="refs/heads/fast-track/nonblocking-inquiry"||env.GITHUB_RUN_ATTEMPT!=="1"||env.APPROVAL!=="COMPARE_ONE_NEW_GUESTY_QUOTE "+head)throw Error("comparison_not_authorized");
}
export function makeComparisonSession({env,head,transport,claimTransport,clock=Date.now,report=console.log}){
 let used=false;
 return async function run(){
  authorizeComparison(env,head);
  if(used)throw Error("comparison_already_consumed");
  used=true;
  if(typeof transport!=="function")throw Error("comparison_transport_missing");
  await claimComparison({env,head,transport:claimTransport});
  report("PASS: durable single-use authorization consumed");
  let calls=0;
  const auth=await requestGuestyOpenApiToken({env:{GUESTY_OPEN_API_AUTH_ENABLED:"true",GUESTY_OPEN_API_CLIENT_ID:env.GUESTY_OPEN_API_CLIENT_ID,GUESTY_OPEN_API_CLIENT_SECRET:env.GUESTY_OPEN_API_CLIENT_SECRET},now:clock(),transport:async(url,o)=>{
   if(calls!==0||url!==OPEN_API_TOKEN_ENDPOINT||o.method!=="POST")throw Error("comparison_transport_denied");
   calls++;return transport(url,{...o,redirect:"error",signal:AbortSignal.timeout(15000)});
  }});
  if(!auth.ok)throw Error(authFailure(auth));
  if(/\s/.test(auth.accessToken)||clock()+60000>=auth.expiresAt)throw Error("comparison_token_invalid");
  report("PASS: one OAuth exchange");
  let createdRaw;
  let created;
  try{created=await createControlledQuote({token:auth.accessToken,now:clock,transport:async(url,o)=>{
   if(calls!==1||url!==CREATE||o.method!=="POST"||o.redirect!=="error"||clock()+60000>=auth.expiresAt)throw Error("comparison_transport_denied");
   calls++;
   const response=await transport(url,o);
   if(!response?.ok)throw Error("comparison_create_"+quoteHttpFailure(response?.status));
   try{createdRaw=await response.json();}catch{throw Error("comparison_create_json_invalid");}
   return {ok:true,json:async()=>createdRaw};
  }});}catch{
   // The POST may have succeeded. Never retry or infer a quote identity.
   report(JSON.stringify({stage:"create",outcome:"unverified_do_not_retry",writeAuthorized:false}));
   throw Error("comparison_create_unverified_do_not_retry");
  }
  const creation=inspectRetrievedQuote(createdRaw,{id:created.quoteId,account:b.accountId,now:clock(),expected:created});
  report(JSON.stringify({stage:"create",diagnostics:creation,previousPriceMatches:created.totalCents===166140,quoteId:created.quoteId,totalCents:created.totalCents,currency:created.currency,expiresAt:created.expiresAt}));
  if(!creation.shapeValid||!Object.values(creation.checks).every(Boolean)||creation.status!=="valid"||!creation.financialValidated||clock()+60000>=Math.min(auth.expiresAt,Date.parse(created.expiresAt)))throw Error("comparison_creation_invalid_do_not_retry");
  if(calls!==2)throw Error("comparison_transport_denied");
  calls++;
  let response;
  try{response=await transport(quoteReadUrl(created.quoteId),{method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),headers:{Authorization:"Bearer "+auth.accessToken,Accept:"application/json"}});}catch{throw Error("comparison_read_transport_do_not_retry");}
  if(!response?.ok)throw Error(quoteHttpFailure(response?.status));
  let raw;try{raw=await response.json();}catch{throw Error("quote_read_json_invalid");}
  const read=inspectRetrievedQuote(raw,{id:created.quoteId,account:b.accountId,now:clock(),expected:created});
  const fields=["_id","accountId","unitTypeId","checkInDateLocalized","checkOutDateLocalized","guestsCount","status","createdAt","expiresAt","rates"];
  const cq=createdRaw?.results??createdRaw,rq=raw?.results??raw;
  const structure=Object.fromEntries(fields.map(k=>[k,{created:Object.hasOwn(cq,k),retrieved:!!rq&&typeof rq==="object"&&Object.hasOwn(rq,k)}]));
  report(JSON.stringify({stage:"retrieve",diagnostics:read,structure,writeAuthorized:false}));
  const validated=validateControlledQuote(parseRetrievedQuote(raw,{id:created.quoteId,account:b.accountId,now:clock(),expected:created,httpStatus:response.status}),clock());
  for(const k of ["quoteId","ratePlanId","currency","totalCents","expiresAt"])if(validated[k]!==created[k])throw Error("comparison_mismatch_"+k);
  return Object.freeze({requests:calls,quoteId:created.quoteId,totalCents:created.totalCents,currency:created.currency,expiresAt:created.expiresAt,previousPriceMatches:created.totalCents===166140,writeAuthorized:false});
 };
}
