import assert from "node:assert/strict";
import {freshInquiryFailureCode,waitForInquiryStart} from "./execute-fresh-controlled-inquiry.mjs";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {APPROVED_FRESH_PLATER_JAN13_QUOTE,VERIFIED_FRESH_QUOTE} from "./controlled-booking-identity.mjs";
import {BASELINE_VERSION} from "./nonblocking-upload-preflight.mjs";
import {DISABLED_ACTIVE} from "./controlled-activation-release-plan.mjs";
import {CONTROLLED_REQUEST_ID,FRESH_BOOKING_QUOTE_TEST_KEY,PLATER_JAN13_REQUEST_ID} from "./controlled-booking-record.mjs";

import {FRESH_PLATER_JAN13_QUOTE_ONLY_TEST_KEY} from "./controlled-guesty-quote-claim.mjs";
import {PLATER_JAN13_TEST_BOOKING,TEST_BOOKING} from "./controlled-guesty-quote.mjs";
const dir=process.argv[2];
const receipt=JSON.parse(readFileSync(join(dir,"build-receipt.json"),"utf8"));
const plater=receipt.mode==="plater-inquiry-worker-oauth";
const quote=plater?APPROVED_FRESH_PLATER_JAN13_QUOTE:VERIFIED_FRESH_QUOTE;
const bundle=readFileSync(join(dir,"bundle",receipt.entry));
const {runFreshInquirySequence}=await import(pathToFileURL(join(dir,"source","scripts","run-fresh-inquiry-sequence.mjs")));
const {V2_ID}=await import(pathToFileURL(join(dir,"source","scripts","v2-inquiry-identity.mjs")));
assert.equal(V2_ID.testKey,plater?FRESH_PLATER_JAN13_QUOTE_ONLY_TEST_KEY:FRESH_BOOKING_QUOTE_TEST_KEY,"staged Worker must look up the linked quote's exact audit key");
const start=Date.parse(receipt.flags.GUESTY_CONTROLLED_EXECUTION_START);
const cutoff=receipt.flags.GUESTY_CONTROLLED_EXECUTION_DEADLINE;
{
 let time=start-120000;
 const waits=[];
 const run=()=>waitForInquiryStart({start:receipt.flags.GUESTY_CONTROLLED_EXECUTION_START,cutoff,clock:()=>time,
  sleep:async ms=>{waits.push(ms);time+=ms;}});
 await run();
 assert.deepEqual(waits,[120050]);
 time=start-300001;
 await assert.rejects(run,/fresh_inquiry_start_not_ready/);
 time=Date.parse(cutoff)-360000;
 await assert.rejects(run,/fresh_inquiry_execution_window_unavailable/);
 assert.deepEqual(waits,[120050]);
 console.log("PASS: start check waits through early arrival and rejects unavailable windows");
}
for(const scenario of ["success","window already open","window too late","network","rejected","redacted","pre-post stop","deploy","unstable","audit","restore","wrong booking","bad bundle"]){
 let time=scenario==="window already open"?start+19149:scenario==="window too late"?Date.parse(cutoff)-360000:start-1000,approval;
 const calls=[],failures=[];
 const args={
  head:receipt.head,receipt,bundle:scenario==="bad bundle"?Buffer.from("wrong"):bundle,
  checksum:receipt.checksum,start:new Date(start).toISOString(),cutoff,
  guest:{email:"test@example.invalid",phone:"+14165550100"},runId:"123",token:"a".repeat(48),
  clock:()=>time,
  phase:async(name,action)=>{
   try{return await action();}catch(error){failures.push([name,freshInquiryFailureCode(error)]);throw error;}
  },
  preflight:async()=>{calls.push("read");return {activeVersion:DISABLED_ACTIVE,recoveryVersion:BASELINE_VERSION,
   attemptCount:scenario==="wrong booking"?1:0,record:quote};},
  waitForStart:async()=>{time=Math.max(time,start);},
  deploy:async plan=>{calls.push("deploy");assert.equal(plan.quoteId,quote.quoteId);if(scenario==="deploy")throw Error("deployment");},
  verifyBeforeInvocation:async()=>{calls.push("stable");return scenario!=="unstable";},
  transport:async(url,options)=>{
   calls.push("invoke");
   assert.equal(new URL(url).pathname,"/internal/inquiry-test");
   assert.equal(options.method,"POST");
   approval=JSON.parse(options.body);
   assert.equal(approval.requestId,plater?PLATER_JAN13_REQUEST_ID:CONTROLLED_REQUEST_ID);
   assert.equal(approval.propertyId,plater?"109-plater":"149-tyrolean");
   assert.equal(approval.listingId,(plater?PLATER_JAN13_TEST_BOOKING:TEST_BOOKING).listingId);
   assert.equal(approval.quoteId,quote.quoteId);
   assert.equal(approval.quoteExpiresAt,quote.expiresAt);
   if(scenario==="network")throw Error("network");
   if(scenario==="pre-post stop")return {status:202,json:async()=>({state:"manual_review",failureStage:"submission_window",reason:"submission_window_elapsed",auditRecorded:true,reconciled:false,retryAutomatically:false})};
   if(scenario==="rejected"||scenario==="redacted")return {status:403,json:async()=>({code:scenario==="rejected"?"NOT_AUTHORIZED":"test@example.invalid"})};
   return {status:202,json:async()=>({state:"manual_review",auditRecorded:true,reconciled:true,retryAutomatically:false})};
  },
  verifyAudit:async a=>{calls.push("audit");assert.deepEqual(a,approval);return scenario!=="audit";},
  restore:async version=>{calls.push("restore");assert.equal(version,DISABLED_ACTIVE);},
  verifyDisabled:async version=>{calls.push("verify");assert.equal(version,DISABLED_ACTIVE);return scenario!=="restore";}
 };
 if(scenario==="success"||scenario==="window already open")assert.equal((await runFreshInquirySequence(args)).reconciled,true);
 else await assert.rejects(()=>runFreshInquirySequence(args),{
  message:({"bad bundle":"fresh_inquiry_build_mismatch","wrong booking":"activation_release_plan_invalid","window too late":"activation_release_plan_invalid",
   restore:"V2_RESTORE_NOT_VERIFIED_EMERGENCY_REQUIRED"})[scenario]??"v2_execution_failed_do_not_retry"
 });
 assert.deepEqual(failures,({
  network:[["invoke_one_controlled_inquiry","controlled_invocation_uncertain_do_not_retry"]],
  rejected:[["invoke_one_controlled_inquiry","controlled_invocation_not_reconciled_do_not_retry:403:NOT_AUTHORIZED"]],
  redacted:[["invoke_one_controlled_inquiry","controlled_invocation_not_reconciled_do_not_retry:403:unclassified"]],
  "pre-post stop":[["invoke_one_controlled_inquiry","controlled_invocation_not_reconciled_do_not_retry:202:submission_window_elapsed:submission_window"]],
  audit:[["verify_inquiry_audit","fresh_inquiry_audit_unverified"]]
 })[scenario]??[]);
 const normal=["read","deploy","stable","invoke","audit","restore","verify"];
 assert.deepEqual(calls,({
  "bad bundle":[],"wrong booking":["read"],"window too late":["read"],deploy:["read","deploy","restore","verify"],
  unstable:["read","deploy","stable","restore","verify"],network:["read","deploy","stable","invoke","restore","verify"],
  "pre-post stop":["read","deploy","stable","invoke","restore","verify"],
  rejected:["read","deploy","stable","invoke","restore","verify"],redacted:["read","deploy","stable","invoke","restore","verify"]
 })[scenario]??normal);
}
console.log("PASS: rebuilt quote artifact, one invocation, audit, rollback and fail-closed cases");

