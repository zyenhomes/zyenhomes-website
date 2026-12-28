import assert from "node:assert/strict";
import {buildControlledApproval,invokeControlledInquiry,safeControlledInvocationFailure,verifyControlledDeployment,ISOLATED_INQUIRY_URL,RECOVERY_VERSION} from "./controlled-inquiry-invocation.mjs";
import {parseControlledApprovalRequest} from "../cloudflare/guesty-nonblocking-controlled-request.js";
import {DISABLED_FLAGS} from "../cloudflare/guesty-nonblocking-controlled-guard.js";
import {TEST_BOOKING} from "./controlled-guesty-quote.mjs";
import {DB,TARGET} from "./nonblocking-upload-preflight.mjs";
const now=Date.parse("2026-11-28T12:00:00Z"),deadline=new Date(now+180000).toISOString();
const quoteId="1234567890abcdef12345678",candidate="11111111-1111-4111-8111-111111111111";
const input={record:{quoteId,ratePlanId:"rate-1",currency:"CAD",totalCents:157950,expiresAt:new Date(now+600000).toISOString()},
 expectedQuoteId:quoteId,expectedRatePlanId:"rate-1",expectedTotalCents:157950,
 guest:{email:"test@example.invalid",phone:"+14165550100"},runId:"123456",deadline,now};
const a=buildControlledApproval(input),env={GUESTY_CONTROLLED_EXECUTION_DEADLINE:deadline};
assert.equal(a.expiresAt,deadline);
assert.equal(a.ratePlanId,"rate-1");
const request=body=>new Request("https://test.invalid/internal/inquiry-test",{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(body)});
assert.deepEqual(await parseControlledApprovalRequest(request(a),env,now),a);
for(const bad of [{...a,unexpected:true},{...a,expiresAt:new Date(now+181000).toISOString()},
 {...a,quoteId:"bad"},{...a,guestEmail:"x".repeat(4100)}])
 await assert.rejects(()=>parseControlledApprovalRequest(request(bad),env,now));
await assert.rejects(()=>parseControlledApprovalRequest(request(a),{GUESTY_CONTROLLED_EXECUTION_DEADLINE:"bad"},now));
await assert.rejects(()=>parseControlledApprovalRequest(new Request("https://test.invalid",{method:"POST",body:JSON.stringify(a)}),env,now));
for(const extra of [{expectedQuoteId:"bad"},{expectedRatePlanId:"other"},{expectedTotalCents:1},
 {deadline:new Date(now+10000).toISOString()},{deadline:new Date(now+900001).toISOString()}])
 assert.throws(()=>buildControlledApproval({...input,...extra}));
let calls=0;
const token="x".repeat(64);
const result=await invokeControlledInquiry({approval:a,token,deadline,now:()=>now,transport:async(url,options)=>{
 calls++;assert.equal(url,ISOLATED_INQUIRY_URL);assert.equal(options.method,"POST");assert.equal(options.redirect,"error");
 assert.equal(options.headers.Authorization,"Bearer "+token);assert.deepEqual(JSON.parse(options.body),a);
 return {status:202,json:async()=>({state:"manual_review",auditRecorded:true,reconciled:true,retryAutomatically:false})};
}});
assert.equal(result.reconciled,true);assert.equal(calls,1);
for(const response of [null,{status:403,json:async()=>({state:"blocked"})},
 {status:202,json:async()=>({state:"manual_review",auditRecorded:true,reconciled:false,retryAutomatically:false})}]){
 calls=0;await assert.rejects(()=>invokeControlledInquiry({approval:a,token,deadline,now:()=>now,transport:async()=>{
 calls++;if(!response)throw Error("timeout");return response;
 }}),/do_not_retry/);assert.equal(calls,1);
}
calls=0;await assert.rejects(()=>invokeControlledInquiry({approval:a,token,deadline,now:()=>now+180000,transport:async()=>{calls++;}}));
assert.equal(calls,0);

