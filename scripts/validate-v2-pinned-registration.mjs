import assert from "node:assert/strict";
import {RATE_PLAN_EVIDENCE as e,assertRatePlanEvidence} from "./v2-rate-plan-evidence.mjs";
import {planPinnedRegistration} from "./v2-pinned-registration.mjs";
const now=Date.parse(e.verifiedAt)+1000,guest={email:"test@example.com",phone:"+14165550123"};
assert.equal(assertRatePlanEvidence(e,now),true);
const plan=planPinnedRegistration({evidence:e,guest,now});assert.equal(plan.length,2);assert.ok(plan[0].params.includes(e.ratePlanId));assert.ok(plan[1].params.includes(e.quoteId));
for(const patch of [{ratePlanId:"wrong"},{totalCents:1},{commit:"wrong"},{runId:"wrong"}])assert.throws(()=>planPinnedRegistration({evidence:{...e,...patch},guest,now}));
assert.throws(()=>planPinnedRegistration({evidence:e,guest,now:Date.parse(e.expiresAt)}));
console.log("PASS: exact protected run 56 evidence, insert-only V2 registration, mismatches and expiration rejected");
