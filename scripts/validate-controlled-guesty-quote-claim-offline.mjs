import {APPROVED_PLATER_JAN13_QUOTE} from "./controlled-booking-identity.mjs";
import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {Worker} from "node:worker_threads";
import {authorizeFreshPlaterJan13QuoteOnly,authorizeQuote,authorizeReplacementQuote,authorizePlaterJan10QuoteOnly,authorizePlaterJan13QuoteOnly} from "./authorize-controlled-quote.mjs";
import {APPROVED_PLATER_QUOTE,APPROVED_QUOTE,CONSUMED_FRESH_QUOTE,PREVIOUS_CONSUMED_QUOTE,RUN_114_CONSUMED_QUOTE,RUN_120_CONSUMED_QUOTE,RUN_125_CONSUMED_QUOTE,RUN_130_CONSUMED_QUOTE} from "./controlled-booking-identity.mjs";
import {CONTROLLED_REQUEST_ID} from "./controlled-booking-record.mjs";
import {DB} from "./nonblocking-upload-preflight.mjs";
import {TEST_BOOKING,PLATER_TEST_BOOKING} from "./controlled-guesty-quote.mjs";
import {CLAIM_FRESH_PLATER_JAN13_QUOTE_ONLY_SQL,runClaimedFreshPlaterJan13QuoteOnly,FRESH_PLATER_JAN13_QUOTE_ONLY_TEST_KEY,runClaimedPlaterJan13QuoteOnly,PLATER_JAN13_QUOTE_ONLY_TEST_KEY,runClaimedPlaterJan10QuoteOnly,PLATER_JAN10_QUOTE_ONLY_TEST_KEY,runClaimedPlaterJan10Quote,PLATER_JAN10_QUOTE_TEST_KEY,CLAIM_FRESH_PLATER_QUOTE_SQL,FRESH_PLATER_QUOTE_TEST_KEY,runClaimedFreshPlaterQuote,PLATER_QUOTE_TEST_KEY,runClaimedPlaterQuote,QUOTE_TEST_KEY,CLAIM_QUOTE_SQL,VERIFY_QUOTE_SQL,UNCERTAIN_QUOTE_SQL,
  CLAIM_REPLACEMENT_QUOTE_SQL,CLAIM_FRESH_QUOTE_SQL,READ_REPLACEMENT_QUOTE_GUARDS_SQL,
  REPLACEMENT_QUOTE_TEST_KEY,FRESH_QUOTE_TEST_KEY,PRIOR_REPLACEMENT_QUOTE,createIsolatedFreshQuoteStore,
  CLAIM_NEXT_QUOTE_SQL,NEXT_QUOTE_TEST_KEY,CONSUMED_INQUIRY_CLOSURE,createIsolatedNextQuoteStore,
  CLAIM_POST_RUN_130_QUOTE_SQL,POST_RUN_130_QUOTE_TEST_KEY,RUN_130_CLOSURE,createIsolatedPostRun130QuoteStore,
  CLAIM_POST_RUN_125_QUOTE_SQL,POST_RUN_125_QUOTE_TEST_KEY,RUN_125_CLOSURE,createIsolatedPostRun125QuoteStore,
  CLAIM_POST_RUN_120_QUOTE_SQL,POST_RUN_120_QUOTE_TEST_KEY,RUN_120_CLOSURE,createIsolatedPostRun120QuoteStore,
  CLAIM_POST_RUN_114_QUOTE_SQL,POST_RUN_114_QUOTE_TEST_KEY,RUN_114_CLOSURE,createIsolatedPostRun114QuoteStore,
  CLAIM_FOLLOWUP_QUOTE_SQL,FOLLOWUP_QUOTE_TEST_KEY,LATEST_CONSUMED_INQUIRY_CLOSURE,createIsolatedFollowupQuoteStore,
  createIsolatedReplacementQuoteStore,createIsolatedQuoteStore,runClaimedControlledQuote} from "./controlled-guesty-quote-claim.mjs";

const schema=readFileSync(new URL("../cloudflare/isolated-migrations/0001_controlled_quote_attempt.sql",import.meta.url),"utf8");
const sha="a".repeat(40),otherSha="b".repeat(40),account="c".repeat(32);
const root="https://api.cloudflare.com/client/v4/accounts/"+account+"/d1/database/"+DB;
const now=Date.parse("2026-11-27T12:00:00Z");
function quote(){
  return {_id:"1234567890abcdef12345678",accountId:TEST_BOOKING.accountId,
    unitTypeId:TEST_BOOKING.listingId,checkInDateLocalized:TEST_BOOKING.checkIn,
    checkOutDateLocalized:TEST_BOOKING.checkOut,guestsCount:TEST_BOOKING.guests,
    status:"valid",expiresAt:new Date(now+300000).toISOString(),
    rates:{ratePlans:[{ratePlan:{_id:"test-rate-plan",
      money:{currency:"CAD",invoiceItems:[{amount:1100},{amount:250},{amount:229.50}]}}}]}};
}
function fixture(){
  const db=new DatabaseSync(":memory:");
  db.exec(schema);
  let authCalls=0,quoteCalls=0,queryCalls=0;
  const options={account,token:"mock-cf-token",transport:async(url,opts)=>{
    assert.equal(opts.redirect,"error");
    assert.equal(opts.headers.Authorization,"Bearer mock-cf-token");
    if(url===root){
      assert.equal(opts.method,"GET");
      return {ok:true,json:async()=>({success:true,result:{uuid:DB,name:"zyenhomes-booking-test"}})};
    }
    assert.equal(url,root+"/query");
    assert.equal(opts.method,"POST");
    queryCalls++;
    const {sql,params}=JSON.parse(opts.body);
    assert.ok([CLAIM_FRESH_PLATER_JAN13_QUOTE_ONLY_SQL,CLAIM_FRESH_PLATER_QUOTE_SQL,CLAIM_QUOTE_SQL,CLAIM_REPLACEMENT_QUOTE_SQL,CLAIM_FRESH_QUOTE_SQL,CLAIM_NEXT_QUOTE_SQL,CLAIM_FOLLOWUP_QUOTE_SQL,CLAIM_POST_RUN_114_QUOTE_SQL,CLAIM_POST_RUN_130_QUOTE_SQL,CLAIM_POST_RUN_125_QUOTE_SQL,CLAIM_POST_RUN_120_QUOTE_SQL,READ_REPLACEMENT_QUOTE_GUARDS_SQL,VERIFY_QUOTE_SQL,UNCERTAIN_QUOTE_SQL].includes(sql));
    const results=db.prepare(sql).all(...params);
    const changes=sql===READ_REPLACEMENT_QUOTE_GUARDS_SQL?0:db.prepare("SELECT changes() AS n").get().n;
    return {ok:true,json:async()=>({success:true,result:[{success:true,results,meta:{changes}}]})};
  }};
  const input={runId:"100",commitSha:sha,now:()=>now,
    authenticate:async()=>{authCalls++;return {ok:true,accessToken:"mock-guesty-token"};},
    transport:async(url,opts)=>{
      quoteCalls++;
      assert.equal(new URL(url).pathname,"/v1/quotes");
      assert.equal(opts.method,"POST");
      return {ok:true,json:async()=>quote()};
    }};
  return {db,options,input,counts:()=>({authCalls,quoteCalls,queryCalls}),
    row:()=>db.prepare("SELECT * FROM controlled_quote_attempts").get()};
}

