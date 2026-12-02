import assert from "node:assert/strict";
import {authorizeInquiry,claimInquiryRelease,INQUIRY_CLAIM,PREVIOUS_INQUIRY_CLAIM,CORRECTED_INQUIRY_CLAIM,STABLE_INQUIRY_CLAIM,verifyInquiryAudit,executeInquiryNow} from "./execute-v2-inquiry-now.mjs";
import {HANDOFF_BUILD} from "./v2-pinned-builds.mjs";
import {V2_ID} from "./v2-inquiry-identity.mjs";
const head="a".repeat(40),now=Date.parse(V2_ID.expiresAt)-3600000,env={GITHUB_SHA:head,GITHUB_REPOSITORY:"zyenhomes/zyenhomes-website",GITHUB_REF:"refs/heads/fast-track/nonblocking-inquiry",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_RUN_ATTEMPT:"1",GITHUB_RUN_ID:"123",APPROVAL:"INQUIRE_V2_HANDOFF "+head+" "+HANDOFF_BUILD.checksum};
assert.throws(()=>authorizeInquiry({env,head,now}),{message:"v2_inquiry_approval_invalid"});for(const patch of [{GITHUB_RUN_ATTEMPT:"2"},{APPROVAL:"wrong"},{GITHUB_REF:"refs/heads/main"}])assert.throws(()=>authorizeInquiry({env:{...env,...patch},head,now}));assert.throws(()=>authorizeInquiry({env,head,now:Date.parse(V2_ID.expiresAt)-1000}));
let consumed=false;const transport=async(url,o)=>{assert.equal(JSON.parse(o.body).ref,INQUIRY_CLAIM);if(consumed)return {status:422};consumed=true;return {status:201,json:async()=>({ref:INQUIRY_CLAIM,object:{sha:head,type:"commit"}})}};const race=await Promise.allSettled([1,2].map(()=>claimInquiryRelease({head,token:"mock",transport})));assert.equal(race.filter(x=>x.status==="fulfilled").length,1);
const approval={attemptId:"attempt-123",claimToken:"claim-123"},record={request_id:V2_ID.requestId,guesty_quote_id:V2_ID.quoteId,quote_total_cents:V2_ID.totalCents,quote_currency:"CAD",request_status:"received",guesty_sync_status:"processing",guesty_sync_attempt_count:1,guesty_sync_claim_token:approval.claimToken,guesty_reference:null},a={request_id:V2_ID.requestId,attempt_id:approval.attemptId,claim_token:approval.claimToken,outcome:"manual_review",guesty_reference:"b".repeat(24),completed_at:new Date(now).toISOString()};
assert.equal(verifyInquiryAudit({record,attempts:[a],approval}).auditVerified,true);for(const attempts of [[],[a,a],[{...a,outcome:"uncertain"}],[{...a,guesty_reference:null}]])assert.throws(()=>verifyInquiryAudit({record,attempts,approval}));assert.throws(()=>verifyInquiryAudit({record:{...record,guesty_sync_attempt_count:2},attempts:[a],approval}));
let calls=0;await assert.rejects(()=>executeInquiryNow({env,head,clock:()=>now,transport:async()=>{calls++}}),{message:"v2_inquiry_approval_invalid"});assert.equal(calls,0);
console.log("PASS: one inquiry release claim, exact authorization, audit reference and no retries");

assert.notEqual(INQUIRY_CLAIM,PREVIOUS_INQUIRY_CLAIM);

assert.equal(new Set([INQUIRY_CLAIM,PREVIOUS_INQUIRY_CLAIM,CORRECTED_INQUIRY_CLAIM,STABLE_INQUIRY_CLAIM]).size,4);
