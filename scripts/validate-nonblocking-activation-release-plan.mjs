import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {APPROVED_QUOTE,VERIFIED_FRESH_QUOTE} from "./controlled-booking-identity.mjs";
import {BASELINE_VERSION,DB,TARGET,FLAGS} from "./nonblocking-upload-preflight.mjs";
import {planFreshRestrictedRelease,planRestrictedRelease,verifyDisabledSources,GATE_CHANGES,DISABLED_ACTIVE} from "./controlled-activation-release-plan.mjs";
const now=Date.parse(APPROVED_QUOTE.expiresAt)-3600000;
const iso=t=>new Date(t).toISOString();
const input={now,start:iso(now+60000),cutoff:iso(now+960000),quoteId:APPROVED_QUOTE.quoteId,ratePlanId:APPROVED_QUOTE.ratePlanId,totalCents:166140,sourceCommit:"a".repeat(40),activeVersion:DISABLED_ACTIVE,recoveryVersion:BASELINE_VERSION,attemptCount:0};
const plan=planRestrictedRelease(input);
assert.equal(plan.worker,TARGET);assert.equal(plan.databaseId,DB);
assert.equal(plan.restoreVersion,DISABLED_ACTIVE);assert.equal(plan.gateChanges.length,4);
assert.equal(plan.uploadAuthorized,false);assert.equal(plan.deployAuthorized,false);assert.equal(plan.inquiryAuthorized,false);
for(const [k,v] of Object.entries(FLAGS))if(!["GUESTY_ISOLATED_INQUIRY_TEST_ENABLED","GUESTY_TEST_MODE"].includes(k))assert.equal(plan.flags[k],v);
for(const patch of [{start:iso(now-1)},{cutoff:iso(now+960001)},{cutoff:iso(now+61000)},{quoteId:"a".repeat(24)},{totalCents:1},{ratePlanId:"wrong"},{attemptCount:1},{activeVersion:BASELINE_VERSION},{recoveryVersion:"wrong"},{sourceCommit:"main"},{start:APPROVED_QUOTE.expiresAt,cutoff:iso(Date.parse(APPROVED_QUOTE.expiresAt)+900000)}])assert.throws(()=>planRestrictedRelease({...input,...patch}),/activation_release_plan_invalid/);
const sources=Object.fromEntries(GATE_CHANGES.map(g=>[g.path,readFileSync(new URL("../"+g.path,import.meta.url),"utf8")]));
assert.equal(verifyDisabledSources(sources),true);
for(const g of GATE_CHANGES)assert.throws(()=>verifyDisabledSources({...sources,[g.path]:sources[g.path].replace(g.from,g.to)}));
const template=readFileSync(new URL("../cloudflare/wrangler.nonblocking-activation-plan.toml.template",import.meta.url),"utf8");
assert.ok(template.includes("__APPROVED_UTC_START__"));assert.ok(template.includes("__APPROVED_UTC_CUTOFF__"));
assert.ok(template.includes('database_id = "'+DB+'"'));
assert.ok(!template.includes("GUESTY_CONTROLLED_INQUIRY_ACCESS_TOKEN ="));
const workflow=readFileSync(new URL("../.github/workflows/create-isolated-flag-version.yml",import.meta.url),"utf8");
assert.match(workflow,/execute_controlled_inquiry:\s*#[^\n]*\n\s*if: \$\{\{ false \}\}/);
assert.ok(!workflow.includes("cloudflare/wrangler.nonblocking-activation-plan.toml.template"));
console.log("PASS: restricted release plan, exact quote, immutable window bounds, four default gates disabled; no execution authorized");

{
 const quote=VERIFIED_FRESH_QUOTE;
 const expiry=Date.parse(quote.expiresAt);
 const fresh={...input,now:expiry-1000000,start:iso(expiry-900000),cutoff:quote.expiresAt,
  quoteId:quote.quoteId,ratePlanId:quote.ratePlanId,totalCents:quote.totalCents};
 const planned=planFreshRestrictedRelease(fresh);
 assert.equal(planned.quoteId,quote.quoteId);
 assert.equal(planned.restoreVersion,DISABLED_ACTIVE);
 assert.equal(planned.historicalRecovery,BASELINE_VERSION);
 assert.equal(planned.uploadAuthorized,false);
 assert.equal(planned.deployAuthorized,false);
 assert.equal(planned.inquiryAuthorized,false);
 for(const patch of [
  {start:iso(expiry-479999)},{cutoff:iso(expiry+1)},{quoteId:APPROVED_QUOTE.quoteId},
  {ratePlanId:"other"},{totalCents:quote.totalCents+1},{attemptCount:1}
 ])assert.throws(()=>planFreshRestrictedRelease({...fresh,...patch}),/activation_release_plan_invalid/);
}
console.log("PASS: fresh quote and expiry bound to a restricted inquiry plan with the disabled recovery version");