let f=fixture();
let store=await createIsolatedQuoteStore(f.options);
const result=await runClaimedControlledQuote({...f.input,store});
assert.equal(result.totalCents,157950);
assert.equal(f.row().state,"verified");
assert.equal(f.row().quote_id,result.quoteId);
assert.equal(f.row().total_cents,157950);
// A separate run and commit use the same durable booking key.
store=await createIsolatedQuoteStore(f.options);
await assert.rejects(()=>runClaimedControlledQuote({...f.input,store,runId:"101",commitSha:otherSha}),/already_consumed/);
assert.equal(f.counts().authCalls,1);
assert.equal(f.counts().quoteCalls,1);
f.db.close();

for(const failure of ["auth","timeout","bad_response","audit_failure","claim_response_lost"]){
  f=fixture();
  const realTransport=f.options.transport;
  f.options.transport=async(url,opts)=>{
    const r=await realTransport(url,opts);
    if(url===root+"/query"){
      const {sql}=JSON.parse(opts.body);
      if(failure==="claim_response_lost"&&sql===CLAIM_QUOTE_SQL)throw Error("simulated_lost_claim_response");
      if(failure==="audit_failure"&&sql===VERIFY_QUOTE_SQL)throw Error("simulated_lost_audit_response");
    }
    return r;
  };
  store=await createIsolatedQuoteStore(f.options);
  let sends=0;
  if(failure==="auth")f.input.authenticate=async()=>({ok:false});
  if(failure==="timeout")f.input.transport=async()=>{sends++;throw Error("simulated_timeout");};
  if(failure==="bad_response")f.input.transport=async()=>{sends++;return {ok:true,json:async()=>({})};};
  await assert.rejects(()=>runClaimedControlledQuote({...f.input,store}));
  const before={...f.counts(),sends};
  // Recreate the store with a fresh runner and the durable DB.
  f.options.transport=realTransport;
  store=await createIsolatedQuoteStore(f.options);
  await assert.rejects(()=>runClaimedControlledQuote({...f.input,store,runId:"102",commitSha:otherSha}),/already_consumed/);
  assert.equal(f.counts().authCalls,before.authCalls);
  assert.equal(f.counts().quoteCalls,before.quoteCalls);
  assert.equal(sends,before.sends);
  assert.ok(f.row());
  f.db.close();
}

for(const bad of [{uuid:"wrong",name:"zyenhomes-booking-test"},{uuid:DB,name:"production"}]){
  let calls=0;
  await assert.rejects(()=>createIsolatedQuoteStore({account,token:"mock",
    transport:async()=>{calls++;return {ok:true,json:async()=>({success:true,result:bad})};}}),/wrong_quote_database/);
  assert.equal(calls,1);
}
for(const bad of [
  {success:true,result:[{success:true,results:[],meta:{changes:1}}]},
  {success:true,result:[{success:true,results:[{test_key:QUOTE_TEST_KEY,run_id:"wrong",commit_sha:sha}],meta:{changes:1}}]},
  {success:true,result:[{success:false,results:[],meta:{changes:0}}]}
]){
  f=fixture();
  const real=f.options.transport;
  store=await createIsolatedQuoteStore({...f.options,transport:async(url,opts)=>
    url===root?real(url,opts):{ok:true,json:async()=>bad}});
  await assert.rejects(()=>runClaimedControlledQuote({...f.input,store}),/quote_claim_result_unverified/);
  assert.equal(f.counts().authCalls,0);
  assert.equal(f.counts().quoteCalls,0);
  f.db.close();
}

// Actual SQLite concurrency, independent connections and simultaneous start.
// No Cloudflare or Guesty network calls.
const dir=mkdtempSync(join(tmpdir(),"zyen-quote-claim-"));
try{
  const path=join(dir,"test.sqlite");
  const db=new DatabaseSync(path);
  db.exec(schema);
  const barrier=new SharedArrayBuffer(4);
  const gate=new Int32Array(barrier);
  const children=["201","202"].map(runId=>{
    const w=new Worker(`
      const {parentPort,workerData}=require("node:worker_threads");
      const {DatabaseSync}=require("node:sqlite");
      const db=new DatabaseSync(workerData.path);
      db.exec("PRAGMA busy_timeout=10000");
      parentPort.postMessage("ready");
      const gate=new Int32Array(workerData.barrier);
      Atomics.wait(gate,0,0,10000);
      const rows=db.prepare(workerData.sql).all(...workerData.params);
      db.close();
      parentPort.postMessage(rows.length);
    `,{eval:true,workerData:{path,barrier,sql:CLAIM_QUOTE_SQL,params:[QUOTE_TEST_KEY,runId,sha]}});
    let readyResolve,doneResolve,doneReject;
    const ready=new Promise(r=>readyResolve=r);
    const done=new Promise((r,j)=>{doneResolve=r;doneReject=j});
    w.on("message",m=>m==="ready"?readyResolve():doneResolve(m));
    w.on("error",doneReject);
    w.on("exit",code=>{if(code!==0)doneReject(Error("worker_failed"));});
    return {ready,done,w};
  });
  try{
    await Promise.race([Promise.all(children.map(x=>x.ready)),Promise.all(children.map(x=>x.done)).then(()=>{throw Error("workers exited early")})]);
    Atomics.store(gate,0,1);Atomics.notify(gate,0,2);
    assert.deepEqual((await Promise.all(children.map(x=>x.done))).sort(),[0,1]);
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM controlled_quote_attempts").get().n,1);
  }finally{
    await Promise.all(children.map(x=>x.w.terminate()));
    db.close();
  }
}finally{rmSync(dir,{recursive:true,force:true});}
console.log("PASS: persistent single-use quote claim across separate runs and commits");
console.log("PASS: uncertain quote outcomes and audit failures cannot release claim");
console.log("PASS: exact isolated D1 REST target and fail-closed claim verification");
console.log("PASS: independent SQLite connections race for one quote claim");

function replacementFixture(){
  const f=fixture();
  f.db.exec(`
    CREATE TABLE booking_requests (
      request_id TEXT PRIMARY KEY, guesty_quote_id TEXT, guesty_sync_status TEXT,
      guesty_sync_attempt_count INTEGER, guesty_sync_claim_token TEXT, guesty_reference TEXT
    );
    CREATE TABLE guesty_inquiry_sync_attempts (request_id TEXT);
  `);
  const old=APPROVED_QUOTE;
  f.db.prepare(`INSERT INTO controlled_quote_attempts
    (test_key,run_id,commit_sha,state,quote_id,quote_expires_at,rate_plan_id,currency,total_cents)
    VALUES (?,?,?,'verified',?,?,?,?,?)`).run(
      QUOTE_TEST_KEY,old.sourceRun,old.sourceCommit,old.quoteId,old.expiresAt,
      old.ratePlanId,old.currency,old.totalCents
    );
  f.db.prepare("INSERT INTO booking_requests VALUES (?,?,'pending',0,NULL,NULL)")
    .run(CONTROLLED_REQUEST_ID,old.quoteId);
  return f;
}

