import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {APPROVED_FRESH_PLATER_JAN13_QUOTE,APPROVED_PLATER_JAN13_QUOTE,APPROVED_PLATER_JAN10_QUOTE,APPROVED_FRESH_PLATER_QUOTE,APPROVED_PLATER_QUOTE,RUN_130_CONSUMED_QUOTE} from "./controlled-booking-identity.mjs";
import {DB} from "./nonblocking-upload-preflight.mjs";
import {FRESH_PLATER_JAN13_QUOTE_ONLY_TEST_KEY,PLATER_JAN13_QUOTE_ONLY_TEST_KEY,PLATER_JAN10_QUOTE_TEST_KEY,FRESH_PLATER_QUOTE_TEST_KEY,PLATER_QUOTE_TEST_KEY,POST_RUN_130_QUOTE_TEST_KEY,POST_RUN_114_QUOTE_TEST_KEY,QUOTE_TEST_KEY} from "./controlled-guesty-quote-claim.mjs";
import {PLATER_JAN13_REQUEST_ID,PLATER_JAN10_REQUEST_ID,FRESH_PLATER_REQUEST_ID,INSERT_FRESH_PLATER_RECORD_SQL,PLATER_REQUEST_ID,CONTROLLED_REQUEST_ID,INSERT_RECORD_SQL,INSERT_PLATER_RECORD_SQL,LINK_FRESH_QUOTE_SQL,VERIFIED_FRESH_QUOTE,openControlledBookingStore} from "./controlled-booking-record.mjs";
const account="a".repeat(32),root="https://api.cloudflare.com/client/v4/accounts/"+account+"/d1/database/"+DB;
const quoteId="1234567890abcdef12345678";
const input={approvedQuoteId:quoteId,guest:{email:"test@example.invalid",phone:"+14165550100"}};
function fixture(sqliteNow){
  const db=new DatabaseSync(":memory:");
  for(const path of ["migrations/0001_booking_requests.sql","migrations/0003_booking_request_guesty_quote_id.sql",
    "migrations/0004_guesty_inquiry_sync_claims.sql","migrations/0005_booking_request_idempotency.sql",
    "isolated-migrations/0001_controlled_quote_attempt.sql"])
    db.exec(readFileSync(new URL("../cloudflare/"+path,import.meta.url),"utf8"));
  let writes=0;
  const options={account,token:"mock-token",transport:async(url,opts)=>{
    assert.equal(opts.redirect,"error");
    if(url===root){
      assert.equal(opts.method,"GET");
      return {ok:true,json:async()=>({success:true,result:{uuid:DB,name:"zyenhomes-booking-test"}})};
    }
    assert.equal(url,root+"/query");assert.equal(opts.method,"POST");
    const {sql,params}=JSON.parse(opts.body);
    if(sql===INSERT_RECORD_SQL||sql===INSERT_PLATER_RECORD_SQL||sql===INSERT_FRESH_PLATER_RECORD_SQL||sql===LINK_FRESH_QUOTE_SQL)writes++;
    else assert.ok(sql.startsWith("SELECT "));
    const statement=sqliteNow===undefined?sql:sql.replaceAll("julianday('now')","julianday("+sqliteNow+")");
    const results=db.prepare(statement).all(...params);
    const changes=sql===INSERT_RECORD_SQL||sql===INSERT_PLATER_RECORD_SQL||sql===INSERT_FRESH_PLATER_RECORD_SQL||sql===LINK_FRESH_QUOTE_SQL?db.prepare("SELECT changes() AS n").get().n:0;
    return {ok:true,json:async()=>({success:true,result:[{success:true,results,meta:{changes}}]})};
  }};
  function seed({state="verified",expiry=new Date(Date.now()+600000).toISOString(),id=quoteId}={}){
    db.prepare("INSERT INTO controlled_quote_attempts (test_key,run_id,commit_sha,state,quote_id,quote_expires_at,rate_plan_id,currency,total_cents) VALUES (?,?,?,?,?,?,?,?,?)")
      .run(QUOTE_TEST_KEY,"100","b".repeat(40),state,id,expiry,"test-rate-plan","CAD",157950);
  }
  return {db,options,seed,writes:()=>writes,count:()=>db.prepare("SELECT count(*) AS n FROM booking_requests").get().n};
}
let f=fixture(),store=await openControlledBookingStore(f.options);
assert.deepEqual(await store.preflight(),{quoteAttempts:0,bookingRecords:0});
assert.equal(f.writes(),0);
await assert.rejects(()=>store.prepareRecord(input),/record_preflight_not_ready/);
f.seed();
const created=await store.prepareRecord(input);
assert.equal(created.requestId,CONTROLLED_REQUEST_ID);
assert.equal(created.ratePlanId,"test-rate-plan");
assert.equal(created.totalCents,157950);
assert.equal(f.count(),1);
assert.equal(f.writes(),1);
await assert.rejects(()=>store.prepareRecord(input),/record_preflight_not_ready/);
assert.equal(f.writes(),1);
f.db.close();
for(const seed of [{state:"claimed"},{state:"uncertain"},{expiry:new Date(Date.now()-1000).toISOString()},{id:"abcdef1234567890abcdef12"}]){
  f=fixture();f.seed(seed);store=await openControlledBookingStore(f.options);
  await assert.rejects(()=>store.prepareRecord(input));
  assert.equal(f.count(),0);assert.equal(f.writes(),0);f.db.close();
}
f=fixture();f.seed();store=await openControlledBookingStore(f.options);
await assert.rejects(()=>store.prepareRecord({...input,guest:{email:"bad",phone:"123"}}));
assert.equal(f.writes(),0);
const duplicate=f.db.prepare("INSERT INTO booking_requests(request_id,property_id,guest_name,guest_email,guest_phone,check_in,check_out,guests,quote_total_cents,guesty_quote_id) VALUES(?,?,?,?,?,?,?,?,?,?)");
duplicate.run("another-request","149-tyrolean","Other Test","other@example.invalid","+14165550100","2027-01-18","2027-01-20",6,157950,quoteId);
await assert.rejects(()=>store.prepareRecord(input),/record_insert_unverified/);
assert.equal(f.count(),1);f.db.close();
f=fixture();f.seed();const real=f.options.transport;
store=await openControlledBookingStore({...f.options,transport:async(url,opts)=>{
  const r=await real(url,opts);
  if(url.endsWith("/query")&&JSON.parse(opts.body).sql===INSERT_RECORD_SQL)throw Error("lost_response");
  return r;
}});
await assert.rejects(()=>store.prepareRecord(input),/lost_response/);
assert.equal(f.count(),1);
store=await openControlledBookingStore(f.options);
await assert.rejects(()=>store.prepareRecord(input),/record_preflight_not_ready/);
assert.equal(f.writes(),1);f.db.close();
f=fixture();f.db.exec("DROP TABLE controlled_quote_attempts");
store=await openControlledBookingStore(f.options);
await assert.rejects(()=>store.preflight(),/schema_missing/);
assert.equal(f.writes(),0);f.db.close();
console.log("PASS: isolated booking record preflight and exact verified quote provenance");
console.log("PASS: pending inquiry-only record with no marketing consent and exact rate plan audit");
console.log("PASS: expired, uncertain, mismatched and duplicate quote records rejected");
console.log("PASS: lost insert response cannot cause a second record");