const account="a".repeat(32),root="https://api.cloudflare.com/client/v4/accounts/"+account+"/workers/scripts/"+TARGET;
const plain=(name,text)=>({name,type:"plain_text",text});
function bindings(live){
 return [{name:"ISOLATED_BOOKING_DB",type:"d1",id:DB},
  ...DISABLED_FLAGS.map(k=>plain(k,"false")),
  plain("GUESTY_ISOLATED_INQUIRY_TEST_ENABLED",live?"true":"false"),
  plain("GUESTY_TEST_MODE",live?"controlled_live":"disabled"),
  ...(live?[plain("GUESTY_OPEN_API_AUTH_ENABLED","true"),plain("GUESTY_EXPECTED_ACCOUNT_ID",TEST_BOOKING.accountId),
  plain("GUESTY_CONTROLLED_EXECUTION_DEADLINE",deadline),{name:"GUESTY_CONTROLLED_INQUIRY_ACCESS_TOKEN",type:"secret_text"}]:[])];
}
function fixture(){
 const live=bindings(true),safe=bindings(false);
 const deployment={versions:[{version_id:candidate,percentage:100}],created_on:new Date(now).toISOString()};
 const transport=async(url,opts)=>{
  assert.equal(opts.method,"GET");assert.equal(opts.redirect,"error");
  const result=url===root+"/deployments"?[deployment]:url===root+"/versions/"+candidate?{id:candidate,resources:{bindings:live}}:
   url===root+"/versions/"+RECOVERY_VERSION?{id:RECOVERY_VERSION,resources:{bindings:safe}}:null;
  assert.ok(result);return {ok:true,json:async()=>({success:true,result})};
 };
 return {live,safe,deployment,transport};
}
let f=fixture();
assert.deepEqual(await verifyControlledDeployment({account,token,candidate,transport:f.transport,now}),{candidate,deadline});
for(const mutate of [f=>f.deployment.versions[0].percentage=50,
 f=>f.live[0].id="production",f=>f.live.push({name:"OTHER_DB",type:"d1",id:DB}),
 f=>f.live.find(x=>x.name==="BOOKING_REQUESTS_ENABLED").text="true",
 f=>f.safe.find(x=>x.name==="GUESTY_TEST_MODE").text="live",
 f=>f.live.find(x=>x.name==="GUESTY_CONTROLLED_EXECUTION_DEADLINE").text="invalid",
 f=>f.live.find(x=>x.name==="GUESTY_CONTROLLED_INQUIRY_ACCESS_TOKEN").type="plain_text"]){
 f=fixture();mutate(f);await assert.rejects(()=>verifyControlledDeployment({account,token,candidate,transport:f.transport,now}));
}
console.log("PASS: controlled invocation exact approval, absolute deadline and bounded authenticated body");
console.log("PASS: exact active isolated candidate, disabled recovery and binding verification");
console.log("PASS: one invocation only, no automatic retry after timeout or uncertain result");

const {authorizeInquiry,assertPreparedInquiry}=await import("./authorize-controlled-inquiry.mjs");
const {APPROVED_QUOTE}=await import("./authorize-controlled-booking.mjs");
const {EXISTING_CANDIDATE}=await import("./verify-nonblocking-uploaded-version.mjs");
const head="b".repeat(40),before=Date.parse(APPROVED_QUOTE.expiresAt)-600000;
const approvalEnv={GITHUB_SHA:head,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/fast-track/nonblocking-inquiry",GITHUB_RUN_ATTEMPT:"1",APPROVAL:"EXECUTE_ONE_CONTROLLED_INQUIRY "+head+" "+candidate+" "+APPROVED_QUOTE.quoteId+" "+APPROVED_QUOTE.ratePlanId+" "+APPROVED_QUOTE.totalCents};
assert.equal(authorizeInquiry(approvalEnv,head,before).candidate,candidate);
assert.equal(assertPreparedInquiry(APPROVED_QUOTE,before),true);
for(const patch of [{GITHUB_RUN_ATTEMPT:"2"},{GITHUB_REF:"refs/heads/main"},{GITHUB_EVENT_NAME:"pull_request"},{APPROVAL:approvalEnv.APPROVAL.replace(candidate,EXISTING_CANDIDATE)},{APPROVAL:approvalEnv.APPROVAL.replace(candidate,RECOVERY_VERSION)},{APPROVAL:approvalEnv.APPROVAL.replace("166140","166141")}])assert.throws(()=>authorizeInquiry({...approvalEnv,...patch},head,before));
assert.throws(()=>authorizeInquiry(approvalEnv,head,Date.parse(APPROVED_QUOTE.expiresAt)));
assert.throws(()=>assertPreparedInquiry({...APPROVED_QUOTE,totalCents:1},before));
assert.throws(()=>buildControlledApproval({...input,deadline:new Date(now+119000).toISOString()}));
f=fixture();
await assert.rejects(()=>verifyControlledDeployment({account,token,candidate:EXISTING_CANDIDATE,transport:f.transport,now}));
console.log("PASS: existing quote-specific authorization, disabled candidates rejected, minimum execution window");

await assert.rejects(()=>invokeControlledInquiry({approval:a,token,deadline,now:()=>now,transport:async()=>({status:401,json:async()=>({code:"NOT_AUTHORIZED",secret:"never_log"})})}),/do_not_retry:401:NOT_AUTHORIZED/);
await assert.rejects(()=>invokeControlledInquiry({approval:a,token,deadline,now:()=>now,transport:async()=>({status:403,json:async()=>({reason:"secret-value"})})}),/do_not_retry:403:unclassified/);

for(const [failureStage,suffix] of [["submission_window",":submission_window"],["private diagnostic",""]]){
 const message="controlled_invocation_not_reconciled_do_not_retry:202:submission_window_elapsed"+suffix;
 assert.equal(safeControlledInvocationFailure(message),message);
 let invocations=0;
 await assert.rejects(()=>invokeControlledInquiry({approval:a,token,deadline,now:()=>now,transport:async()=>{
  invocations++;
  return {status:202,json:async()=>({state:"manual_review",auditRecorded:true,reconciled:false,
   reason:"submission_window_elapsed",failureStage,retryAutomatically:false})};
 }}),{message});
 assert.equal(invocations,1);
}
console.log("PASS: allowlisted Worker failure stages survive runner reporting without retry");
assert.equal(safeControlledInvocationFailure("controlled_invocation_not_reconciled_do_not_retry:202:submission_window_elapsed:private diagnostic"),undefined);