for(const change of [
  "UPDATE booking_requests SET guesty_sync_attempt_count=1",
  "UPDATE booking_requests SET guesty_sync_claim_token='claimed'",
  "UPDATE booking_requests SET guesty_quote_id='other'",
  "UPDATE controlled_quote_attempts SET quote_expires_at='2099-01-01T00:00:00Z'",
  "INSERT INTO guesty_inquiry_sync_attempts SELECT request_id FROM booking_requests",
]){
  const blocked=replacementFixture();
  blocked.db.exec(change);
  const store=await createIsolatedReplacementQuoteStore(blocked.options);
  await assert.rejects(()=>runClaimedControlledQuote({...blocked.input,store}),/already_consumed/);
  assert.equal(blocked.counts().authCalls,0);
  assert.equal(blocked.counts().quoteCalls,0);
  blocked.db.close();
}

{
  const f=replacementFixture();
  const old=f.row();
  const booking=f.db.prepare("SELECT * FROM booking_requests").get();
  const store=await createIsolatedReplacementQuoteStore(f.options);
  const results=await Promise.allSettled([
    runClaimedControlledQuote({...f.input,store}),
    runClaimedControlledQuote({...f.input,store,runId:"101",commitSha:otherSha}),
  ]);
  assert.deepEqual(results.map(result=>result.status).sort(),["fulfilled","rejected"]);
  assert.equal(f.counts().authCalls,1);
  assert.equal(f.counts().quoteCalls,1);
  assert.deepEqual(f.db.prepare("SELECT * FROM controlled_quote_attempts WHERE test_key=?").get(QUOTE_TEST_KEY),old);
  assert.deepEqual(f.db.prepare("SELECT * FROM booking_requests").get(),booking);
  assert.equal(f.db.prepare("SELECT state FROM controlled_quote_attempts WHERE test_key=?")
    .get(REPLACEMENT_QUOTE_TEST_KEY).state,"verified");
  f.db.close();
}
console.log("PASS: one replacement quote claim, guarded by the expired quote and untouched inquiry audit");

{
  const env={
    GITHUB_SHA:sha,GITHUB_EVENT_NAME:"workflow_dispatch",
    GITHUB_REF:"refs/heads/fast-track/nonblocking-inquiry",GITHUB_RUN_ATTEMPT:"1",
    APPROVAL:"CREATE_ONE_REPLACEMENT_CONTROLLED_GUESTY_QUOTE "+sha
  };
  assert.equal(authorizeReplacementQuote(env,sha),true);
  assert.throws(()=>authorizeQuote(env,sha),/quote_approval_required/);
  assert.throws(()=>authorizeReplacementQuote(env,otherSha),/quote_approval_required/);
  for(const override of [
    {GITHUB_EVENT_NAME:"push"},{GITHUB_REF:"refs/heads/main"},{GITHUB_RUN_ATTEMPT:"2"},
    {APPROVAL:"CREATE_ONE_CONTROLLED_GUESTY_QUOTE "+sha}
  ]){
    assert.throws(()=>authorizeReplacementQuote({...env,...override},sha),/quote_approval_required/);
  }
  const workflow=readFileSync(new URL("../.github/workflows/create-isolated-flag-version.yml",import.meta.url),"utf8");
  const job=workflow.split("  create_replacement_controlled_quote:\n")[1]?.split(/\n  \w+:\n/)[0];
  const gate=job.split("\n").find(line=>line.trimStart().startsWith("if:"));
  const requiredGate="    if: ${{ github.event_name == 'workflow_dispatch' && github.ref == 'refs/heads/fast-track/nonblocking-inquiry' && github.run_attempt == '1' && inputs.confirmation == format('CREATE_ONE_REPLACEMENT_CONTROLLED_GUESTY_QUOTE {0}', github.sha) }}";
  assert.ok([requiredGate,requiredGate.replace("github.event_name","false && github.event_name")].includes(gate));
  assert.match(job,/authorize-controlled-quote\.mjs --replacement/);
  assert.match(job,/createIsolatedPostRun130QuoteStore/);
  console.log("PASS: separate commit-pinned first-attempt replacement approval and restricted workflow gate");
}

{
  const f=replacementFixture();
  const store=await createIsolatedReplacementQuoteStore(f.options);
  const ready=await store.inspectClaimGuards();
  assert.deepEqual(ready,{
    replacement_exists:false,exact_expired_quote:true,booking_quote_link:true,
    booking_pending_unused:true,booking_unclaimed:true,booking_no_reference:true,
    inquiry_audit_empty:true,replacement:null
  });
  f.db.exec("UPDATE booking_requests SET guesty_reference=''");
  assert.deepEqual(await store.inspectClaimGuards(),{...ready,booking_no_reference:false});
  f.db.exec("UPDATE booking_requests SET guesty_reference=NULL");
  assert.equal(await store.claim(f.input.runId,sha),true);
  const source={sourceRun:f.input.runId,sourceCommit:sha};
  assert.deepEqual((await store.inspectClaimGuards()).replacement,{state:"claimed",...source});
  const quote={quoteId:"1234567890abcdef12345678",expiresAt:"2027-01-01T00:00:00.000Z",
    ratePlanId:"test-rate-plan",currency:"CAD",totalCents:12345};
  await store.verified(f.input.runId,sha,quote);
  assert.deepEqual((await store.inspectClaimGuards()).replacement,{state:"verified",...source,...quote});
  f.db.exec("UPDATE controlled_quote_attempts SET state='uncertain' WHERE test_key='"+
    REPLACEMENT_QUOTE_TEST_KEY+"'");
  assert.deepEqual((await store.inspectClaimGuards()).replacement,{state:"uncertain",...source});
  assert.equal(f.counts().authCalls,0);
  assert.equal(f.counts().quoteCalls,0);
  f.db.close();
}
console.log("PASS: read-only replacement claim checks classify blockers without exposing row values");

