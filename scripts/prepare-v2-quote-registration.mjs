// Prepared isolated v2 registration plan. No network, credentials, or implicit writes.
import {TEST_BOOKING} from "./controlled-guesty-quote.mjs";
import {parseRetrievedQuote} from "../cloudflare/guesty-controlled-quote-read.js";
import {validateControlledQuote} from "./controlled-guesty-quote.mjs";
import {INSERT_RECORD_SQL} from "./controlled-booking-record.mjs";
export const COMPARISON_EVIDENCE=Object.freeze({quoteId:"6b0ecf1f2d8983b0d82521ed",sourceRun:"46658393933",sourceCommit:"3b7a31f8cb18656d91b03432128d9368c2e5c9e6",expiresAt:"2026-12-02T13:43:59.620Z",currency:"CAD",totalCents:166140,tag:"refs/tags/guesty-quote-comparison-149-20270118-20270120-6-v2-consumed"});
export const V2_KEY="quote-149-tyrolean-20270118-20270120-6-v2";
export const V2_REQUEST="controlled-149-20270118-20270120-v2";
export const INSERT_V2_AUDIT=`INSERT INTO controlled_quote_attempts
(test_key,run_id,commit_sha,state,completed_at,quote_id,quote_expires_at,rate_plan_id,currency,total_cents)
SELECT ?,?,?,'verified',CURRENT_TIMESTAMP,?,?,?,?,?
WHERE julianday(?)>julianday('now')
AND NOT EXISTS (SELECT 1 FROM controlled_quote_attempts WHERE test_key=? OR quote_id=?)
AND NOT EXISTS (SELECT 1 FROM booking_requests WHERE request_id=? OR guesty_quote_id=?)
RETURNING test_key,quote_id`;
export const INSERT_V2_RECORD=INSERT_RECORD_SQL;
// A later approved read must supply the actual rate plan. Equality flags alone do not establish it.
export function prepareV2Registration({raw,httpStatus,verifiedRatePlanId,sourceRun,sourceCommit,tagRef,tagSha,guest,now=Date.now()}={}){
 const e=COMPARISON_EVIDENCE;
 if(sourceRun!==e.sourceRun||sourceCommit!==e.sourceCommit||tagRef!==e.tag||tagSha!==e.sourceCommit||httpStatus!==200||!Number.isFinite(now)||now>=Date.parse(e.expiresAt)||typeof verifiedRatePlanId!=="string"||!verifiedRatePlanId.trim())throw Error("v2_provenance_unverified");
 const expected={...e,ratePlanId:verifiedRatePlanId};
 const q=validateControlledQuote(parseRetrievedQuote(raw,{id:e.quoteId,account:TEST_BOOKING.accountId,now,expected,httpStatus}),now);
 if(["quoteId","expiresAt","ratePlanId","currency","totalCents"].some(k=>q[k]!==expected[k]))throw Error("v2_quote_mismatch");
 if(typeof guest?.email!=="string"||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guest.email)||typeof guest.phone!=="string"||!/^\+[1-9]\d{7,14}$/.test(guest.phone))throw Error("v2_test_contact_required");
 const auditParams=[V2_KEY,e.sourceRun,e.sourceCommit,e.quoteId,e.expiresAt,q.ratePlanId,e.currency,e.totalCents,e.expiresAt,V2_KEY,e.quoteId,V2_REQUEST,e.quoteId];
 const recordParams=[V2_REQUEST,"149-tyrolean","Zyen Test",guest.email,guest.phone,TEST_BOOKING.checkIn,TEST_BOOKING.checkOut,String(TEST_BOOKING.guests),"Controlled integration test - do not confirm or collect payment.",V2_KEY,e.quoteId,e.expiresAt,q.ratePlanId,String(e.totalCents),e.quoteId,V2_REQUEST];
 return Object.freeze({audit:Object.freeze({sql:INSERT_V2_AUDIT,params:Object.freeze(auditParams)}),record:Object.freeze({sql:INSERT_V2_RECORD,params:Object.freeze(recordParams)}),requestId:V2_REQUEST,quoteId:e.quoteId,writeAuthorized:false});
}
