import assert from "node:assert/strict";
import {requestGuestyOpenApiToken,OPEN_API_TOKEN_ENDPOINT} from "../cloudflare/guesty-open-api-auth.js";
import {authFailure,quoteReadUrl,retrieveControlledQuote,QUOTE_FAILURES} from "../cloudflare/guesty-controlled-quote-read.js";
import {restrictControlledTransport,boundedSignal} from "../cloudflare/guesty-nonblocking-activation-policy.js";
import {V2_ID} from "./v2-inquiry-identity.mjs";
import {TEST_BOOKING} from "./controlled-guesty-quote.mjs";
import {freshFlags} from "./v2-pinned-builds.mjs";
import {buildControlledApproval,invokeControlledInquiry,ISOLATED_INQUIRY_URL} from "./controlled-inquiry-invocation.mjs";
import {parseHandoff,WORKER_OAUTH_MODE} from "../cloudflare/guesty-v2-ephemeral-auth.js";
import {executeWithInjectedTransport} from "../cloudflare/guesty-nonblocking-execution-candidate.js";
import {retrieveV3Reservation} from "../cloudflare/guesty-nonblocking-runtime-candidate.js";
const now=Date.parse(V2_ID.expiresAt)-600000,start=new Date(now-1000).toISOString(),cutoff=new Date(now+899000).toISOString();
// End must be before quote expiration; use an earlier fixture.
const time=Date.parse(V2_ID.expiresAt)-3600000,begin=new Date(time-1000).toISOString(),end=new Date(time+899000).toISOString();
const env={...freshFlags({mode:"inquiry",start:begin,cutoff:end,now:time-2000}),GUESTY_OPEN_API_CLIENT_ID:"fixture+&= space",GUESTY_OPEN_API_CLIENT_SECRET:"fixture%&=+ secret"};
const approval=buildControlledApproval({record:{...V2_ID},expectedQuoteId:V2_ID.quoteId,expectedRatePlanId:V2_ID.ratePlanId,expectedTotalCents:V2_ID.totalCents,requestId:V2_ID.requestId,guest:{email:"test@example.invalid",phone:"+14165550100"},runId:"123",deadline:end,now:time});
let calls=0;
const wrap=(transport,clock=()=>time)=>restrictControlledTransport({env,approval,transport,clock});
const response=()=>({ok:true,status:200,json:async()=>({access_token:"fixture-token",expires_in:3600})});
const request=wrap(async(url,o)=>{calls++;assert.equal(url,OPEN_API_TOKEN_ENDPOINT);assert.equal(o.method,"POST");assert.equal(o.redirect,"manual");assert.equal(new URLSearchParams(o.body).get("client_secret"),env.GUESTY_OPEN_API_CLIENT_SECRET);assert.ok(o.signal);return response();});
const auth=await requestGuestyOpenApiToken({env,now:time,transport:(url,o)=>request(url,{...o,redirect:"error"})});
assert.equal(auth.ok,true);assert.equal(calls,1);
const duplicate=await requestGuestyOpenApiToken({env,now:time,transport:(url,o)=>request(url,{...o,redirect:"error"})});assert.equal(authFailure(duplicate),"quote_auth_transport_sequence");assert.equal(calls,1);
for(const [field,mutate] of [
 ["redirect",o=>({...o,redirect:"follow"})],
 ["method",o=>({...o,method:"GET"})],
 ["body",o=>({...o,body:null})],
 ["content_type",o=>({...o,headers:{}})],
 ["keys",o=>({...o,body:o.body+"&scope=open-api"})],
 ["grant",o=>({...o,body:o.body.replace("client_credentials","password")})],
 ["scope",o=>({...o,body:o.body.replace("open-api","other")})],
 ["client_id",o=>({...o,body:o.body.replace(/client_id=[^&]*/,"client_id=bad")})],
 ["client_secret",o=>({...o,body:o.body.replace(/client_secret=[^&]*/,"client_secret=bad")})]
]){
 let n=0;const guard=wrap(async()=>{n++;return response()});const result=await requestGuestyOpenApiToken({env,transport:(url,o)=>guard(url,mutate({...o,redirect:"error"}))});
 assert.equal(authFailure(result),"quote_auth_transport_"+field);assert.ok(QUOTE_FAILURES.includes(authFailure(result)));assert.equal(n,0);assert.ok(!JSON.stringify(result).includes(env.GUESTY_OPEN_API_CLIENT_SECRET));
}
for(const [name,expected] of [["Error","network_failure"],["TimeoutError","network_timeout"],["AbortError","network_timeout"]]){
 let n=0;const guard=wrap(async()=>{n++;const e=Error("sensitive fixture");e.name=name;throw e;});const result=await requestGuestyOpenApiToken({env,transport:(url,o)=>guard(url,{...o,redirect:"error"})});assert.equal(authFailure(result),"quote_auth_transport_"+expected);assert.equal(n,1);assert.ok(!JSON.stringify(result).includes("sensitive fixture"));
 await requestGuestyOpenApiToken({env,transport:(url,o)=>guard(url,{...o,redirect:"error"})});assert.equal(n,1);
}
for(const status of [301,302,307,308]){
 let requests=0;
 const guard=wrap(async(url,options)=>{
  requests++;
  assert.equal(url,OPEN_API_TOKEN_ENDPOINT);
  assert.equal(options.redirect,"manual");
  return {ok:false,status,json:async()=>assert.fail("redirect body must remain unread")};
 });
 const authenticate=()=>requestGuestyOpenApiToken({env,transport:(url,o)=>guard(url,{...o,redirect:"error"})});
 assert.equal(authFailure(await authenticate()),"quote_auth_transport_redirect");
 assert.equal(authFailure(await authenticate()),"quote_auth_transport_sequence");
 assert.equal(requests,1);
}
for(const status of [401,403,429,503]){const guard=wrap(async()=>({ok:false,status,json:async()=>({error:"private"})}));const result=await requestGuestyOpenApiToken({env,transport:(url,o)=>guard(url,{...o,redirect:"error"})});assert.equal(authFailure(result),status===503?"quote_auth_5xx":"quote_auth_"+status);}
const original=AbortSignal.timeout;try{AbortSignal.timeout=undefined;const timer=boundedSignal(1000);assert.ok(timer.signal instanceof AbortSignal);timer.dispose();const guard=wrap(async()=>response());assert.equal((await requestGuestyOpenApiToken({env,transport:(url,o)=>guard(url,{...o,redirect:"error"})})).ok,true);}finally{AbortSignal.timeout=original;}