{
  const f=replacementFixture();
  const store=await createIsolatedFreshQuoteStore(f.options);
  await assert.rejects(()=>runClaimedControlledQuote({...f.input,store}),/already_consumed/);
  assert.equal(f.counts().authCalls,0);
  const prior=PRIOR_REPLACEMENT_QUOTE;
  f.db.prepare(`INSERT INTO controlled_quote_attempts
    (test_key,run_id,commit_sha,state,quote_id,quote_expires_at,rate_plan_id,currency,total_cents)
    VALUES (?,?,?,'verified',?,?,?,?,?)`).run(
      REPLACEMENT_QUOTE_TEST_KEY,prior.sourceRun,prior.sourceCommit,prior.quoteId,prior.expiresAt,
      prior.ratePlanId,prior.currency,prior.totalCents
    );
  f.db.prepare("UPDATE controlled_quote_attempts SET total_cents=1 WHERE test_key=?").run(REPLACEMENT_QUOTE_TEST_KEY);
  await assert.rejects(()=>runClaimedControlledQuote({...f.input,store}),/already_consumed/);
  assert.equal(f.counts().authCalls,0);
  f.db.prepare("UPDATE controlled_quote_attempts SET total_cents=? WHERE test_key=?")
    .run(prior.totalCents,REPLACEMENT_QUOTE_TEST_KEY);
  const audits=f.db.prepare("SELECT * FROM controlled_quote_attempts ORDER BY test_key").all();
  const booking=f.db.prepare("SELECT * FROM booking_requests").get();
  const results=await Promise.allSettled([
    runClaimedControlledQuote({...f.input,store}),
    runClaimedControlledQuote({...f.input,store,runId:"101",commitSha:otherSha}),
  ]);
  assert.deepEqual(results.map(result=>result.status).sort(),["fulfilled","rejected"]);
  assert.equal(f.counts().authCalls,1);
  assert.equal(f.counts().quoteCalls,1);
  assert.deepEqual(f.db.prepare("SELECT * FROM controlled_quote_attempts WHERE test_key<>? ORDER BY test_key")
    .all(FRESH_QUOTE_TEST_KEY),audits);
  assert.deepEqual(f.db.prepare("SELECT * FROM booking_requests").get(),booking);
  assert.equal(f.db.prepare("SELECT state FROM controlled_quote_attempts WHERE test_key=?")
    .get(FRESH_QUOTE_TEST_KEY).state,"verified");
  f.db.close();
}
console.log("PASS: fresh quote requires both expired audits and preserves both and the pending booking");

{
  const f=replacementFixture();
  const q=CONSUMED_FRESH_QUOTE;
  const insert=f.db.prepare(`INSERT INTO controlled_quote_attempts
    (test_key,run_id,commit_sha,state,quote_id,quote_expires_at,rate_plan_id,currency,total_cents)
    VALUES (?,?,?,'verified',?,?,?,?,?)`);
  for(const [key,quote] of [[REPLACEMENT_QUOTE_TEST_KEY,PRIOR_REPLACEMENT_QUOTE],[FRESH_QUOTE_TEST_KEY,q]])
    insert.run(key,quote.sourceRun,quote.sourceCommit,quote.quoteId,quote.expiresAt,
      quote.ratePlanId,quote.currency,quote.totalCents);
  f.db.prepare("UPDATE booking_requests SET guesty_quote_id=?").run(q.quoteId);
  const ref="refs/tags/isolated-fresh-inquiry-"+q.quoteId;
  let target="0".repeat(40);
  const github={githubToken:"mock",githubTransport:async(url,options)=>{
    assert.equal(url,"https://api.github.com/repos/zyenhomes/zyenhomes-website/git/ref/"+ref.slice(5));
    assert.equal(options.method,"GET");
    return {status:200,json:async()=>({ref,object:{sha:target,type:"commit"}})};
  }};
  await assert.rejects(()=>createIsolatedNextQuoteStore(f.options,github),/consumed_quote_claim_unverified/);
  assert.equal(f.counts().queryCalls,0);
  target=CONSUMED_INQUIRY_CLOSURE;
  const store=await createIsolatedNextQuoteStore(f.options,github);
  f.db.exec("INSERT INTO guesty_inquiry_sync_attempts SELECT request_id FROM booking_requests");
  await assert.rejects(()=>runClaimedControlledQuote({...f.input,store}),/already_consumed/);
  assert.equal(f.counts().authCalls,0);
  f.db.exec("DELETE FROM guesty_inquiry_sync_attempts");
  const audits=f.db.prepare("SELECT * FROM controlled_quote_attempts ORDER BY test_key").all();
  const booking=f.db.prepare("SELECT * FROM booking_requests").get();
  const results=await Promise.allSettled([
    runClaimedControlledQuote({...f.input,store}),
    runClaimedControlledQuote({...f.input,store,runId:"101",commitSha:otherSha}),
  ]);
  assert.deepEqual(results.map(result=>result.status).sort(),["fulfilled","rejected"]);
  assert.equal(f.counts().authCalls,1);
  assert.equal(f.counts().quoteCalls,1);
  assert.deepEqual(f.db.prepare("SELECT * FROM controlled_quote_attempts WHERE test_key<>? ORDER BY test_key")
    .all(NEXT_QUOTE_TEST_KEY),audits);
  assert.deepEqual(f.db.prepare("SELECT * FROM booking_requests").get(),booking);
  f.db.close();
}
console.log("PASS: one new claim after the consumed quote, with all prior records preserved");

{
  const f=replacementFixture();
  const q=PREVIOUS_CONSUMED_QUOTE;
  const insert=f.db.prepare(`INSERT INTO controlled_quote_attempts
    (test_key,run_id,commit_sha,state,quote_id,quote_expires_at,rate_plan_id,currency,total_cents)
    VALUES (?,?,?,'verified',?,?,?,?,?)`);
  for(const [key,quote] of [[REPLACEMENT_QUOTE_TEST_KEY,PRIOR_REPLACEMENT_QUOTE],[FRESH_QUOTE_TEST_KEY,CONSUMED_FRESH_QUOTE],[NEXT_QUOTE_TEST_KEY,q]])
    insert.run(key,quote.sourceRun,quote.sourceCommit,quote.quoteId,quote.expiresAt,
      quote.ratePlanId,quote.currency,quote.totalCents);
  f.db.prepare("UPDATE booking_requests SET guesty_quote_id=?").run(q.quoteId);
  const ref="refs/tags/isolated-fresh-inquiry-"+q.quoteId;
  let target="0".repeat(40);
  const github={githubToken:"mock",githubTransport:async(url,options)=>{
    assert.equal(url,"https://api.github.com/repos/zyenhomes/zyenhomes-website/git/ref/"+ref.slice(5));
    assert.equal(options.method,"GET");
    return {status:200,json:async()=>({ref,object:{sha:target,type:"commit"}})};
  }};
  await assert.rejects(()=>createIsolatedFollowupQuoteStore(f.options,github),/consumed_quote_claim_unverified/);
  assert.equal(f.counts().queryCalls,0);
  target=LATEST_CONSUMED_INQUIRY_CLOSURE;
  const store=await createIsolatedFollowupQuoteStore(f.options,github);
  f.db.exec("INSERT INTO guesty_inquiry_sync_attempts SELECT request_id FROM booking_requests");
  await assert.rejects(()=>runClaimedControlledQuote({...f.input,store}),/already_consumed/);
  assert.equal(f.counts().authCalls,0);
  f.db.exec("DELETE FROM guesty_inquiry_sync_attempts");
  const audits=f.db.prepare("SELECT * FROM controlled_quote_attempts ORDER BY test_key").all();
  const booking=f.db.prepare("SELECT * FROM booking_requests").get();
  const results=await Promise.allSettled([
    runClaimedControlledQuote({...f.input,store}),
    runClaimedControlledQuote({...f.input,store,runId:"101",commitSha:otherSha}),
  ]);
  assert.deepEqual(results.map(result=>result.status).sort(),["fulfilled","rejected"]);
  assert.equal(f.counts().authCalls,1);
  assert.equal(f.counts().quoteCalls,1);
  assert.deepEqual(f.db.prepare("SELECT * FROM controlled_quote_attempts WHERE test_key<>? ORDER BY test_key")
    .all(FOLLOWUP_QUOTE_TEST_KEY),audits);
  assert.deepEqual(f.db.prepare("SELECT * FROM booking_requests").get(),booking);
  f.db.close();
}
console.log("PASS: one follow-up claim after run 108, with all four prior quote audits preserved");

