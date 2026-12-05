import assert from "node:assert/strict";
import {runV2Sequence,runV2Registration,runV2Inquiry,V2_LIVE_ENABLED} from "./wire-v2-inquiry.mjs";
import {V2_ID} from "./v2-inquiry-identity.mjs";
import {buildControlledApproval} from "./controlled-inquiry-invocation.mjs";
import {assertControlledCutoff} from "../cloudflare/guesty-nonblocking-controlled-guard.js";
const now=Date.parse(V2_ID.expiresAt)-600000,deadline=new Date(now+300000).toISOString();
const approval=buildControlledApproval({record:{quoteId:V2_ID.quoteId,ratePlanId:V2_ID.ratePlanId,totalCents:166140,currency:"CAD",expiresAt:V2_ID.expiresAt},expectedQuoteId:V2_ID.quoteId,expectedRatePlanId:V2_ID.ratePlanId,expectedTotalCents:166140,requestId:V2_ID.requestId,guest:{email:"test@example.com",phone:"+14165550123"},runId:"123",deadline,now});
assert.equal(approval.requestId,V2_ID.requestId);assert.throws(()=>assertControlledCutoff({GUESTY_CONTROLLED_EXECUTION_DEADLINE:deadline},approval,now));
assert.equal(V2_LIVE_ENABLED,false);await assert.rejects(()=>runV2Registration({}),{message:"v2_live_disabled"});await assert.rejects(()=>runV2Inquiry({}),{message:"v2_live_disabled"});
for(const fail of ["none","deploy","invoke","restore","verify"]){let calls=[];const op=name=>async()=>{calls.push(name);if(name===fail)throw Error("mock");return name==="verify"?true:"ok"};
 const work=()=>runV2Sequence({deploy:op("deploy"),invoke:op("invoke"),restore:op("restore"),verifyDisabled:op("verify")});
 if(fail==="none")assert.equal(await work(),"ok");else await assert.rejects(work);
 assert.equal(calls.filter(x=>x==="restore").length,1);assert.ok(calls.filter(x=>x==="invoke").length<=1);if(fail==="deploy")assert.ok(!calls.includes("invoke"));
}
console.log("PASS: V2 approval pin, disabled execution, single invocation and recovery sequence");
