// Exercise the exact Wrangler bundle with synthetic records and an in-memory database.
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {pathToFileURL} from "node:url";
import {DatabaseSync} from "node:sqlite";
import {APPROVED_FRESH_PLATER_JAN13_QUOTE as quote,APPROVED_PLATER_JAN13_QUOTE as priorQuote,APPROVED_PLATER_JAN10_QUOTE as oldQuote} from "./controlled-booking-identity.mjs";
import {PLATER_JAN13_REQUEST_ID,PLATER_JAN10_REQUEST_ID} from "./controlled-booking-record.mjs";
import {PLATER_JAN13_TEST_BOOKING as booking} from "./controlled-guesty-quote.mjs";
import {FRESH_PLATER_JAN13_QUOTE_ONLY_TEST_KEY} from "./controlled-guesty-quote-claim.mjs";

const dir=process.argv[2];
const receipt=JSON.parse(readFileSync(join(dir,"build-receipt.json"),"utf8"));
assert.deepEqual([booking.checkIn,booking.checkOut],["2027-01-13","2027-01-15"]);
assert.equal(receipt.mode,"plater-inquiry-worker-oauth");
const {default:worker}=await import(pathToFileURL(join(dir,"bundle",receipt.entry)));
const {restrictControlledTransport}=await import(pathToFileURL(join(dir,"source","cloudflare","guesty-nonblocking-activation-policy.js")));
const {quoteReadUrl}=await import(pathToFileURL(join(dir,"source","cloudflare","guesty-controlled-quote-read.js")));
const {buildControlledApproval}=await import(pathToFileURL(join(dir,"source","scripts","controlled-inquiry-invocation.mjs")));
const endpoint="https://open-api.guesty.com";
const ingress="https://isolated.example.invalid/internal/inquiry-test";
const ingressToken="x".repeat(64), reservationId="b".repeat(24);
const now=Date.parse(receipt.flags.GUESTY_CONTROLLED_EXECUTION_START)+1000;
const guest={email:"test@example.invalid",phone:"+14165550100"};
const approval=buildControlledApproval({
 record:quote,expectedQuoteId:quote.quoteId,expectedRatePlanId:quote.ratePlanId,expectedTotalCents:quote.totalCents,
 requestId:PLATER_JAN13_REQUEST_ID,guest,runId:"123",deadline:receipt.flags.GUESTY_CONTROLLED_EXECUTION_DEADLINE,now
});
const deniedCalls=[];
const policy=restrictControlledTransport({
 env:{...receipt.flags,GUESTY_OPEN_API_CLIENT_ID:"fixture-client",GUESTY_OPEN_API_CLIENT_SECRET:"fixture-secret"},
 approval,clock:()=>now,transport:async(url,{method})=>{deniedCalls.push([method,url]);return Response.json({});}
});
await policy(endpoint+"/oauth2/token",{
 method:"POST",redirect:"error",headers:{"Content-Type":"application/x-www-form-urlencoded"},
 body:"grant_type=client_credentials&scope=open-api&client_id=fixture-client&client_secret=fixture-secret"
});
await policy(quoteReadUrl(quote.quoteId),{method:"GET",redirect:"error"});
await assert.rejects(()=>policy(endpoint+"/v1/reservations-v3/quote",{
 method:"POST",redirect:"error",body:JSON.stringify({
  quoteId:quote.quoteId,status:"inquiry",ratePlanId:quote.ratePlanId,ignoreCalendar:false,ignoreTerms:false,
  ignoreBlocks:false,guest:{firstName:"Zyen",lastName:"Test",email:"wrong@example.invalid",phones:[guest.phone]}
 })
}),{reason:"submission_policy_denied"});
assert.deepEqual(deniedCalls,[["POST",endpoint+"/oauth2/token"],["GET",quoteReadUrl(quote.quoteId)]]);
const migrationPaths=["migrations/0001_booking_requests.sql","migrations/0003_booking_request_guesty_quote_id.sql",
 "migrations/0004_guesty_inquiry_sync_claims.sql","migrations/0005_booking_request_idempotency.sql",
 "isolated-migrations/0001_controlled_quote_attempt.sql"];
const fixture={_id:quote.quoteId,accountId:booking.accountId,unitTypeId:booking.listingId,
 checkInDateLocalized:booking.checkIn,checkOutDateLocalized:booking.checkOut,guestsCount:booking.guests,
 createdAt:new Date(now-60000).toISOString(),expiresAt:quote.expiresAt,
 rates:{ratePlans:[{ratePlan:{_id:quote.ratePlanId,money:{currency:quote.currency,invoiceItems:[{amount:quote.totalCents/100}]}}}]}};