if(plater){
 const {createIsolatedRuntime}=await import(pathToFileURL(join(dir,"source","cloudflare","guesty-nonblocking-runtime-candidate.js")));
 const {quoteReadUrl}=await import(pathToFileURL(join(dir,"source","cloudflare","guesty-controlled-quote-read.js")));
 const now=Date.now;
 Date.now=()=>start;
 try{
  const env={...receipt.flags,ISOLATED_BOOKING_DB:{prepare(){assert.fail("unexpected D1 request")},batch(){assert.fail("unexpected D1 write")}},
   GUESTY_OPEN_API_CLIENT_ID:"offline-client",GUESTY_OPEN_API_CLIENT_SECRET:"offline-secret"};
  for(const booking of [PLATER_JAN13_TEST_BOOKING,TEST_BOOKING]){
   const requests=[];
   const fixture={_id:quote.quoteId,accountId:booking.accountId,unitTypeId:booking.listingId,
    checkInDateLocalized:booking.checkIn,checkOutDateLocalized:booking.checkOut,guestsCount:booking.guests,
    createdAt:new Date(start-1000).toISOString(),expiresAt:quote.expiresAt,
    rates:{ratePlans:[{ratePlan:{_id:quote.ratePlanId,money:{currency:quote.currency,invoiceItems:[{amount:quote.totalCents/100}]}}}]}};
   const runtime=createIsolatedRuntime(env,async(url,options)=>{
    requests.push([options.method,url]);
    if(options.method==="POST")return new Response(JSON.stringify({access_token:"fixture-token",expires_in:3600}));
    return new Response(JSON.stringify(fixture));
   });
   assert.ok(runtime);
   if(booking===PLATER_JAN13_TEST_BOOKING)
    assert.equal((await runtime.readQuote(quote.quoteId,quote)).status,"valid");
   else
    await assert.rejects(()=>runtime.readQuote(quote.quoteId,quote),/quote_read_identity_listing_invalid/);
   assert.deepEqual(requests,[["POST","https://open-api.guesty.com/oauth2/token"],["GET",quoteReadUrl(quote.quoteId)]]);
  }
 }finally{
  Date.now=now;
 }
 console.log("PASS: staged Plater Worker reads the pinned quote and rejects a Tyrolean listing");
}
