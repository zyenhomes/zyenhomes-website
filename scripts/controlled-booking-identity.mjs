// Worker-safe shared quote identity and audit checks. No Node imports or side effects.
export const APPROVED_QUOTE=Object.freeze({
 quoteId:"6b0cf85660b7ec6d39f5178c",ratePlanId:"default-rateplan-id",currency:"CAD",totalCents:166140,
 expiresAt:"2026-12-01T04:15:18.505Z",sourceCommit:"153bd8abb8546fe34dec65038022d8d0f1a23bbc",sourceRun:"46351428870"
});
export const VERIFIED_FRESH_QUOTE=Object.freeze({
  quoteId:"6b11c1eaaa42b330d5b16985",expiresAt:"2026-12-04T19:24:26.266Z",
  sourceRun:"47183562780",sourceCommit:"cd4635ce24a214ec62a2eadb0082a2b2a806184f",
  ratePlanId:"default-rateplan-id",currency:"CAD",totalCents:166140
});
export function assertApprovedAudit(a,expected,now=Date.now()){
 if(!Number.isFinite(now)||!expected||a?.quote_id!==expected.quoteId||
    a.rate_plan_id!==expected.ratePlanId||a.currency!==expected.currency||
    a.total_cents!==expected.totalCents||a.quote_expires_at!==expected.expiresAt||
    a.commit_sha!==expected.sourceCommit||a.run_id!==expected.sourceRun||
    a.state!=="verified"||!(Date.parse(a.quote_expires_at)>now))
  throw Error("approved_quote_audit_mismatch");
 return true;
}
