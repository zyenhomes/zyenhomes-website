import assert from "node:assert/strict";
import {runControlledOrchestration as run} from "../cloudflare/guesty-nonblocking-live-orchestration.js";
import {executeWithInjectedTransport as send} from "../cloudflare/guesty-nonblocking-execution-candidate.js";
import {DISABLED_FLAGS} from "../cloudflare/guesty-nonblocking-controlled-guard.js";
import {TEST_BOOKING} from "./controlled-guesty-quote.mjs";
import {QUOTE_TEST_KEY} from "./controlled-guesty-quote-claim.mjs";
import {CONTROLLED_REQUEST_ID,PROPERTY_ID,READ_QUOTE_SQL} from "./controlled-booking-record.mjs";
const now=Date.parse("2026-11-28T12:00:00Z");
const id="1234567890abcdef12345678",rid="abcdef1234567890abcdef12";
function fixture(){
 let time=now,reads=0,sends=0,claims=0,recordings=0,auth=0;
 const a={approved:true,requestId:CONTROLLED_REQUEST_ID,attemptId:"attempt-001",claimToken:"claim-001",
   propertyId:PROPERTY_ID,checkIn:TEST_BOOKING.checkIn,checkOut:TEST_BOOKING.checkOut,guests:TEST_BOOKING.guests,
   accountId:TEST_BOOKING.accountId,listingId:TEST_BOOKING.listingId,quoteId:id,ratePlanId:"rate-1",
   currency:"CAD",totalCents:157950,guestEmail:"test@example.invalid",guestPhone:"+14165550100",
   issuedAt:new Date(now).toISOString(),expiresAt:new Date(now+60000).toISOString(),
   quoteExpiresAt:new Date(now+300000).toISOString()};
 const record={request_id:a.requestId,property_id:a.propertyId,guest_name:"Zyen Test",
   guest_email:a.guestEmail,guest_phone:a.guestPhone,check_in:a.checkIn,check_out:a.checkOut,
   guests:a.guests,quote_total_cents:a.totalCents,quote_currency:a.currency,request_status:"received",
   guesty_reference:null,marketing_consent:0,guesty_quote_id:id,
   guesty_sync_status:"pending",guesty_sync_claim_token:null,guesty_sync_attempt_count:0};
 const audit={test_key:QUOTE_TEST_KEY,state:"verified",quote_id:id,quote_expires_at:a.quoteExpiresAt,
   rate_plan_id:a.ratePlanId,currency:a.currency,total_cents:a.totalCents};
 const quote={_id:id,accountId:a.accountId,unitTypeId:a.listingId,checkInDateLocalized:a.checkIn,
   checkOutDateLocalized:a.checkOut,guestsCount:a.guests,status:"valid",expiresAt:a.quoteExpiresAt,
   rates:{ratePlans:[{ratePlan:{_id:a.ratePlanId,money:{currency:"CAD",invoiceItems:[{amount:1579.5}]}}}]}};
 const env={GUESTY_TEST_MODE:"controlled_live",GUESTY_ISOLATED_INQUIRY_TEST_ENABLED:"true",
   GUESTY_OPEN_API_AUTH_ENABLED:"true",GUESTY_EXPECTED_ACCOUNT_ID:a.accountId,
   GUESTY_CONTROLLED_EXECUTION_DEADLINE:new Date(now+300000).toISOString(),
   ...Object.fromEntries(DISABLED_FLAGS.map(k=>[k,"false"])),GUESTY_ISOLATED_APPROVAL_JSON:JSON.stringify(a)};
 const db={prepare(sql){return {bind(...args){return {
   first:async()=>sql===READ_QUOTE_SQL?{...audit}:{...record},
   run:async()=>{recordings++;return {success:true,meta:{changes:1}}}
 }}}},async batch(){
   if(record.guesty_sync_claim_token!==null)return [{success:true,results:[]},{success:true,meta:{changes:0}}];
   claims++;record.guesty_sync_claim_token=a.claimToken;record.guesty_sync_status="processing";record.guesty_sync_attempt_count=1;
   return [{success:true,results:[{request_id:a.requestId,guesty_sync_claim_token:a.claimToken}]},{success:true,meta:{changes:1}}];
 }};
 const input={env,db,clock:()=>time,readQuote:async()=>{reads++;return quote;},getToken:async()=>{auth++;return "mock";},
   readReservation:async()=>({_id:rid,status:"inquiry",quoteId:id,accountId:a.accountId,
     stay:[{unitTypeId:a.listingId,checkInDateLocalized:a.checkIn,checkOutDateLocalized:a.checkOut,guestsCount:a.guests}]}),
   send,transport:async(url,opts)=>{sends++;const body=JSON.parse(opts.body);
     assert.equal(body.ratePlanId,"rate-1");assert.equal(body.status,"inquiry");
     return {status:200,json:async()=>({reservationId:rid,status:"inquiry",quoteId:id,unitTypeId:a.listingId})};}};
 return {a,record,audit,quote,env,input,db,advance:t=>time=t,approve:()=>env.GUESTY_ISOLATED_APPROVAL_JSON=JSON.stringify(a),
   counts:()=>({reads,sends,claims,recordings,auth})};
}
let f=fixture();
let out=await run(f.input);
assert.equal(out.reconciled,true);assert.equal(out.auditRecorded,true);
assert.equal(f.counts().sends,1);
assert.equal((await run(f.input)).state,"blocked");assert.equal(f.counts().sends,1);
for(const mutate of [
 f=>{f.a.approved=false;f.approve()},f=>{f.a.requestId="another-request";f.approve()},
 f=>{f.a.propertyId="116-tyrolean";f.approve()},f=>{f.a.ratePlanId="other";f.approve()},
 f=>{f.a.totalCents++;f.approve()},f=>{f.a.guestEmail="other@example.invalid";f.approve()},
 f=>{f.a.expiresAt=new Date(now+300001).toISOString();f.approve()},
 f=>{f.a.quoteExpiresAt=new Date(now+1000).toISOString();f.approve()},
 f=>{f.audit.state="uncertain"},f=>{f.audit.rate_plan_id="other"},
 f=>{f.audit.total_cents++},f=>{f.audit.quote_expires_at=new Date(now+300001).toISOString()},
 f=>{f.record.marketing_consent=1},f=>{f.record.guesty_sync_attempt_count=1},
 f=>{f.record.guesty_reference=id},f=>{f.record.request_status="confirmed"},
 f=>{f.env.BOOKING_REQUESTS_ENABLED="true"},f=>{f.env.GUESTY_TEST_MODE="live"},
 f=>{f.env.GUESTY_EXPECTED_ACCOUNT_ID="wrong"},
 f=>{f.env.GUESTY_CONTROLLED_EXECUTION_DEADLINE="invalid"},
 f=>{f.env.GUESTY_CONTROLLED_EXECUTION_DEADLINE=new Date(now+1000).toISOString()},
 f=>{f.quote.rates.ratePlans[0].ratePlan._id="other"},
 f=>{f.quote.accountId="wrong"},f=>{f.quote.rates.ratePlans[0].ratePlan.money.invoiceItems[0].amount++}
]){
 f=fixture();mutate(f);out=await run(f.input);
 assert.equal(out.state,"blocked");assert.equal(f.counts().claims,0);assert.equal(f.counts().sends,0);
}
for(const mutate of [f=>{f.audit.rate_plan_id="changed"},f=>{f.record.guest_email="other@example.invalid"},
 f=>{f.env.GUESTY_CONTROLLED_EXECUTION_DEADLINE=new Date(now).toISOString()},
 f=>f.advance(now+60000)]){
 f=fixture();const batch=f.db.batch;
 f.db.batch=async()=>{const result=await batch();mutate(f);return result};
 out=await run(f.input);assert.equal(out.retryAutomatically,false);
 assert.equal(f.counts().claims,1);assert.equal(f.counts().sends,0);
 assert.equal((await run(f.input)).state,"blocked");
}
f=fixture();
const simultaneous=await Promise.all([run(f.input),run(f.input)]);
assert.equal(simultaneous.filter(x=>x.reconciled===true).length,1);assert.equal(f.counts().sends,1);
console.log("PASS: exact controlled approval, account, audit, rate plan and booking record enforced");
console.log("PASS: post-claim recheck blocks modified or expired authorization; claim retained");
console.log("PASS: concurrent controlled orchestration permits one simulated inquiry");