{
  const f=replacementFixture();
  const q=RUN_114_CONSUMED_QUOTE;
  const insert=f.db.prepare(`INSERT INTO controlled_quote_attempts
    (test_key,run_id,commit_sha,state,quote_id,quote_expires_at,rate_plan_id,currency,total_cents)
    VALUES (?,?,?,'verified',?,?,?,?,?)`);
  for(const [key,quote] of [[REPLACEMENT_QUOTE_TEST_KEY,PRIOR_REPLACEMENT_QUOTE],[FRESH_QUOTE_TEST_KEY,CONSUMED_FRESH_QUOTE],[NEXT_QUOTE_TEST_KEY,PREVIOUS_CONSUMED_QUOTE],[FOLLOWUP_QUOTE_TEST_KEY,q]])
    insert.run(key,quote.sourceRun,quote.sourceCommit,quote.quoteId,quote.expiresAt,
      quote.ratePlanId,quote.currency,quote.totalCents);
  f.db.prepare("UPDATE booking_requests SET guesty_quote_id=?").run(q.quoteId);
  const ref="refs/tags/isolated-fresh-inquiry-"+q.quoteId;
  let target="0".repeat(40);
  const github={githubToken:"mock",githubTransport:async(url,options)=>{
    assert.equal(url,"https://api.github.com/repos/zyenhomes/zyenhomes-website/git/ref/"+ref.slice(5));
    assert.equal(options.method,"GET");
    return {status:200,json:async()=>({ref,object:{sha:target,type:"commit"}})};
  }};
  await assert.rejects(()=>createIsolatedPostRun114QuoteStore(f.options,github),/consumed_quote_claim_unverified/);
  assert.equal(f.counts().queryCalls,0);
  target=RUN_114_CLOSURE;
  const store=await createIsolatedPostRun114QuoteStore(f.options,github);
  f.db.exec("INSERT INTO guesty_inquiry_sync_attempts SELECT request_id FROM booking_requests");
  await assert.rejects(()=>runClaimedControlledQuote({...f.input,store}),/already_consumed/);
  assert.equal(f.counts().authCalls,0);
  f.db.exec("DELETE FROM guesty_inquiry_sync_attempts");
  const audits=f.db.prepare("SELECT * FROM controlled_quote_attempts ORDER BY test_key").all();
  const booking=f.db.prepare("SELECT * FROM booking_requests").get();
  const results=await Promise.allSettled([
    runClaimedControlledQuote({...f.input,store}),
    runClaimedControlledQuote({...f.input,store,runId:"101",commitSha:otherSha}),
  ]);
  assert.deepEqual(results.map(result=>result.status).sort(),["fulfilled","rejected"]);
  assert.equal(f.counts().authCalls,1);
  assert.equal(f.counts().quoteCalls,1);
  assert.deepEqual(f.db.prepare("SELECT * FROM controlled_quote_attempts WHERE test_key<>? ORDER BY test_key")
    .all(POST_RUN_114_QUOTE_TEST_KEY),audits);
  assert.deepEqual(f.db.prepare("SELECT * FROM booking_requests").get(),booking);
  f.db.close();
}
console.log("PASS: one follow-up claim after run 114, with all five prior quote audits preserved");

{
  const f=replacementFixture();
  const q=RUN_120_CONSUMED_QUOTE;
  const insert=f.db.prepare(`INSERT INTO controlled_quote_attempts
    (test_key,run_id,commit_sha,state,quote_id,quote_expires_at,rate_plan_id,currency,total_cents)
    VALUES (?,?,?,'verified',?,?,?,?,?)`);
  for(const [key,quote] of [[REPLACEMENT_QUOTE_TEST_KEY,PRIOR_REPLACEMENT_QUOTE],[FRESH_QUOTE_TEST_KEY,CONSUMED_FRESH_QUOTE],[NEXT_QUOTE_TEST_KEY,PREVIOUS_CONSUMED_QUOTE],[FOLLOWUP_QUOTE_TEST_KEY,RUN_114_CONSUMED_QUOTE],[POST_RUN_114_QUOTE_TEST_KEY,q]])
    insert.run(key,quote.sourceRun,quote.sourceCommit,quote.quoteId,quote.expiresAt,
      quote.ratePlanId,quote.currency,quote.totalCents);
  f.db.prepare("UPDATE booking_requests SET guesty_quote_id=?").run(q.quoteId);
  const ref="refs/tags/isolated-fresh-inquiry-"+q.quoteId;
  let target="0".repeat(40);
  const github={githubToken:"mock",githubTransport:async(url,options)=>{
    assert.equal(url,"https://api.github.com/repos/zyenhomes/zyenhomes-website/git/ref/"+ref.slice(5));
    assert.equal(options.method,"GET");
    return {status:200,json:async()=>({ref,object:{sha:target,type:"commit"}})};
  }};
  await assert.rejects(()=>createIsolatedPostRun120QuoteStore(f.options,github),/consumed_quote_claim_unverified/);
  assert.equal(f.counts().queryCalls,0);
  target=RUN_120_CLOSURE;
  const store=await createIsolatedPostRun120QuoteStore(f.options,github);
  f.db.exec("INSERT INTO guesty_inquiry_sync_attempts SELECT request_id FROM booking_requests");
  await assert.rejects(()=>runClaimedControlledQuote({...f.input,store}),/already_consumed/);
  assert.equal(f.counts().authCalls,0);
  f.db.exec("DELETE FROM guesty_inquiry_sync_attempts");
  const audits=f.db.prepare("SELECT * FROM controlled_quote_attempts ORDER BY test_key").all();
  const booking=f.db.prepare("SELECT * FROM booking_requests").get();
  const results=await Promise.allSettled([
    runClaimedControlledQuote({...f.input,store}),
    runClaimedControlledQuote({...f.input,store,runId:"101",commitSha:otherSha}),
  ]);
  assert.deepEqual(results.map(result=>result.status).sort(),["fulfilled","rejected"]);
  assert.equal(f.counts().authCalls,1);
  assert.equal(f.counts().quoteCalls,1);
  assert.deepEqual(f.db.prepare("SELECT * FROM controlled_quote_attempts WHERE test_key<>? ORDER BY test_key")
    .all(POST_RUN_120_QUOTE_TEST_KEY),audits);
  assert.deepEqual(f.db.prepare("SELECT * FROM booking_requests").get(),booking);
  f.db.close();
}
console.log("PASS: one follow-up claim after run 120, with all six prior quote audits preserved");