const {authorizeRecord,assertApprovedAudit,APPROVED_QUOTE}=await import("./authorize-controlled-booking.mjs");
const head="a".repeat(40);
const env={GITHUB_SHA:head,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/fast-track/nonblocking-inquiry",GITHUB_RUN_ATTEMPT:"1",APPROVAL:"PREPARE_ONE_CONTROLLED_BOOKING "+head+" "+APPROVED_QUOTE.quoteId};
assert.equal(authorizeRecord(env,head),APPROVED_QUOTE);
for(const patch of [{GITHUB_RUN_ATTEMPT:"2"},{GITHUB_REF:"refs/heads/main"},{GITHUB_EVENT_NAME:"pull_request"},{APPROVAL:env.APPROVAL+" extra"},{APPROVAL:env.APPROVAL.replace(APPROVED_QUOTE.quoteId,quoteId)}])assert.throws(()=>authorizeRecord({...env,...patch},head),/record_approval_required/);
assert.throws(()=>authorizeRecord(env,"b".repeat(40)),/record_approval_required/);
const audit={quote_id:APPROVED_QUOTE.quoteId,rate_plan_id:APPROVED_QUOTE.ratePlanId,currency:"CAD",total_cents:166140,quote_expires_at:APPROVED_QUOTE.expiresAt,commit_sha:APPROVED_QUOTE.sourceCommit,run_id:APPROVED_QUOTE.sourceRun,state:"verified"};
const beforeExpiry=Date.parse(APPROVED_QUOTE.expiresAt)-1000;
assert.equal(assertApprovedAudit(audit,APPROVED_QUOTE,beforeExpiry),true);
for(const patch of [{total_cents:166141},{rate_plan_id:"wrong"},{quote_id:quoteId},{currency:"USD"},{run_id:"100"},{commit_sha:head},{state:"uncertain"},{quote_expires_at:new Date(beforeExpiry+500).toISOString()}])assert.throws(()=>assertApprovedAudit({...audit,...patch},APPROVED_QUOTE,beforeExpiry),/approved_quote_audit_mismatch/);
assert.throws(()=>assertApprovedAudit(audit,APPROVED_QUOTE,Date.parse(APPROVED_QUOTE.expiresAt)),/approved_quote_audit_mismatch/);
f=fixture();f.seed();store=await openControlledBookingStore(f.options);
await assert.rejects(()=>store.inspectApprovedQuote({expected:APPROVED_QUOTE}));
await assert.rejects(()=>store.prepareRecord({...input,expected:APPROVED_QUOTE}));
assert.equal(f.writes(),0);f.db.close();
console.log("PASS: exact existing quote authorization, provenance, pricing and expiration; mismatches cannot insert");

f=fixture();f.seed();store=await openControlledBookingStore(f.options);
await store.prepareRecord(input);
assert.deepEqual(await store.inspectInquiryAudit(),{syncStatus:"pending",attemptCount:0,audit:[]});
await assert.rejects(()=>store.readPreparedRecord({...input,expectedAudit:APPROVED_QUOTE}));
assert.equal(f.writes(),1);f.db.close();
console.log("PASS: prepared inquiry audit is read only and exact quote provenance is required when supplied");

for(const scenario of ["expired","wrong run","wrong claim key","prior inquiry","different contact","wrong linked quote","valid"]){
  const f=fixture();
  f.seed();
  const store=await openControlledBookingStore(f.options);
  await store.prepareRecord(input);
  f.db.prepare("UPDATE booking_requests SET guesty_quote_id=?,quote_total_cents=?")
    .run(RUN_130_CONSUMED_QUOTE.quoteId,RUN_130_CONSUMED_QUOTE.totalCents);
  const expected={...VERIFIED_FRESH_QUOTE,expiresAt:new Date(Date.now()+(scenario==="expired"?-1000:600000)).toISOString()};
  f.db.prepare(`INSERT INTO controlled_quote_attempts
    (test_key,run_id,commit_sha,state,quote_id,quote_expires_at,rate_plan_id,currency,total_cents)
    VALUES (?,?,?,'verified',?,?,?,?,?)`).run(scenario==="wrong claim key"?POST_RUN_114_QUOTE_TEST_KEY:POST_RUN_130_QUOTE_TEST_KEY,
    scenario==="wrong run"?"42":expected.sourceRun,expected.sourceCommit,
    expected.quoteId,expected.expiresAt,expected.ratePlanId,expected.currency,expected.totalCents);
  if(scenario==="wrong linked quote")
    f.db.prepare("UPDATE booking_requests SET guesty_quote_id=?").run(APPROVED_QUOTE.quoteId);
  if(scenario==="prior inquiry")f.db.exec("UPDATE booking_requests SET guesty_sync_attempt_count=1");
  const options={expected,guest:scenario==="different contact"?{...input.guest,email:"other@example.invalid"}:input.guest};
  const readBooking=()=>({...f.db.prepare("SELECT * FROM booking_requests").get()});
  const before=readBooking();
  const audits=f.db.prepare("SELECT * FROM controlled_quote_attempts ORDER BY test_key").all();
  if(scenario==="valid"){
    const results=await Promise.allSettled([store.linkFreshQuote(options),store.linkFreshQuote(options)]);
    assert.deepEqual(results.map(result=>result.status).sort(),["fulfilled","rejected"]);
    assert.deepEqual(readBooking(),{...before,guesty_quote_id:expected.quoteId,quote_total_cents:expected.totalCents});
    await assert.rejects(()=>store.inspectInquiryAudit({expectedQuoteId:RUN_130_CONSUMED_QUOTE.quoteId}),
      /inquiry_audit_quote_mismatch/);
    assert.equal((await store.inspectInquiryAudit({expectedQuoteId:expected.quoteId})).attemptCount,0);
    const record=await store.readFreshPreparedRecord(options);
    assert.deepEqual(record,{
      quoteId:expected.quoteId,ratePlanId:expected.ratePlanId,expiresAt:expected.expiresAt,
      currency:expected.currency,totalCents:expected.totalCents
    });
    assert.deepEqual(await store.inspectInquiryAudit(),{syncStatus:"pending",attemptCount:0,audit:[]});
    await assert.rejects(()=>store.readFreshPreparedRecord({...options,now:Date.parse(expected.expiresAt)}),
      /verified_unexpired_quote_required/);
    await assert.rejects(()=>store.readFreshPreparedRecord({...options,expected:{...expected,sourceRun:"42"}}),
      /approved_quote_audit_mismatch/);
  }else{
    await assert.rejects(()=>store.linkFreshQuote(options),/fresh_quote_link_unverified/);
    assert.deepEqual(readBooking(),before);
  }
  assert.deepEqual(f.db.prepare("SELECT * FROM controlled_quote_attempts ORDER BY test_key").all(),audits);
  f.db.close();
}
console.log("PASS: one atomic fresh-quote link preserves booking state and prior audit history");

{
  const originalClock=Date.now;
  const q=APPROVED_PLATER_QUOTE;
  const beforeExpiry=Date.parse(q.expiresAt)-60000;
  Date.now=()=>beforeExpiry;
  const f=fixture(beforeExpiry/86400000+2440587.5);
  try{
    f.seed();
    const store=await openControlledBookingStore(f.options);
    await store.prepareRecord(input);
    const read=f.db.prepare("SELECT * FROM booking_requests WHERE request_id=?");
    f.db.prepare("UPDATE booking_requests SET guesty_sync_status='processing',guesty_sync_attempt_count=1 WHERE request_id=?").run(CONTROLLED_REQUEST_ID);
    const prior=read.get(CONTROLLED_REQUEST_ID);
    const insert=f.db.prepare("INSERT INTO controlled_quote_attempts (test_key,run_id,commit_sha,state,quote_id,quote_expires_at,rate_plan_id,currency,total_cents) VALUES (?,?,?,'verified',?,?,?,?,?)");
    insert.run(PLATER_QUOTE_TEST_KEY,"1",q.sourceCommit,q.quoteId,q.expiresAt,q.ratePlanId,q.currency,q.totalCents);
    const options={approvedQuoteId:q.quoteId,guest:input.guest};
    await assert.rejects(()=>store.preparePlaterRecord(options),/approved_quote_audit_mismatch/);
    f.db.prepare("UPDATE controlled_quote_attempts SET run_id=? WHERE test_key=?").run(q.sourceRun,PLATER_QUOTE_TEST_KEY);
    const attempts=await Promise.allSettled([store.preparePlaterRecord(options),store.preparePlaterRecord(options)]);
    assert.deepEqual(attempts.map(x=>x.status).sort(),["fulfilled","rejected"]);
    const row=read.get(PLATER_REQUEST_ID);
    assert.deepEqual([row.property_id,row.check_in,row.check_out,row.guests,row.guesty_quote_id,row.quote_total_cents,row.guesty_sync_status,row.guesty_sync_attempt_count],
      ["109-plater","2027-01-18","2027-01-20",6,q.quoteId,q.totalCents,"pending",0]);
    const writes=f.writes();
    const verified=await store.verifyPlaterPreparedInquiry(options);
    assert.deepEqual([verified.requestId,verified.quoteId,verified.syncStatus,verified.attemptCount,verified.auditRows],
      [PLATER_REQUEST_ID,q.quoteId,"pending",0,0]);
    await assert.rejects(()=>store.verifyPlaterPreparedInquiry({...options,now:Date.parse(q.expiresAt)}),
      /verified_unexpired_quote_required/);
    f.db.prepare("UPDATE booking_requests SET guesty_sync_attempt_count=1 WHERE request_id=?").run(PLATER_REQUEST_ID);
    await assert.rejects(()=>store.verifyPlaterPreparedInquiry(options),/controlled_record_mismatch/);
    f.db.prepare("UPDATE booking_requests SET guesty_sync_attempt_count=0 WHERE request_id=?").run(PLATER_REQUEST_ID);
    f.db.prepare("INSERT INTO guesty_inquiry_sync_attempts (attempt_id,request_id,claim_token) VALUES (?,?,?)").run("test-attempt",PLATER_REQUEST_ID,"test-claim");
    await assert.rejects(()=>store.verifyPlaterPreparedInquiry(options),/plater_inquiry_audit_not_empty/);
    f.db.prepare("UPDATE guesty_inquiry_sync_attempts SET attempt_id=?,outcome='manual_review',guesty_reference=?,completed_at=CURRENT_TIMESTAMP WHERE request_id=?").run("attempt-47590719178","b".repeat(24),PLATER_REQUEST_ID);
    f.db.prepare("UPDATE booking_requests SET guesty_sync_status='processing',guesty_sync_attempt_count=1 WHERE request_id=?").run(PLATER_REQUEST_ID);
    Date.now=()=>Date.parse(q.expiresAt)+1000;
    assert.deepEqual(await store.reconcilePlaterInquiry({runId:"47590719178"}),{
      requestId:PLATER_REQUEST_ID,quoteId:q.quoteId,syncStatus:"processing",attemptCount:1,auditRows:1,
      audit:[{matchesRun:true,outcome:"manual_review",guestyReferenceRecorded:true,completed:true}]
    });
    assert.equal((await store.reconcilePlaterInquiry({runId:"1"})).audit[0].matchesRun,false);
    await assert.rejects(()=>store.reconcilePlaterInquiry({runId:"invalid"}),/plater_reconciliation_run_invalid/);
    f.db.prepare("UPDATE booking_requests SET guesty_quote_id=? WHERE request_id=?").run("c".repeat(24),PLATER_REQUEST_ID);
    await assert.rejects(()=>store.reconcilePlaterInquiry({runId:"47590719178"}),/plater_reconciliation_booking_mismatch/);
    assert.equal(f.writes(),writes);
    assert.deepEqual(read.get(CONTROLLED_REQUEST_ID),prior);
  }finally{
    Date.now=originalClock;
    f.db.close();
  }
}
console.log("PASS: one 109 Plater insert requires exact quote audit and preserves the earlier booking");

{
  const q=APPROVED_FRESH_PLATER_QUOTE;
  const now=Date.parse(q.expiresAt)-60000;
  const originalClock=Date.now;
  Date.now=()=>now;
  const f=fixture(now/86400000+2440587.5);
  try{
    f.db.prepare(`INSERT INTO booking_requests
      (request_id,property_id,guest_name,guest_email,guest_phone,check_in,check_out,guests,
       quote_total_cents,guesty_quote_id,guesty_sync_status,guesty_sync_attempt_count)
      VALUES(?,?,?,?,?,?,?,?,?,?,'processing',1)`)
      .run(PLATER_REQUEST_ID,"109-plater","Zyen Test",input.guest.email,input.guest.phone,
        "2027-01-18","2027-01-20",6,APPROVED_PLATER_QUOTE.totalCents,APPROVED_PLATER_QUOTE.quoteId);
    const addAudit=f.db.prepare("INSERT INTO guesty_inquiry_sync_attempts (attempt_id,request_id,claim_token) VALUES (?,?,?)");
    addAudit.run("attempt-47590719178",PLATER_REQUEST_ID,"original-claim");
    const read=f.db.prepare("SELECT * FROM booking_requests WHERE request_id=?");
    const before=read.get(PLATER_REQUEST_ID);
    const priorAudit=f.db.prepare("SELECT * FROM guesty_inquiry_sync_attempts WHERE request_id=?").all(PLATER_REQUEST_ID);
    f.db.prepare(`INSERT INTO controlled_quote_attempts
      (test_key,run_id,commit_sha,state,quote_id,quote_expires_at,rate_plan_id,currency,total_cents)
      VALUES (?,?,?,'verified',?,?,?,?,?)`)
      .run(FRESH_PLATER_QUOTE_TEST_KEY,"1",q.sourceCommit,q.quoteId,q.expiresAt,q.ratePlanId,q.currency,q.totalCents);
    const store=await openControlledBookingStore(f.options);
    const args={approvedQuoteId:q.quoteId,guest:input.guest};
    await assert.rejects(()=>store.prepareFreshPlaterRecord({...args,approvedQuoteId:APPROVED_PLATER_QUOTE.quoteId}),/approved_quote_mismatch/);
    await assert.rejects(()=>store.prepareFreshPlaterRecord(args),/approved_quote_audit_mismatch/);
    assert.equal(f.writes(),0);
    f.db.prepare("UPDATE controlled_quote_attempts SET run_id=? WHERE test_key=?").run(q.sourceRun,FRESH_PLATER_QUOTE_TEST_KEY);
    f.db.exec("PRAGMA foreign_keys=OFF");
    addAudit.run("orphan-audit",FRESH_PLATER_REQUEST_ID,"test-claim");
    f.db.exec("PRAGMA foreign_keys=ON");
    await assert.rejects(()=>store.prepareFreshPlaterRecord(args),/record_insert_unverified_do_not_retry/);
    assert.equal(read.get(FRESH_PLATER_REQUEST_ID),undefined);
    f.db.prepare("DELETE FROM guesty_inquiry_sync_attempts WHERE request_id=?").run(FRESH_PLATER_REQUEST_ID);
    const results=await Promise.allSettled([store.prepareFreshPlaterRecord(args),store.prepareFreshPlaterRecord(args)]);
    assert.deepEqual(results.map(x=>x.status).sort(),["fulfilled","rejected"]);
    assert.deepEqual(results.find(x=>x.status==="fulfilled").value,{
      requestId:FRESH_PLATER_REQUEST_ID,quoteId:q.quoteId,ratePlanId:q.ratePlanId,expiresAt:q.expiresAt,
      currency:"CAD",totalCents:q.totalCents,syncStatus:"pending",attemptCount:0,auditRows:0
    });
    const writes=f.writes();
    assert.deepEqual(await store.inspectPlaterClaimGuard(),{
      priorClaimPresent:false,sameQuote:false,sameStay:true,sameContact:true,blockedByOriginalClaim:false
    });
    assert.equal((await store.verifyFreshPlaterPreparedInquiry({guest:input.guest})).attemptCount,0);
    f.db.prepare("UPDATE booking_requests SET guesty_sync_claim_token=? WHERE request_id=?").run("fixture-claim",PLATER_REQUEST_ID);
    await assert.rejects(()=>store.verifyFreshPlaterPreparedInquiry({guest:input.guest}),/fresh_inquiry_duplicate_claim_blocked/);
    assert.deepEqual(await store.inspectPlaterClaimGuard(),{
      priorClaimPresent:true,sameQuote:false,sameStay:true,sameContact:true,blockedByOriginalClaim:true
    });
    f.db.prepare("UPDATE booking_requests SET guesty_sync_claim_token=NULL WHERE request_id=?").run(PLATER_REQUEST_ID);
    const unchanged={requestId:FRESH_PLATER_REQUEST_ID,quoteId:q.quoteId,syncStatus:"pending",attemptCount:0,auditRows:0,audit:[]};
    assert.deepEqual(await store.reconcileFreshPlaterInquiry({runId:"47681955685"}),unchanged);
    addAudit.run("attempt-47681955685",FRESH_PLATER_REQUEST_ID,"fresh-test-claim");
    f.db.prepare("UPDATE booking_requests SET guesty_sync_status='processing',guesty_sync_attempt_count=1 WHERE request_id=?")
      .run(FRESH_PLATER_REQUEST_ID);
    assert.deepEqual(await store.reconcileFreshPlaterInquiry({runId:"47681955685"}),{
      ...unchanged,syncStatus:"processing",attemptCount:1,auditRows:1,
      audit:[{matchesRun:true,outcome:"processing",guestyReferenceRecorded:false,completed:false}]
    });
    assert.equal(f.writes(),writes);
    assert.deepEqual(read.get(PLATER_REQUEST_ID),before);
    assert.deepEqual(f.db.prepare("SELECT * FROM guesty_inquiry_sync_attempts WHERE request_id=?").all(PLATER_REQUEST_ID),priorAudit);
  }finally{
    Date.now=originalClock;
    f.db.close();
  }
}
console.log("PASS: fresh 109 Plater booking is inserted once and preserves run 140 records");

{
  const q=APPROVED_PLATER_JAN10_QUOTE;
  const now=Date.parse(q.expiresAt)-60000;
  const originalClock=Date.now;
  Date.now=()=>now;
  const f=fixture(now/86400000+2440587.5);
  try{
    f.seed();
    const store=await openControlledBookingStore(f.options);
    await store.prepareRecord(input);
    const prior=f.db.prepare("SELECT * FROM booking_requests").get();
    f.db.prepare(`INSERT INTO controlled_quote_attempts
      (test_key,run_id,commit_sha,state,quote_id,quote_expires_at,rate_plan_id,currency,total_cents)
      VALUES(?,?,?,'verified',?,?,?,?,?)`).run(PLATER_JAN10_QUOTE_TEST_KEY,"1",q.sourceCommit,q.quoteId,q.expiresAt,q.ratePlanId,q.currency,q.totalCents);
    const args={approvedQuoteId:q.quoteId,guest:input.guest};
    await assert.rejects(()=>store.preparePlaterJan10Record(args),/approved_quote_audit_mismatch/);
    f.db.prepare("UPDATE controlled_quote_attempts SET run_id=? WHERE test_key=?").run(q.sourceRun,PLATER_JAN10_QUOTE_TEST_KEY);
    const runs=await Promise.allSettled([store.preparePlaterJan10Record(args),store.preparePlaterJan10Record(args)]);
    assert.deepEqual(runs.map(r=>r.status).sort(),["fulfilled","rejected"]);
    const result=runs.find(r=>r.status==="fulfilled").value;
    assert.deepEqual([result.requestId,result.quoteId,result.syncStatus,result.attemptCount,result.auditRows],
      [PLATER_JAN10_REQUEST_ID,q.quoteId,"pending",0,0]);
    const read=f.db.prepare("SELECT * FROM booking_requests WHERE request_id=?");
    const row=read.get(PLATER_JAN10_REQUEST_ID);
    assert.deepEqual([row.property_id,row.check_in,row.check_out,row.guests],["109-plater","2027-01-10","2027-01-12",6]);
    assert.deepEqual(read.get(prior.request_id),prior);
    assert.equal((await store.verifyPlaterJan10PreparedInquiry({guest:input.guest})).attemptCount,0);
    f.db.prepare("UPDATE booking_requests SET property_id=?,check_in=?,check_out=?,guesty_sync_claim_token=? WHERE request_id=?")
      .run(row.property_id,row.check_in,row.check_out,"fixture-claim",prior.request_id);
    await assert.rejects(()=>store.verifyPlaterJan10PreparedInquiry({guest:input.guest}),/fresh_inquiry_duplicate_claim_blocked/);
    const writes=f.writes();
    const unchanged={requestId:PLATER_JAN10_REQUEST_ID,quoteId:q.quoteId,syncStatus:"pending",attemptCount:0,auditRows:0,audit:[]};
    assert.deepEqual(await store.reconcilePlaterJan10Inquiry(),unchanged);
    f.db.prepare(`INSERT INTO guesty_inquiry_sync_attempts
      (attempt_id,request_id,claim_token,outcome)
      VALUES(?,?,?,'uncertain')`).run("attempt-47875375620",PLATER_JAN10_REQUEST_ID,"jan10-fixture-claim");
    f.db.prepare("UPDATE booking_requests SET guesty_sync_status='manual_review',guesty_sync_attempt_count=1 WHERE request_id=?")
      .run(PLATER_JAN10_REQUEST_ID);
    Date.now=()=>Date.parse(q.expiresAt)+60000;
    assert.deepEqual(await store.reconcilePlaterJan10Inquiry(),{
      ...unchanged,syncStatus:"manual_review",attemptCount:1,auditRows:1,
      audit:[{matchesRun:true,outcome:"uncertain",guestyReferenceRecorded:false,completed:false}]
    });
    f.db.prepare("UPDATE booking_requests SET check_out=? WHERE request_id=?").run("2027-01-20",PLATER_JAN10_REQUEST_ID);
    await assert.rejects(()=>store.reconcilePlaterJan10Inquiry(),/plater_reconciliation_booking_mismatch/);
    assert.equal(f.writes(),writes);
    Date.now=()=>now;
  }finally{
    Date.now=originalClock;
    f.db.close();
  }
}
console.log("PASS: January 10–12 Plater booking verifies exact quote provenance and inserts once");

{
  const q=APPROVED_PLATER_JAN13_QUOTE;
  const now=Date.parse(q.expiresAt)-60000;
  const originalClock=Date.now;
  Date.now=()=>now;
  const f=fixture(now/86400000+2440587.5);
  try{
    f.seed();
    const store=await openControlledBookingStore(f.options);
    await store.prepareRecord(input);
    const prior=f.db.prepare("SELECT * FROM booking_requests").get();
    f.db.prepare(`INSERT INTO controlled_quote_attempts
      (test_key,run_id,commit_sha,state,quote_id,quote_expires_at,rate_plan_id,currency,total_cents)
      VALUES(?,?,?,'verified',?,?,?,?,?)`).run(PLATER_JAN13_QUOTE_ONLY_TEST_KEY,"1",q.sourceCommit,q.quoteId,q.expiresAt,q.ratePlanId,q.currency,q.totalCents);
    const args={approvedQuoteId:q.quoteId,guest:input.guest};
    await assert.rejects(()=>store.preparePlaterJan13Record(args),/approved_quote_audit_mismatch/);
    f.db.prepare("UPDATE controlled_quote_attempts SET run_id=? WHERE test_key=?").run(q.sourceRun,PLATER_JAN13_QUOTE_ONLY_TEST_KEY);
    const runs=await Promise.allSettled([store.preparePlaterJan13Record(args),store.preparePlaterJan13Record(args)]);
    assert.deepEqual(runs.map(r=>r.status).sort(),["fulfilled","rejected"]);
    const result=runs.find(r=>r.status==="fulfilled").value;
    assert.deepEqual([result.requestId,result.quoteId,result.syncStatus,result.attemptCount,result.auditRows],
      [PLATER_JAN13_REQUEST_ID,q.quoteId,"pending",0,0]);
    const read=f.db.prepare("SELECT * FROM booking_requests WHERE request_id=?");
    const row=read.get(PLATER_JAN13_REQUEST_ID);
    assert.deepEqual([row.property_id,row.check_in,row.check_out,row.guests],["109-plater","2027-01-13","2027-01-15",6]);
    assert.deepEqual(read.get(prior.request_id),prior);
    assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM guesty_inquiry_sync_attempts").get().n,0);
    const writes=f.writes();
    assert.deepEqual(await store.reconcilePlaterJan13Inquiry(),{
      requestId:PLATER_JAN13_REQUEST_ID,quoteId:q.quoteId,syncStatus:"pending",attemptCount:0,auditRows:0,audit:[]
    });
    assert.equal(f.writes(),writes);
    assert.equal((await store.verifyPlaterJan13PreparedInquiry({guest:input.guest})).attemptCount,0);
    f.db.prepare("UPDATE booking_requests SET property_id=?,check_in=?,check_out=?,guesty_sync_claim_token=? WHERE request_id=?")
      .run(row.property_id,row.check_in,row.check_out,"fixture-claim",prior.request_id);
    await assert.rejects(()=>store.verifyPlaterJan13PreparedInquiry({guest:input.guest}),/fresh_inquiry_duplicate_claim_blocked/);
    const next=APPROVED_FRESH_PLATER_JAN13_QUOTE;
    const link=()=>store.linkFreshPlaterJan13Quote({guest:input.guest});
    await assert.rejects(link,/fresh_quote_link_unverified_do_not_retry/);
    f.db.prepare(`INSERT INTO controlled_quote_attempts
      (test_key,run_id,commit_sha,state,quote_id,quote_expires_at,rate_plan_id,currency,total_cents)
      VALUES(?,?,?,'verified',?,?,?,?,?)`).run(FRESH_PLATER_JAN13_QUOTE_ONLY_TEST_KEY,"999",next.sourceCommit,next.quoteId,next.expiresAt,next.ratePlanId,next.currency,next.totalCents);
    await assert.rejects(link,/fresh_quote_link_unverified_do_not_retry/);
    f.db.prepare("UPDATE controlled_quote_attempts SET run_id=? WHERE test_key=?").run(next.sourceRun,FRESH_PLATER_JAN13_QUOTE_ONLY_TEST_KEY);
    f.db.prepare("UPDATE booking_requests SET guesty_sync_attempt_count=1 WHERE request_id=?").run(PLATER_JAN13_REQUEST_ID);
    await assert.rejects(link,/fresh_quote_link_unverified_do_not_retry/);
    f.db.prepare("UPDATE booking_requests SET guesty_sync_attempt_count=0 WHERE request_id=?").run(PLATER_JAN13_REQUEST_ID);
    const outcomes=await Promise.allSettled([link(),link()]);
    assert.deepEqual(outcomes.map(x=>x.status).sort(),["fulfilled","rejected"]);
    assert.deepEqual({...read.get(PLATER_JAN13_REQUEST_ID)},{...row,guesty_quote_id:next.quoteId,quote_total_cents:next.totalCents});
    assert.equal(f.db.prepare("SELECT COUNT(*) AS n FROM guesty_inquiry_sync_attempts").get().n,0);
    f.db.prepare("UPDATE booking_requests SET guesty_sync_claim_token=NULL WHERE request_id=?").run(prior.request_id);
    assert.equal((await store.verifyFreshPlaterJan13PreparedInquiry({guest:input.guest})).quoteId,next.quoteId);
    await assert.rejects(()=>store.verifyPlaterJan13PreparedInquiry({guest:input.guest}),/controlled_record_mismatch/);
    const reference="a".repeat(24);
    f.db.prepare(`INSERT INTO guesty_inquiry_sync_attempts (attempt_id,request_id,claim_token,outcome,guesty_reference,completed_at)
      VALUES (?,?,?,'manual_review',?,CURRENT_TIMESTAMP)`).run("attempt-48093210697",PLATER_JAN13_REQUEST_ID,"test-ref-claim",reference);
    const writesAfterLink=f.writes();
    const report=await store.reconcileFreshPlaterJan13Inquiry();
    assert.deepEqual(report.audit,[{matchesRun:true,outcome:"manual_review",guestyReferenceRecorded:true,guestyReference:reference,completed:true}]);
    f.db.prepare("UPDATE guesty_inquiry_sync_attempts SET attempt_id=?,guesty_reference=?").run("attempt-other","b".repeat(24));
    assert.deepEqual((await store.reconcileFreshPlaterJan13Inquiry()).audit,
      [{matchesRun:false,outcome:"manual_review",guestyReferenceRecorded:true,completed:true}]);
    assert.equal(f.writes(),writesAfterLink);
  }finally{
    Date.now=originalClock;
    f.db.close();
  }
}
console.log("PASS: January 13–15 Plater booking verifies quote-run provenance and creates one separate pending record");
