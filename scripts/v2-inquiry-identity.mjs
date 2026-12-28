// Worker-safe immutable V2 evidence; no imports with Node dependencies.
import {RATE_PLAN_EVIDENCE} from "./v2-rate-plan-evidence.mjs";
export const V2_ID=Object.freeze({ratePlanId:RATE_PLAN_EVIDENCE.ratePlanId,requestId:"controlled-149-20270118-20270120-v2",testKey:"quote-149-tyrolean-20270118-20270120-6-v2",quoteId:"6b0ecf1f2d8983b0d82521ed",expiresAt:"2026-12-02T13:43:59.620Z",currency:"CAD",totalCents:166140,sourceRun:"46658393933",sourceCommit:"3b7a31f8cb18656d91b03432128d9368c2e5c9e6"});
export function isV2Approval(a){return a?.requestId===V2_ID.requestId;}
export function assertV2Identity(a){if(!isV2Approval(a)||a.quoteId!==V2_ID.quoteId||a.quoteExpiresAt!==V2_ID.expiresAt||a.currency!==V2_ID.currency||a.totalCents!==V2_ID.totalCents||a.ratePlanId!==V2_ID.ratePlanId)throw Error("v2_approval_identity_invalid");}