{
  const f=replacementFixture();
  const q=RUN_125_CONSUMED_QUOTE;
  const insert=f.db.prepare(`INSERT INTO controlled_quote_attempts
    (test_key,run_id,commit_sha,state,quote_id,quote_expires_at,rate_plan_id,currency,total_cents)
    VALUES (?,?,?,'verified',?,?,?,?,?)`);
  for(const [key,quote] of [[REPLACEMENT_QUOTE_TEST_KEY,PRIOR_REPLACEMENT_QUOTE],[FRESH_QUOTE_TEST_KEY,CONSUMED_FRESH_QUOTE],[NEXT_QUOTE_TEST_KEY,PREVIOUS_CONSUMED_QUOTE],[FOLLOWUP_QUOTE_TEST_KEY,RUN_114_CONSUMED_QUOTE],[POST_RUN_114_QUOTE_TEST_KEY,RUN_120_CONSUMED_QUOTE],[POST_RUN_120_QUOTE_TEST_KEY,q]])
    insert.run(key,quote.sourceRun,quote.sourceCommit,quote.quoteId,quote.expiresAt,
      quote.ratePlanId,quote.currency,quote.totalCents);
  f.db.prepare("UPDATE booking_requests SET guesty_quote_id=?").run(q.quoteId);
  const ref="refs/tags/isolated-fresh-inquiry-"+q.quoteId;
  let target="0".repeat(40);
  const github={githubToken:"mock",githubTransport:async(url,options)=>{
    assert.equal(url,"https://api.github.com/repos/zyenhomes/zyenhomes-website/git/ref/"+ref.slice(5));
    assert.equal(options.method,"GET");
    return {status:200,json:async()=>({ref,object:{sha:target,type:"commit"}})};
  }};
  await assert.rejects(()=>createIsolatedPostRun125QuoteStore(f.options,github),/consumed_quote_claim_unverified/);
  assert.equal(f.counts().queryCalls,0);
  target=RUN_125_CLOSURE;
  const store=await createIsolatedPostRun125QuoteStore(f.options,github);
  f.db.exec("INSERT INTO guesty_inquiry_sync_attempts SELECT request_id FROM booking_requests");
  await assert.rejects(()=>runClaimedControlledQuote({...f.input,store}),/already_consumed/);
  assert.equal(f.counts().authCalls,0);
  f.db.exec("DELETE FROM guesty_inquiry_sync_attempts");
  const audits=f.db.prepare("SELECT * FROM controlled_quote_attempts ORDER BY test_key").all();
  const booking=f.db.prepare("SELECT * FROM booking_requests").get();
  const results=await Promise.allSettled([
    runClaimedControlledQuote({...f.input,store}),
    runClaimedControlledQuote({...f.input,store,runId:"101",commitSha:otherSha}),
  ]);
  assert.deepEqual(results.map(result=>result.status).sort(),["fulfilled","rejected"]);
  assert.equal(f.counts().authCalls,1);
  assert.equal(f.counts().quoteCalls,1);
  assert.deepEqual(f.db.prepare("SELECT * FROM controlled_quote_attempts WHERE test_key<>? ORDER BY test_key")
    .all(POST_RUN_125_QUOTE_TEST_KEY),audits);
  assert.deepEqual(f.db.prepare("SELECT * FROM booking_requests").get(),booking);
  f.db.close();
}
console.log("PASS: one follow-up claim after run 125, with all seven prior quote audits preserved");

{
  const f=replacementFixture();
  const q=RUN_130_CONSUMED_QUOTE;
  const insert=f.db.prepare(`INSERT INTO controlled_quote_attempts
    (test_key,run_id,commit_sha,state,quote_id,quote_expires_at,rate_plan_id,currency,total_cents)
    VALUES (?,?,?,'verified',?,?,?,?,?)`);
  for(const [key,quote] of [[REPLACEMENT_QUOTE_TEST_KEY,PRIOR_REPLACEMENT_QUOTE],[FRESH_QUOTE_TEST_KEY,CONSUMED_FRESH_QUOTE],[NEXT_QUOTE_TEST_KEY,PREVIOUS_CONSUMED_QUOTE],[FOLLOWUP_QUOTE_TEST_KEY,RUN_114_CONSUMED_QUOTE],[POST_RUN_114_QUOTE_TEST_KEY,RUN_120_CONSUMED_QUOTE],[POST_RUN_120_QUOTE_TEST_KEY,RUN_125_CONSUMED_QUOTE],[POST_RUN_125_QUOTE_TEST_KEY,q]])
    insert.run(key,quote.sourceRun,quote.sourceCommit,quote.quoteId,quote.expiresAt,
      quote.ratePlanId,quote.currency,quote.totalCents);
  f.db.prepare("UPDATE booking_requests SET guesty_quote_id=?").run(q.quoteId);
  const ref="refs/tags/isolated-fresh-inquiry-"+q.quoteId;
  let target="0".repeat(40);
  const github={githubToken:"mock",githubTransport:async(url,options)=>{
    assert.equal(url,"https://api.github.com/repos/zyenhomes/zyenhomes-website/git/ref/"+ref.slice(5));
    assert.equal(options.method,"GET");
    return {status:200,json:async()=>({ref,object:{sha:target,type:"commit"}})};
  }};
  await assert.rejects(()=>createIsolatedPostRun130QuoteStore(f.options,github),/consumed_quote_claim_unverified/);
  assert.equal(f.counts().queryCalls,0);
  target=RUN_130_CLOSURE;
  const store=await createIsolatedPostRun130QuoteStore(f.options,github);
  f.db.exec("INSERT INTO guesty_inquiry_sync_attempts SELECT request_id FROM booking_requests");
  await assert.rejects(()=>runClaimedControlledQuote({...f.input,store}),/already_consumed/);
  assert.equal(f.counts().authCalls,0);
  f.db.exec("DELETE FROM guesty_inquiry_sync_attempts");
  f.db.prepare("UPDATE booking_requests SET guesty_quote_id=?").run(RUN_125_CONSUMED_QUOTE.quoteId);
  await assert.rejects(()=>runClaimedControlledQuote({...f.input,store}),/already_consumed/);
  assert.equal(f.counts().authCalls,0);
  f.db.prepare("UPDATE booking_requests SET guesty_quote_id=?").run(q.quoteId);
  const audits=f.db.prepare("SELECT * FROM controlled_quote_attempts ORDER BY test_key").all();
  const booking=f.db.prepare("SELECT * FROM booking_requests").get();
  const results=await Promise.allSettled([
    runClaimedControlledQuote({...f.input,store}),
    runClaimedControlledQuote({...f.input,store,runId:"101",commitSha:otherSha}),
  ]);
  assert.deepEqual(results.map(result=>result.status).sort(),["fulfilled","rejected"]);
  assert.equal(f.counts().authCalls,1);
  assert.equal(f.counts().quoteCalls,1);
  assert.deepEqual(f.db.prepare("SELECT * FROM controlled_quote_attempts WHERE test_key<>? ORDER BY test_key")
    .all(POST_RUN_130_QUOTE_TEST_KEY),audits);
  assert.deepEqual(f.db.prepare("SELECT * FROM booking_requests").get(),booking);
  f.db.close();
}
console.log("PASS: one follow-up claim after run 130, with all eight prior quote audits preserved");

