import assert from "node:assert/strict";
import {makeComparisonSession} from "./compare-new-guesty-quote.mjs";
import {TEST_BOOKING as b} from "./controlled-guesty-quote.mjs";
import {CLAIM_REF,claimComparison} from "./claim-guesty-comparison.mjs";
import {readFileSync} from "node:fs";
const head="a".repeat(40),now=Date.parse("2026-12-01T15:00:00Z");
const env={GITHUB_REPOSITORY:"zyenhomes/zyenhomes-website",COMPARISON_GITHUB_TOKEN:"mock-github",GITHUB_SHA:head,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/fast-track/nonblocking-inquiry",GITHUB_RUN_ATTEMPT:"1",APPROVAL:"COMPARE_ONE_NEW_GUESTY_QUOTE "+head,GUESTY_OPEN_API_CLIENT_ID:"mock-id",GUESTY_OPEN_API_CLIENT_SECRET:"mock-secret"};
const q={_id:"b".repeat(24),accountId:b.accountId,unitTypeId:b.listingId,checkInDateLocalized:b.checkIn,checkOutDateLocalized:b.checkOut,guestsCount:b.guests,status:"valid",createdAt:new Date(now-1000).toISOString(),expiresAt:new Date(now+3600000).toISOString(),rates:{ratePlans:[{ratePlan:{_id:"default-rateplan-id",money:{currency:"CAD",invoiceItems:[{amount:1661.4}]}}}]}};
function setup({authStatus=200,createStatus=200,readStatus=200,creation=q,retrieval=q,patch={},failAt=0,claimTransport=async()=>({status:201,json:async()=>({ref:CLAIM_REF,object:{sha:head,type:"commit"}})})}={}){
 const calls=[],reports=[];
 const run=makeComparisonSession({env:{...env,...patch},head,claimTransport,clock:()=>now,report:x=>reports.push(x),transport:async(url,o)=>{
 calls.push({url,method:o.method});assert.equal(o.redirect,"error");
 if(calls.length===failAt)throw Error("transport");
 if(calls.length===1)return {ok:authStatus===200,status:authStatus,json:async()=>({access_token:"mock-token",expires_in:7200})};
 assert.equal(o.headers.Authorization,"Bearer mock-token");
 if(calls.length===2){assert.equal(o.method,"POST");const body=JSON.parse(o.body);assert.equal(body.listingId,b.listingId);assert.equal(body.ignoreCalendar,false);assert.equal(body.ignoreTerms,false);assert.equal(body.ignoreBlocks,false);return {ok:createStatus===200,status:createStatus,json:async()=>creation};}
 assert.equal(o.method,"GET");assert.ok(url.includes(q._id));return {ok:readStatus===200,status:readStatus,json:async()=>retrieval};
 }});
 return {run,calls,reports};
}
let x=setup();const result=await x.run();assert.equal(result.requests,3);assert.equal(result.totalCents,166140);assert.equal(result.writeAuthorized,false);await assert.rejects(x.run,{message:"comparison_already_consumed"});assert.equal(x.calls.length,3);
for(const [opts,n] of [[{authStatus:429},1],[{createStatus:503},2],[{failAt:2},2],[{creation:{...q,accountId:"wrong"}},2],[{retrieval:{...q,status:undefined}},3],[{retrieval:{...q,status:"expired"}},3],[{retrieval:{...q,guestsCount:7}},3],[{readStatus:410},3],[{failAt:3},3],[{patch:{GITHUB_RUN_ATTEMPT:"2"}},0]]){
 x=setup(opts);await assert.rejects(x.run);assert.equal(x.calls.length,n);assert.ok(!JSON.stringify(x.reports).includes("mock-token"));
}
const changed={...q,rates:{ratePlans:[{ratePlan:{_id:"default-rateplan-id",money:{currency:"CAD",invoiceItems:[{amount:1661.41}]}}}]}};
x=setup({retrieval:changed});await assert.rejects(x.run,{message:"comparison_mismatch_totalCents"});assert.equal(x.calls.length,3);
x=setup({creation:changed,retrieval:changed});assert.equal((await x.run()).previousPriceMatches,false);
const {status:discard,...omitted}=q;x=setup({retrieval:omitted});assert.equal((await x.run()).totalCents,166140);
x=setup({creation:omitted});await assert.rejects(x.run);assert.equal(x.calls.length,2);
x=setup({retrieval:{...omitted,guestsCount:7}});await assert.rejects(x.run);assert.equal(x.calls.length,3);
const workflow=readFileSync(new URL("../.github/workflows/create-isolated-flag-version.yml",import.meta.url),"utf8");
const job=workflow.slice(workflow.indexOf("  compare_new_guesty_quote_once:"));
assert.match(job,/compare_new_guesty_quote_once:\s*#[^\n]*\n\s*if: \$\{\{ false \}\}/);
assert.ok(job.includes("contents: write"));
assert.ok(job.includes("claimTransport:fetch"));
assert.match(workflow,/authenticate_read_existing_quote_once:\s*#[^\n]*\n\s*if: \$\{\{ false \}\}/);
console.log("PASS: protected authorized comparison, exact three requests, same token, no retry, strict identity and price checks");

// Simulate GitHub atomic create-if-absent across distinct workflow sessions and commits.
let consumed=false,attempts=0;
const shared=async(url,o)=>{attempts++;assert.equal(url,"https://api.github.com/repos/zyenhomes/zyenhomes-website/git/refs");assert.equal(o.method,"POST");assert.equal(o.redirect,"error");const body=JSON.parse(o.body);assert.equal(body.ref,CLAIM_REF);if(consumed)return {status:422};consumed=true;return {status:201,json:async()=>({ref:CLAIM_REF,object:{sha:body.sha,type:"commit"}})};};
const first=setup({claimTransport:shared}),second=setup({claimTransport:shared});
const race=await Promise.allSettled([first.run(),second.run()]);
assert.equal(race.filter(r=>r.status==="fulfilled").length,1);assert.equal(first.calls.length+second.calls.length,3);
const later=setup({claimTransport:shared});await assert.rejects(later.run,{message:"comparison_claim_denied_do_not_retry"});assert.equal(later.calls.length,0);
const otherHead="c".repeat(40);await assert.rejects(()=>claimComparison({env:{...env,GITHUB_SHA:otherHead},head:otherHead,transport:shared}),{message:"comparison_claim_denied_do_not_retry"});
for(const claimTransport of [async()=>({status:409}),async()=>({status:403}),async()=>({status:503}),async()=>({status:200}),async()=>({status:201,json:async()=>({ref:"wrong"})}),async()=>{throw Error("lost response")}]){const y=setup({claimTransport});await assert.rejects(y.run);assert.equal(y.calls.length,0);}
consumed=false;const lost=setup({claimTransport:async(url,o)=>{await shared(url,o);throw Error("lost response");}});await assert.rejects(lost.run);assert.equal(lost.calls.length,0);const afterLost=setup({claimTransport:shared});await assert.rejects(afterLost.run);assert.equal(afterLost.calls.length,0);
console.log("PASS: atomic reference simulation, concurrent and cross-commit duplicates denied, uncertain claims never retry");
