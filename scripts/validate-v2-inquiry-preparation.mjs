import assert from "node:assert/strict";
import {verifyV2RatePlan,prepareAtomicV2,verifyV2Readback,V2_CONFIG} from "./prepare-v2-inquiry.mjs";
import {COMPARISON_EVIDENCE as e,V2_KEY,V2_REQUEST} from "./prepare-v2-quote-registration.mjs";
import {TEST_BOOKING as b} from "./controlled-guesty-quote.mjs";
import {DB} from "./nonblocking-upload-preflight.mjs";
const now=Date.parse(e.expiresAt)-600000,tag={ref:e.tag,object:{sha:e.sourceCommit,type:"commit"}},guest={email:"test@example.com",phone:"+14165550123"};
const q={_id:e.quoteId,accountId:b.accountId,unitTypeId:b.listingId,checkInDateLocalized:b.checkIn,checkOutDateLocalized:b.checkOut,guestsCount:b.guests,createdAt:new Date(now-1000).toISOString(),expiresAt:e.expiresAt,rates:{ratePlans:[{ratePlan:{_id:"mock-plan",money:{currency:"CAD",invoiceItems:[{amount:1661.4}]}}}]}};
let calls=0;
const input={token:"mock-token",tag,now,transport:async(url,o)=>{calls++;assert.equal(o.method,"GET");assert.ok(url.includes(e.quoteId));return {ok:true,status:200,json:async()=>q}}};
const verified=await verifyV2RatePlan(input);assert.equal(verified.ratePlanId,"mock-plan");assert.equal(calls,1);
for(const patch of [{tag:null},{now:Date.parse(e.expiresAt)},{token:""}]){calls=0;await assert.rejects(()=>verifyV2RatePlan({...input,...patch}));assert.equal(calls,0);}
for(const raw of [{...q,status:"expired"},{...q,guestsCount:7},{...q,_id:"wrong"}])await assert.rejects(()=>verifyV2RatePlan({...input,transport:async()=>({ok:true,status:200,json:async()=>raw})}));
const plan=prepareAtomicV2({verified,tag,guest,metadata:{uuid:DB,name:"zyenhomes-booking-test"},now});assert.equal(plan.statements.length,2);assert.equal(plan.writeAuthorized,false);assert.equal(plan.requiresAtomicExecutor,true);assert.throws(()=>prepareAtomicV2({verified,tag,guest,metadata:{uuid:DB,name:"production"},now}));
const audit={test_key:V2_KEY,run_id:e.sourceRun,commit_sha:e.sourceCommit,state:"verified",quote_id:e.quoteId,quote_expires_at:e.expiresAt,rate_plan_id:"mock-plan",currency:"CAD",total_cents:166140};
const record={request_id:V2_REQUEST,property_id:"149-tyrolean",guest_name:"Zyen Test",guest_email:guest.email,guest_phone:guest.phone,check_in:b.checkIn,check_out:b.checkOut,guests:b.guests,quote_total_cents:166140,quote_currency:"CAD",guesty_quote_id:e.quoteId,request_status:"received",guesty_sync_status:"pending",guesty_sync_attempt_count:0,guesty_sync_claim_token:null,guesty_reference:null,marketing_consent:0};
const args={audit,record,ratePlanId:"mock-plan",guest,attempts:[],now};assert.equal(verifyV2Readback(args).inquiryAuthorized,false);assert.throws(()=>verifyV2Readback({...args,attempts:[{}]}));assert.throws(()=>verifyV2Readback({...args,record:{...record,guesty_sync_attempt_count:1}}));assert.throws(()=>verifyV2Readback({...args,audit:{...audit,test_key:"v1"}}));assert.equal(V2_CONFIG.executionEnabled,false);
console.log("PASS: V2 read-only rate plan verification, isolated registration plan and exact readback; all live operations disabled");