for(const wrongListing of [false,true]){
  const f=fixture();
  f.db.prepare(CLAIM_QUOTE_SQL).get(QUOTE_TEST_KEY,"100",sha);
  const prior=f.row();
  let requests=0;
  const transport=async(url,options)=>{
    if(url.startsWith(root))return f.options.transport(url,options);
    requests++;
    assert.equal(new URL(url).pathname,"/v1/quotes");
    assert.equal(options.method,"POST");
    const {listingId,checkInDateLocalized,checkOutDateLocalized,guestsCount}=JSON.parse(options.body);
    assert.deepEqual([listingId,checkInDateLocalized,checkOutDateLocalized,guestsCount],
      ["69140412df75040043bc8c0d","2027-01-18","2027-01-20",6]);
    return {ok:true,json:async()=>({...quote(),unitTypeId:wrongListing?TEST_BOOKING.listingId:PLATER_TEST_BOOKING.listingId})};
  };
  const input={...f.input,...f.options,transport};
  if(wrongListing)await assert.rejects(()=>runClaimedPlaterQuote(input),/quote_attempt_uncertain_do_not_retry/);
  else assert.equal((await runClaimedPlaterQuote(input)).totalCents,157950);
  await assert.rejects(()=>runClaimedPlaterQuote({...input,runId:"101",commitSha:otherSha}),/already_consumed/);
  assert.equal(f.counts().authCalls,1);
  assert.equal(requests,1);
  const read=f.db.prepare("SELECT * FROM controlled_quote_attempts WHERE test_key=?");
  assert.deepEqual(read.get(QUOTE_TEST_KEY),prior);
  assert.equal(read.get(PLATER_QUOTE_TEST_KEY).state,wrongListing?"uncertain":"verified");
  f.db.close();
}
console.log("PASS: isolated 109 Plater claim validates exact listing, dates and guest count, and blocks duplicates");

{
  const f=replacementFixture();
  f.db.prepare("UPDATE booking_requests SET guesty_quote_id=?,guesty_sync_status='uncertain',guesty_sync_attempt_count=1")
    .run(APPROVED_PLATER_QUOTE.quoteId);
  let requests=0;
  const transport=async(url,options)=>{
    if(url.startsWith(root))return f.options.transport(url,options);
    requests++;
    assert.equal(options.method,"POST");
    assert.equal(new URL(url).pathname,"/v1/quotes");
    const {listingId,checkInDateLocalized,checkOutDateLocalized,guestsCount}=JSON.parse(options.body);
    assert.deepEqual([listingId,checkInDateLocalized,checkOutDateLocalized,guestsCount],
      [PLATER_TEST_BOOKING.listingId,"2027-01-18","2027-01-20",6]);
    return {ok:true,json:async()=>({...quote(),unitTypeId:PLATER_TEST_BOOKING.listingId})};
  };
  const input={...f.input,...f.options,transport};
  await assert.rejects(()=>runClaimedFreshPlaterQuote(input),/already_consumed/);
  const prior=APPROVED_PLATER_QUOTE;
  const seed=f.db.prepare(`INSERT INTO controlled_quote_attempts
    (test_key,run_id,commit_sha,state,quote_id,quote_expires_at,rate_plan_id,currency,total_cents)
    VALUES(?,?,?,'verified',?,?,?,?,?)`);
  seed.run(PLATER_QUOTE_TEST_KEY,prior.sourceRun,prior.sourceCommit,prior.quoteId,
    prior.expiresAt,prior.ratePlanId,prior.currency,prior.totalCents+1);
  await assert.rejects(()=>runClaimedFreshPlaterQuote(input),/already_consumed/);
  assert.equal(f.counts().authCalls,0);
  assert.equal(requests,0);
  f.db.prepare("UPDATE controlled_quote_attempts SET total_cents=? WHERE test_key=?")
    .run(prior.totalCents,PLATER_QUOTE_TEST_KEY);
  const booking=f.db.prepare("SELECT * FROM booking_requests").all();
  const previous=f.db.prepare("SELECT * FROM controlled_quote_attempts WHERE test_key=?").get(PLATER_QUOTE_TEST_KEY);
  const results=await Promise.allSettled([
    runClaimedFreshPlaterQuote(input),
    runClaimedFreshPlaterQuote({...input,runId:"101",commitSha:otherSha}),
  ]);
  assert.deepEqual(results.map(r=>r.status).sort(),["fulfilled","rejected"]);
  assert.equal(f.counts().authCalls,1);
  assert.equal(requests,1);
  assert.deepEqual(f.db.prepare("SELECT * FROM booking_requests").all(),booking);
  assert.deepEqual(f.db.prepare("SELECT * FROM controlled_quote_attempts WHERE test_key=?").get(PLATER_QUOTE_TEST_KEY),previous);
  assert.equal(f.db.prepare("SELECT state FROM controlled_quote_attempts WHERE test_key=?").get(FRESH_PLATER_QUOTE_TEST_KEY).state,"verified");
  f.db.close();
}
console.log("PASS: fresh Plater quote requires the exact expired prior audit and preserves existing records");

{
  const f=fixture();
  let requests=0;
  const transport=async(url,options)=>{
    if(url.startsWith(root))return f.options.transport(url,options);
    requests++;
    assert.equal(new URL(url).pathname,"/v1/quotes");
    assert.equal(options.method,"POST");
    const body=JSON.parse(options.body);
    assert.deepEqual([body.listingId,body.checkInDateLocalized,body.checkOutDateLocalized,body.guestsCount],
      [PLATER_TEST_BOOKING.listingId,"2027-01-10","2027-01-12",6]);
    return {ok:true,json:async()=>({...quote(),unitTypeId:body.listingId,
      checkInDateLocalized:body.checkInDateLocalized,checkOutDateLocalized:body.checkOutDateLocalized})};
  };
  f.db.prepare(CLAIM_QUOTE_SQL).get(PLATER_QUOTE_TEST_KEY,"99",sha);
  const read=f.db.prepare("SELECT * FROM controlled_quote_attempts WHERE test_key=?");
  const prior=read.get(PLATER_QUOTE_TEST_KEY);
  const input={...f.input,...f.options,transport};
  const results=await Promise.allSettled([runClaimedPlaterJan10Quote(input),
    runClaimedPlaterJan10Quote({...input,runId:"101",commitSha:otherSha})]);
  assert.deepEqual(results.map(result=>result.status).sort(),["fulfilled","rejected"]);
  assert.equal(f.counts().authCalls,1);
  assert.equal(requests,1);
  assert.deepEqual(read.get(PLATER_QUOTE_TEST_KEY),prior);
  assert.equal(read.get(PLATER_JAN10_QUOTE_TEST_KEY).state,"verified");
  f.db.close();
}
console.log("PASS: January 10–12 Plater quote is pinned, independent and single-use");

