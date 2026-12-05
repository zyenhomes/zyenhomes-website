// Exact reviewed workflow #56 output and consumed authorization ref, no raw provider data.
export const RATE_PLAN_EVIDENCE=Object.freeze({quoteId:"6b0ecf1f2d8983b0d82521ed",ratePlanId:"default-rateplan-id",expiresAt:"2026-12-02T13:43:59.620Z",totalCents:166140,currency:"CAD",runId:"46717321100",commit:"6f5cde8bc4f1595e1215e1ac3005725bd7fdbd9f",ref:"refs/tags/guesty-v2-rate-plan-6b0ecf1f2d8983b0d82521ed-consumed",verifiedAt:"2026-12-01T18:45:29.161Z"});
export function assertRatePlanEvidence(p,now=Date.now()){
 const e=RATE_PLAN_EVIDENCE;
 if(!Number.isFinite(now)||now<Date.parse(e.verifiedAt)||now>=Date.parse(e.expiresAt)||!p||Object.entries(e).some(([k,v])=>p[k]!==v))throw Error("v2_rate_plan_evidence_invalid");
 return true;
}