let runnerRequests=0;
// Exercise the actual post-OAuth quote helper through the Worker policy.
const nativeTimeout=AbortSignal.timeout;
try {
 AbortSignal.timeout=undefined;
 for(const status of [200,302,403]){
  const seen=[];
  const quote={_id:approval.quoteId,accountId:TEST_BOOKING.accountId,unitTypeId:TEST_BOOKING.listingId,
   checkInDateLocalized:TEST_BOOKING.checkIn,checkOutDateLocalized:TEST_BOOKING.checkOut,
   guestsCount:TEST_BOOKING.guests,status:"valid",createdAt:new Date(time-1000).toISOString(),expiresAt:approval.quoteExpiresAt,
   rates:{ratePlans:[{ratePlan:{_id:approval.ratePlanId,money:{currency:"CAD",invoiceItems:[{amount:approval.totalCents/100}]}}}]}};
  const guard=wrap(async(url,options)=>{
   seen.push(url);
   if(url===OPEN_API_TOKEN_ENDPOINT)return response();
   assert.equal(url,quoteReadUrl(approval.quoteId));
   assert.equal(options.method,"GET");
   assert.equal(options.redirect,"manual");
   assert.equal(options.body,undefined);
   assert.equal(new Headers(options.headers).get("authorization"),"Bearer fixture-token");
   assert.ok(options.signal instanceof AbortSignal);
   return {ok:status===200,status,json:async()=>{assert.notEqual(status,302);return quote;}};
  });
  const auth=await requestGuestyOpenApiToken({env,transport:(url,o)=>guard(url,{...o,redirect:"error"})});
  assert.equal(auth.ok,true);
  const read=()=>retrieveControlledQuote({id:approval.quoteId,account:TEST_BOOKING.accountId,
   getToken:async()=>auth.accessToken,transport:guard,clock:()=>time});
  if(status===200)assert.deepEqual(await read(),quote);
  else await assert.rejects(read,{message:status===302?"quote_read_redirect":"quote_read_403"});
  await assert.rejects(read,{message:"quote_read_transport"});
  assert.deepEqual(seen,[OPEN_API_TOKEN_ENDPOINT,quoteReadUrl(approval.quoteId)]);
 }
 const id="b".repeat(24);
 const body={quoteId:approval.quoteId,ratePlanId:approval.ratePlanId,status:"inquiry",
  ignoreCalendar:false,ignoreTerms:false,ignoreBlocks:false,
  guest:{firstName:"Zyen",lastName:"Test",email:approval.guestEmail,phones:[approval.guestPhone]}};
 const methods=[];
 const mock=async(url,options)=>{
  methods.push(options.method);
  assert.ok(options.signal instanceof AbortSignal);
  assert.equal(options.redirect,"error");
  if(options.method==="POST"){
   assert.equal(url,"https://open-api.guesty.com/v1/reservations-v3/quote");
   assert.deepEqual(JSON.parse(options.body),body);
   return new Response(JSON.stringify({_id:id}),{status:201});
  }
  assert.equal(new URL(url).searchParams.get("reservationIds[]"),id);
  return new Response(JSON.stringify([{_id:id}]));
 };
 await executeWithInjectedTransport({body,token:"fixture-token",transport:mock});
 assert.deepEqual(await retrieveV3Reservation({id,getToken:async()=>"fixture-token",transport:mock}),{_id:id});
 assert.deepEqual(methods,["POST","GET"]);
} finally {
 AbortSignal.timeout=nativeTimeout;
}
console.log("PASS: one bounded quote GET after OAuth on the Worker fallback, with redirects closed and HTTP 403 preserved");
const workerIngressToken="x".repeat(64);
const runnerResult=await invokeControlledInquiry({
 approval,token:workerIngressToken,deadline:end,now:()=>time,
 transport:async(url,options)=>{
  runnerRequests++;
  assert.equal(url,ISOLATED_INQUIRY_URL);
  const request=new Request(url,options);
  assert.equal(request.headers.get("Authorization"),"Bearer "+workerIngressToken);
  assert.equal(parseHandoff({request,env:{GUESTY_V2_AUTH_MODE:WORKER_OAUTH_MODE},approval,now:time}),null);
  const body=await request.text();
  assert.deepEqual(JSON.parse(body),approval);
  for(const secret of [workerIngressToken,env.GUESTY_OPEN_API_CLIENT_ID,env.GUESTY_OPEN_API_CLIENT_SECRET,"fixture-token"])assert.ok(!body.includes(secret));
  return {status:202,json:async()=>({state:"manual_review",auditRecorded:true,reconciled:true,retryAutomatically:false})};
 }
});
assert.equal(runnerRequests,1);
assert.deepEqual(runnerResult,{state:"manual_review",auditRecorded:true,reconciled:true,retryAutomatically:false});
console.log("PASS: actual OAuth helper through V2 restricted transport, encoding, policy fields, no retries, bounded signal fallback and sanitized network/status diagnostics");