function seed(sqlite){
 for(const path of migrationPaths)sqlite.exec(readFileSync(join(dir,"source","cloudflare",path),"utf8"));
 sqlite.prepare(`INSERT INTO booking_requests (request_id,property_id,guest_name,guest_email,guest_phone,check_in,
  check_out,guests,quote_total_cents,guesty_quote_id) VALUES (?,'109-plater','Zyen Test',?,?,?,?,?,?,?)`)
  .run(PLATER_JAN13_REQUEST_ID,guest.email,guest.phone,booking.checkIn,booking.checkOut,booking.guests,quote.totalCents,quote.quoteId);
 sqlite.prepare(`INSERT INTO controlled_quote_attempts (test_key,run_id,commit_sha,state,quote_id,quote_expires_at,
  rate_plan_id,currency,total_cents) VALUES (?,?,?,'verified',?,?,?,?,?)`)
  .run(FRESH_PLATER_JAN13_QUOTE_ONLY_TEST_KEY,quote.sourceRun,quote.sourceCommit,quote.quoteId,quote.expiresAt,quote.ratePlanId,
   quote.currency,quote.totalCents);
}
function seedPriorClaim(sqlite){
 sqlite.prepare(`INSERT INTO booking_requests (request_id,property_id,guest_name,guest_email,guest_phone,
  check_in,check_out,guests,quote_total_cents,guesty_quote_id,guesty_sync_status,guesty_sync_attempt_count,guesty_sync_claim_token)
  VALUES (?,'109-plater','Zyen Test',?,?,'2027-01-10','2027-01-12',6,?,?,'processing',1,'prior-claim')`)
  .run(PLATER_JAN10_REQUEST_ID,guest.email,guest.phone,oldQuote.totalCents,oldQuote.quoteId);
}
function d1(sqlite){
 return {
  prepare(sql){return {bind(...args){
   const statement=sqlite.prepare(sql);
   return {
    first:async()=>statement.get(...args)??null,
    run:async()=>({success:true,meta:{changes:Number(statement.run(...args).changes)}}),
    batchResult(){
     const results=statement.all(...args);
     return {success:true,results,meta:{changes:sqlite.prepare("SELECT changes() AS n").get().n}};
    }
   };
  }};},
  async batch(statements){
   sqlite.exec("BEGIN");
   try{
    const results=statements.map(statement=>statement.batchResult());
    sqlite.exec("COMMIT");
    return results;
   }catch(error){
    sqlite.exec("ROLLBACK");
    throw error;
   }
  }
 };
}
function request(token=ingressToken,body=approval){
 return new Request(ingress,{method:"POST",headers:{Authorization:"Bearer "+token,"Content-Type":"application/json"},
  body:JSON.stringify(body)});
}
const realFetch=globalThis.fetch,realNow=Date.now;
try{
 Date.now=()=>now;
 for(const scenario of ["verified","quote_mismatch","upstream_503","lost_response","redirect","timeout"]){
  const sqlite=new DatabaseSync(":memory:");
  try{
   seed(sqlite);
   seedPriorClaim(sqlite);
   const prior=sqlite.prepare("SELECT * FROM booking_requests WHERE request_id=?");
   const priorBefore=prior.get(PLATER_JAN10_REQUEST_ID);
   const calls=[];
   globalThis.fetch=async(url,options)=>{
    const target=new URL(url);
    assert.equal(target.origin,endpoint);
    calls.push([options.method,target.pathname]);
    if(target.pathname==="/oauth2/token")return Response.json({access_token:"fixture-token",expires_in:3600});
    if(target.pathname.endsWith("/"+quote.quoteId))return Response.json(scenario==="quote_mismatch"?{...fixture,guestsCount:7}:fixture);
    if(target.pathname==="/v1/reservations-v3/quote"){
     const body=JSON.parse(options.body);
     assert.equal(options.method,"POST");
     assert.equal(body.quoteId,quote.quoteId);
     assert.equal(body.status,"inquiry");
     assert.equal(body.ratePlanId,quote.ratePlanId);
     assert.ok(["ignoreTerms","ignoreBlocks","ignoreCalendar"].every(key=>body[key]===false));
     assert.equal(options.redirect,"manual");
     if(scenario==="redirect")return new Response(null,{status:307,headers:{location:"https://redirect.example.invalid/"}});
     if(scenario==="timeout")throw new DOMException("synthetic timeout","TimeoutError");
     if(scenario==="lost_response")throw Error("synthetic disconnect after submission");
     if(scenario==="upstream_503")return Response.json({message:"fixture upstream error"},{status:503});
     return Response.json({reservationId,status:"inquiry",quoteId:quote.quoteId,unitTypeId:booking.listingId},{status:201});
    }
    assert.equal(target.pathname,"/v1/reservations-v3");
    assert.equal(target.searchParams.has("reservationIds"),false);
    assert.equal(target.searchParams.get("reservationIds[]"),reservationId);
    return Response.json([{_id:reservationId,status:"inquiry",quoteId:quote.quoteId,accountId:booking.accountId,
     stay:[{unitTypeId:booking.listingId,checkInDateLocalized:booking.checkIn,checkOutDateLocalized:booking.checkOut,
      guestsCount:booking.guests}]}]);
   };
   const env={...receipt.flags,ISOLATED_BOOKING_DB:d1(sqlite),GUESTY_CONTROLLED_INQUIRY_ACCESS_TOKEN:ingressToken,
    GUESTY_OPEN_API_CLIENT_ID:"fixture-client",GUESTY_OPEN_API_CLIENT_SECRET:"fixture-secret"};
   assert.equal((await worker.fetch(request("wrong-token"),env)).status,401);
   const oldApproval={...approval,requestId:PLATER_JAN10_REQUEST_ID,quoteId:oldQuote.quoteId,
    quoteExpiresAt:oldQuote.expiresAt,totalCents:oldQuote.totalCents};
   assert.equal((await worker.fetch(request(ingressToken,oldApproval),env)).status,403);
   const priorApproval={...approval,quoteId:priorQuote.quoteId,quoteExpiresAt:priorQuote.expiresAt};
   assert.equal((await worker.fetch(request(ingressToken,priorApproval),env)).status,403);
   assert.deepEqual(calls,[]);
   const response=await worker.fetch(request(),env);
   const result=await response.json();
   if(scenario==="quote_mismatch"){
    assert.equal(response.status,403);
    assert.equal(result.failureStage,"quote_read");
    assert.equal(result.retryAutomatically,false);
    assert.deepEqual(calls,[["POST","/oauth2/token"],["GET","/v1/quotes/"+quote.quoteId]]);
    assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM guesty_inquiry_sync_attempts").get().n,0);
    assert.equal(sqlite.prepare("SELECT guesty_sync_attempt_count AS n FROM booking_requests WHERE request_id=?").get(PLATER_JAN13_REQUEST_ID).n,0);
    continue;
   }
   const verified=scenario==="verified";
   const outcome=verified?"manual_review":"uncertain";
   const reason={verified:null,upstream_503:"submission_upstream_5xx",lost_response:"submission_transport_failed",
    redirect:"submission_redirect_denied",timeout:"submission_network_timeout"}[scenario];
   assert.equal(response.status,202,JSON.stringify(result));
   assert.deepEqual([result.state,result.auditRecorded,result.reconciled,result.reason,result.retryAutomatically],
    [outcome,true,verified,reason,false]);
   const expectedCalls=[["POST","/oauth2/token"],["GET","/v1/quotes/"+quote.quoteId],["POST","/v1/reservations-v3/quote"]];
   if(verified)expectedCalls.push(["GET","/v1/reservations-v3"]);
   assert.deepEqual(calls,expectedCalls);
   const audit=sqlite.prepare("SELECT outcome,guesty_reference,error_category FROM guesty_inquiry_sync_attempts").all();
   assert.deepEqual(audit.map(row=>[row.outcome,row.guesty_reference,row.error_category]),
    [[outcome,verified?reservationId:null,reason??outcome]]);
   const duplicate=await worker.fetch(request(),env);
   assert.equal(duplicate.status,403);
   assert.equal(calls.filter(([method,path])=>method==="POST"&&path==="/v1/reservations-v3/quote").length,1);
   assert.deepEqual(prior.get(PLATER_JAN10_REQUEST_ID),priorBefore);
   const record=sqlite.prepare("SELECT guesty_sync_status,guesty_sync_attempt_count FROM booking_requests WHERE request_id=?").get(PLATER_JAN13_REQUEST_ID);
   assert.deepEqual([record.guesty_sync_status,record.guesty_sync_attempt_count],["processing",1]);
   assert.equal(sqlite.prepare("SELECT COUNT(*) AS n FROM guesty_inquiry_sync_attempts").get().n,1);
  }finally{sqlite.close();}
 }
}finally{
 globalThis.fetch=realFetch;
 Date.now=realNow;
}
console.log("PASS: compiled Plater Worker authenticates, claims once, verifies a matching inquiry, rejects the original approval, rejects redirects without following them, distinguishes a timeout from a transport failure, and makes zero inquiry POSTs after a rejected quote read");
