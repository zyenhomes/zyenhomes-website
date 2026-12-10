import assert from "node:assert/strict";
import {makeEphemeralInvocation} from "./v2-github-ephemeral-invocation.mjs";
import {parseHandoff,validateHandoff,HANDOFF_HEADER,HANDOFF_MODE,WORKER_OAUTH_MODE} from "../cloudflare/guesty-v2-ephemeral-auth.js";
import {restrictControlledTransport} from "../cloudflare/guesty-nonblocking-activation-policy.js";
import {freshFlags} from "./v2-pinned-builds.mjs";
import {V2_ID} from "./v2-inquiry-identity.mjs";
import {buildControlledApproval,ISOLATED_INQUIRY_URL} from "./controlled-inquiry-invocation.mjs";
import {verifyHandoffPrivacy} from "./v2-handoff-privacy.mjs";
import {quoteReadUrl} from "../cloudflare/guesty-controlled-quote-read.js";
const now=Date.parse(V2_ID.expiresAt)-3600000,start=new Date(now-1000).toISOString(),cutoff=new Date(now+899000).toISOString();
const env={...freshFlags({mode:"inquiry",start,cutoff,now:now-2000}),GUESTY_V2_AUTH_MODE:HANDOFF_MODE,GUESTY_OPEN_API_CLIENT_ID:"fixture",GUESTY_OPEN_API_CLIENT_SECRET:"fixture-secret"};
const approval=buildControlledApproval({record:V2_ID,expectedQuoteId:V2_ID.quoteId,expectedRatePlanId:V2_ID.ratePlanId,expectedTotalCents:V2_ID.totalCents,requestId:V2_ID.requestId,guest:{email:"test@example.invalid",phone:"+14165550100"},runId:"123",deadline:cutoff,now});
const token="fixture-access-token-123456",workerToken="x".repeat(64),expiresAt=Date.parse(approval.expiresAt),h=validateHandoff({token,expiresAt,approval,now});
const req=new Request(ISOLATED_INQUIRY_URL,{headers:{[HANDOFF_HEADER]:token,"X-Zyen-Guesty-Access-Expires":String(expiresAt)}});
assert.throws(()=>parseHandoff({request:req,env,approval,now}));assert.deepEqual(parseHandoff({request:req,env,approval,now,enabled:true}),h);
assert.throws(()=>parseHandoff({request:req,env:{},approval,now,enabled:true}));assert.throws(()=>validateHandoff({token,expiresAt:now,approval,now}));assert.throws(()=>validateHandoff({token:"bad\nvalue",expiresAt,approval,now}));

for(const mode of [undefined,WORKER_OAUTH_MODE]){
 const env={GUESTY_V2_AUTH_MODE:mode};
 assert.equal(parseHandoff({request:new Request(ISOLATED_INQUIRY_URL),env,approval,now}),null);
 for(const header of [HANDOFF_HEADER,"X-Zyen-Guesty-Access-Expires"]){
  assert.throws(()=>parseHandoff({request:new Request(ISOLATED_INQUIRY_URL,{headers:{[header]:token}}),env,approval,now}),/handoff_unexpected/);
 }
}
for(const mode of [null,"","worker-oauth","github-ephemeral"]){
 assert.throws(()=>parseHandoff({request:new Request(ISOLATED_INQUIRY_URL),env:{GUESTY_V2_AUTH_MODE:mode},approval,now}),/auth_mode_invalid/);
}
// The settings-only exercise evidence cannot authorize bearer handoff.
for(const observability of [undefined,null,{}]){
 assert.throws(()=>verifyHandoffPrivacy({observability,logpush:false,tail_consumers:[],
  privacyEvidence:"omitted_after_acknowledged_patch"}),/handoff_privacy_unverified/);
}
let calls=[];const invocation=makeEphemeralInvocation({env,approval,workerToken,clock:()=>now,enabled:true,transport:async(url,o)=>{calls.push(url);assert.equal(o.redirect,"error");if(url.endsWith("/oauth2/token"))return {ok:true,json:async()=>({access_token:token,expires_in:3600})};assert.equal(url,ISOLATED_INQUIRY_URL);assert.equal(o.headers[HANDOFF_HEADER],token);assert.ok(!o.body.includes(token));return {status:202,json:async()=>({state:"manual_review",auditRecorded:true,reconciled:true,retryAutomatically:false})}}});
assert.equal((await invocation()).reconciled,true);await assert.rejects(invocation);assert.equal(calls.length,2);
await assert.rejects(makeEphemeralInvocation({env,approval,workerToken,enabled:false,transport:async()=>{throw Error("must not call")},clock:()=>now}));
let outbound=0;const guard=restrictControlledTransport({env,approval,handoff:h,clock:()=>now,transport:async()=>{outbound++;return {ok:true,status:200,json:async()=>({})}}});
const opts={method:"GET",redirect:"error",headers:{Authorization:"Bearer "+token}};
await assert.rejects(()=>guard("https://open-api.guesty.com/oauth2/token",{...opts,method:"POST"}));await assert.rejects(()=>guard(quoteReadUrl(V2_ID.quoteId),{...opts,headers:{Authorization:"Bearer wrong"}}));assert.equal(outbound,0);
await guard(quoteReadUrl(V2_ID.quoteId),opts);await assert.rejects(()=>guard(quoteReadUrl(V2_ID.quoteId),opts));assert.equal(outbound,1);
console.log("PASS: disabled-by-default ephemeral handoff, one OAuth and invocation, strict token expiry, no Worker OAuth, exact bearer and quote restriction");
