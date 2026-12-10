// Worker-safe shared quote identity and audit checks. No Node imports or side effects.
export const APPROVED_QUOTE=Object.freeze({
 quoteId:"6b0cf85660b7ec6d39f5178c",ratePlanId:"default-rateplan-id",currency:"CAD",totalCents:166140,
 expiresAt:"2026-12-01T04:15:18.505Z",sourceCommit:"153bd8abb8546fe34dec65038022d8d0f1a23bbc",sourceRun:"46351428870"
});
export const CONSUMED_FRESH_QUOTE=Object.freeze({
  quoteId:"6b11c1eaaa42b330d5b16985",expiresAt:"2026-12-04T19:24:26.266Z",
  sourceRun:"47183562780",sourceCommit:"cd4635ce24a214ec62a2eadb0082a2b2a806184f",
  ratePlanId:"default-rateplan-id",currency:"CAD",totalCents:166140
});
export const PREVIOUS_CONSUMED_QUOTE=Object.freeze({
  quoteId:"6b11fab37203e3b1d720e302",expiresAt:"2026-12-04T23:26:44.113Z",
  sourceRun:"47226487104",sourceCommit:"4bb0603210adfb39624bd881d7138da8b935037d",
  ratePlanId:"default-rateplan-id",currency:"CAD",totalCents:166140
});
export const RUN_114_CONSUMED_QUOTE=Object.freeze({
  quoteId:"6b1225ea822a1811642448f8",expiresAt:"2026-12-05T02:31:07.140Z",
  sourceRun:"47251423449",sourceCommit:"bb599ecfd3deb3ddd1984d7eed07372edc7a2327",
  ratePlanId:"default-rateplan-id",currency:"CAD",totalCents:166140
});
export const RUN_120_CONSUMED_QUOTE=Object.freeze({
  quoteId:"6b12d85294d9967c1c8394bb",expiresAt:"2026-12-05T15:12:19.789Z",
  sourceRun:"47361088283",sourceCommit:"b97e928fa620325b42b67bed52e830fd44142fdd",
  ratePlanId:"default-rateplan-id",currency:"CAD",totalCents:166140
});
export const RUN_125_CONSUMED_QUOTE=Object.freeze({
  quoteId:"6b1304bb43a3c26e90e15279",expiresAt:"2026-12-05T18:21:48.250Z",
  sourceRun:"47395824026",sourceCommit:"a5b77a11108efdb6b6afd68f881fa138d098c787",
  ratePlanId:"default-rateplan-id",currency:"CAD",totalCents:166140
});
export const RUN_130_CONSUMED_QUOTE=Object.freeze({
  quoteId:"6b133464245eb97a7267299b",expiresAt:"2026-12-05T21:45:09.006Z",
  sourceRun:"47430721668",sourceCommit:"dc41ba0fbf11f795f59517135bb6277415ff9daf",
  ratePlanId:"default-rateplan-id",currency:"CAD",totalCents:166140
});
export const VERIFIED_FRESH_QUOTE=Object.freeze({
  quoteId:"6b135fa5be176811842e4670",expiresAt:"2026-12-06T00:49:42.111Z",
  sourceRun:"47456480067",sourceCommit:"b59f58816dffe77730caefeec0ddb8c2970dcd01",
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

export const APPROVED_PLATER_QUOTE=Object.freeze({
  quoteId:"6b142172a04439a5a93b681b",expiresAt:"2026-12-06T14:36:35.139Z",
  sourceRun:"47530943208",sourceCommit:"4f8a96dab743ecc230d60dee0aab80c2f731907f",
  ratePlanId:"default-rateplan-id",currency:"CAD",totalCents:308880
});

export const APPROVED_FRESH_PLATER_QUOTE=Object.freeze({
  quoteId:"6b158e9264f265543363ccd0",expiresAt:"2026-12-07T16:34:28.731Z",
  sourceRun:"47673261123",sourceCommit:"2ad15826f0ceba198de0efcb5de63591e8c7a5a6",
  ratePlanId:"default-rateplan-id",currency:"CAD",totalCents:255060
});

export const APPROVED_PLATER_JAN10_QUOTE=Object.freeze({
  quoteId:"6b16040379a3f3c72b9e05f2",expiresAt:"2026-12-08T00:55:33.275Z",
  sourceRun:"47724975321",sourceCommit:"82fcd94cfd427c79df9ed9ab82384727dc4ee5d5",
  ratePlanId:"default-rateplan-id",currency:"CAD",totalCents:255060
});

export const APPROVED_PLATER_JAN13_QUOTE=Object.freeze({
  quoteId:"6b175a5daa36d7f37fd17c37",expiresAt:"2026-12-09T01:16:13.731Z",
  sourceRun:"47960265371",sourceCommit:"daa5b6e5d3a1b7b2afacf77acede7e61e989d929",
  ratePlanId:"default-rateplan-id",currency:"CAD",totalCents:255060
});

export const APPROVED_FRESH_PLATER_JAN13_QUOTE=Object.freeze({
  quoteId:"6b180d02af17fd418ff8ca7f",expiresAt:"2026-12-09T13:58:26.439Z",
  sourceRun:"48074936680",sourceCommit:"2164304462829ac0ef0e720ab5c886a9ffe1f0af",
  ratePlanId:"default-rateplan-id",currency:"CAD",totalCents:255060
});
