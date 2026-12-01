import assert from "node:assert/strict";
import {makeComparisonSession} from "./compare-new-guesty-quote.mjs";
import {TEST_BOOKING as b} from "./controlled-guesty-quote.mjs";
import {readFileSync} from "node:fs";
const head="a".repeat(40),now=Date.parse("2026-12-01T15:00:00Z");
const env={GITHUB_SHA:head,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/fast-track/nonblocking-inquiry",GITHUB_RUN_ATTEMPT:"1",APPROVAL:"COMPARE_ONE_NEW_GUESTY_QUOTE "+head,GUESTY_OPEN_API_CLIENT_ID:"mock-id",GUESTY_OPEN_API_CLIENT_SECRET:"mock-secret"};
const q={_id:"b".repeat(24),accountId:b.accountId,unitTypeId:b.listingId,checkInDateLocalized:b.checkIn,checkOutDateLocalized:b.checkOut,guestsCount:b.guests,status:"valid",createdAt:new Date(now-1000).toISOString(),expiresAt:new Date(now+3600000).toISOString(),rates:{ratePlans:[{ratePlan:{_id:"default-rateplan-id",money:{currency:"CAD",invoiceItems:[{amount:1661.4}]}}}]}};
function setup({authStatus=200,createStatus=200,readStatus=200,creation=q,retrieval=q,patch={},failAt=0}={}){
 const calls=[],reports=[];
 const run=makeComparisonSession({env:{...env,...patch},head,clock:()=>now,report:x=>reports.push(x),transport:async(url,o)=>{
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
assert.match(readFileSync(new URL("../.github/workflows/create-isolated-flag-version.yml",import.meta.url),"utf8"),/compare_new_guesty_quote_once:\s*#[^\n]*\n\s*if: \$\{\{ false \}\}/);
console.log("PASS: prepared disabled comparison, exact three requests, same token, no retry, strict identity and price checks");