for(const [runQuote,testKey,checkIn,checkOut,authorize,command] of [
  [runClaimedPlaterJan10QuoteOnly,PLATER_JAN10_QUOTE_ONLY_TEST_KEY,"2027-01-10","2027-01-12",authorizePlaterJan10QuoteOnly,"CREATE_ONE_PLATER_JAN10_QUOTE_ONLY"],
  [runClaimedPlaterJan13QuoteOnly,PLATER_JAN13_QUOTE_ONLY_TEST_KEY,"2027-01-13","2027-01-15",authorizePlaterJan13QuoteOnly,"CREATE_ONE_PLATER_JAN13_QUOTE_ONLY"]
]){
  const f=fixture();
  let requests=0;
  const transport=async(url,options)=>{
    if(url.startsWith(root))return f.options.transport(url,options);
    requests++;
    assert.equal(new URL(url).pathname,"/v1/quotes");
    assert.equal(options.method,"POST");
    const body=JSON.parse(options.body);
    assert.deepEqual([body.listingId,body.checkInDateLocalized,body.checkOutDateLocalized,body.guestsCount],
      [PLATER_TEST_BOOKING.listingId,checkIn,checkOut,6]);
    return {ok:true,json:async()=>({...quote(),unitTypeId:body.listingId,
      checkInDateLocalized:body.checkInDateLocalized,checkOutDateLocalized:body.checkOutDateLocalized})};
  };
  f.db.prepare(CLAIM_QUOTE_SQL).get(PLATER_JAN10_QUOTE_TEST_KEY,"99",sha);
  const read=f.db.prepare("SELECT * FROM controlled_quote_attempts WHERE test_key=?");
  const prior=read.get(PLATER_JAN10_QUOTE_TEST_KEY);
  f.db.exec(`CREATE TABLE booking_requests (request_id TEXT, sync_status TEXT);
    INSERT INTO booking_requests VALUES ('controlled-109-20270110-20270112-v1','processing');
    CREATE TABLE guesty_inquiry_sync_attempts (attempt_id TEXT, outcome TEXT);
    INSERT INTO guesty_inquiry_sync_attempts VALUES ('attempt-47875375620','uncertain');`);
  const audit=f.db.prepare("SELECT * FROM guesty_inquiry_sync_attempts");
  const priorAudit=audit.all();
  const booking=f.db.prepare("SELECT * FROM booking_requests").all();
  const approval={GITHUB_SHA:sha,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/fast-track/nonblocking-inquiry",
    GITHUB_RUN_ATTEMPT:"1",APPROVAL:command+" "+sha};
  assert.equal(authorize(approval,sha),true);
  assert.throws(()=>authorize({...approval,APPROVAL:"CREATE_ONE_PLATER_CONTROLLED_GUESTY_QUOTE "+sha},sha),/quote_approval_required/);
  assert.throws(()=>authorize({...approval,GITHUB_RUN_ATTEMPT:"2"},sha),/quote_approval_required/);
  const input={...f.input,...f.options,transport};
  const results=await Promise.allSettled([runQuote(input),
    runQuote({...input,runId:"101",commitSha:otherSha})]);
  assert.deepEqual(results.map(result=>result.status).sort(),["fulfilled","rejected"]);
  assert.equal(f.counts().authCalls,1);
  assert.equal(requests,1);
  assert.deepEqual(read.get(PLATER_JAN10_QUOTE_TEST_KEY),prior);
  assert.equal(read.get(testKey).state,"verified");
  assert.deepEqual(f.db.prepare("SELECT * FROM booking_requests").all(),booking);
  assert.deepEqual(audit.all(),priorAudit);
  f.db.close();
}
console.log("PASS: separate January Plater quote-only approval and claim preserve the prior claim and booking");

{
 const q=APPROVED_PLATER_JAN13_QUOTE,requestId="controlled-109-20270113-20270115-v1";
 const approval={GITHUB_SHA:sha,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/fast-track/nonblocking-inquiry",
  GITHUB_RUN_ATTEMPT:"1",APPROVAL:"CREATE_ONE_FRESH_PLATER_JAN13_QUOTE_ONLY "+sha};
 assert.equal(authorizeFreshPlaterJan13QuoteOnly(approval,sha),true);
 assert.throws(()=>authorizeFreshPlaterJan13QuoteOnly({...approval,APPROVAL:"CREATE_ONE_PLATER_JAN13_QUOTE_ONLY "+sha},sha),/quote_approval_required/);
 for(const blocker of ["none","attempt","audit","wrong_quote_audit"]){
  const f=replacementFixture();
  try{
   f.db.prepare(`INSERT INTO controlled_quote_attempts
    (test_key,run_id,commit_sha,state,quote_id,quote_expires_at,rate_plan_id,currency,total_cents)
    VALUES (?,?,?,'verified',?,?,?,?,?)`).run(PLATER_JAN13_QUOTE_ONLY_TEST_KEY,q.sourceRun,q.sourceCommit,q.quoteId,q.expiresAt,q.ratePlanId,q.currency,q.totalCents);
   f.db.prepare("INSERT INTO booking_requests VALUES (?,?,'pending',?,NULL,NULL)").run(requestId,q.quoteId,blocker==="attempt"?1:0);
   if(blocker==="audit")f.db.prepare("INSERT INTO guesty_inquiry_sync_attempts VALUES (?)").run(requestId);
   if(blocker==="wrong_quote_audit")f.db.prepare("UPDATE controlled_quote_attempts SET run_id='999' WHERE test_key=?").run(PLATER_JAN13_QUOTE_ONLY_TEST_KEY);
   const bookings=f.db.prepare("SELECT * FROM booking_requests"),audits=f.db.prepare("SELECT * FROM guesty_inquiry_sync_attempts");
   const before=[bookings.all(),audits.all()];
   const prior=f.db.prepare("SELECT * FROM controlled_quote_attempts WHERE test_key=?");
   const priorBefore=prior.get(PLATER_JAN13_QUOTE_ONLY_TEST_KEY);
   let posts=0;
   const transport=async(url,options)=>{
    if(url.startsWith(root))return f.options.transport(url,options);
    posts++;
    assert.equal(new URL(url).pathname,"/v1/quotes");
    assert.equal(options.method,"POST");
    const body=JSON.parse(options.body);
    assert.deepEqual([body.listingId,body.checkInDateLocalized,body.checkOutDateLocalized,body.guestsCount],
     [PLATER_TEST_BOOKING.listingId,"2027-01-13","2027-01-15",6]);
    return {ok:true,json:async()=>({...quote(),unitTypeId:body.listingId,
     checkInDateLocalized:body.checkInDateLocalized,checkOutDateLocalized:body.checkOutDateLocalized})};
   };
   const args={...f.input,...f.options,transport};
   if(blocker==="none"){
    const result=await Promise.allSettled([runClaimedFreshPlaterJan13QuoteOnly(args),
     runClaimedFreshPlaterJan13QuoteOnly({...args,runId:"101",commitSha:otherSha})]);
    assert.deepEqual(result.map(x=>x.status).sort(),["fulfilled","rejected"]);
    assert.equal(prior.get(FRESH_PLATER_JAN13_QUOTE_ONLY_TEST_KEY).state,"verified");
   }else await assert.rejects(()=>runClaimedFreshPlaterJan13QuoteOnly(args),/already_consumed/);
   assert.equal(posts,blocker==="none"?1:0);
   assert.equal(f.counts().authCalls,posts);
   assert.deepEqual([bookings.all(),audits.all()],before);
   assert.deepEqual(prior.get(PLATER_JAN13_QUOTE_ONLY_TEST_KEY),priorBefore);
  }finally{f.db.close();}
 }
}
console.log("PASS: fresh January 13–15 quote requires the verified prior quote and untouched booking, claims once, and preserves booking and audit rows");
