// Registration from reviewed successful run evidence, not a fabricated Guesty response.
// This is a native D1-only adapter; no network, CLI, or implicit database connection.
import {RATE_PLAN_EVIDENCE as e,assertRatePlanEvidence} from "./v2-rate-plan-evidence.mjs";
import {COMPARISON_EVIDENCE as c,V2_KEY,V2_REQUEST,INSERT_V2_AUDIT,INSERT_V2_RECORD} from "./prepare-v2-quote-registration.mjs";
import {TEST_BOOKING as b} from "./controlled-guesty-quote.mjs";
import {DB} from "./nonblocking-upload-preflight.mjs";
import {ASSERT_ONE} from "./v2-registration-adapter.mjs";
import {verifyV2Readback} from "./prepare-v2-inquiry.mjs";
export function planPinnedRegistration({evidence,guest,now=Date.now()}){
 assertRatePlanEvidence(evidence,now);
 if(typeof guest?.email!=="string"||guest.email.length>254||! /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(guest.email)||typeof guest.phone!=="string"||!/^\+[1-9]\d{7,14}$/.test(guest.phone))throw Error("v2_test_contact_required");
 return [{sql:INSERT_V2_AUDIT,params:[V2_KEY,c.sourceRun,c.sourceCommit,e.quoteId,e.expiresAt,e.ratePlanId,e.currency,e.totalCents,e.expiresAt,V2_KEY,e.quoteId,V2_REQUEST,e.quoteId]},{sql:INSERT_V2_RECORD,params:[V2_REQUEST,"149-tyrolean","Zyen Test",guest.email,guest.phone,b.checkIn,b.checkOut,String(b.guests),"Controlled integration test - do not confirm or collect payment.",V2_KEY,e.quoteId,e.expiresAt,e.ratePlanId,String(e.totalCents),e.quoteId,V2_REQUEST]}];
}
export async function registerPinnedV2({db,evidence,guest,authorization,clock=Date.now}){
 if(authorization?.approved!==true||authorization.databaseId!==DB||authorization.quoteId!==e.quoteId||authorization.requestId!==V2_REQUEST||typeof db?.batch!=="function"||typeof db.prepare!=="function")throw Error("v2_registration_not_authorized");
 const [a,b]=planPinnedRegistration({evidence,guest,now:clock()});
 let rows;
 try{rows=await db.batch([db.prepare(a.sql).bind(...a.params),db.prepare(ASSERT_ONE),db.prepare(b.sql).bind(...b.params),db.prepare(ASSERT_ONE)]);}catch{throw Error("v2_registration_uncertain_do_not_retry")}
 if(rows?.length!==4||rows.some(x=>x?.success!==true)||rows[0].results?.[0]?.quote_id!==e.quoteId||rows[2].results?.[0]?.request_id!==V2_REQUEST||rows[1].results?.[0]?.verified!==1||rows[3].results?.[0]?.verified!==1)throw Error("v2_registration_uncertain_do_not_retry");
 return verifyV2Readback({audit:await db.prepare("SELECT * FROM controlled_quote_attempts WHERE test_key=?").bind(V2_KEY).first(),record:await db.prepare("SELECT * FROM booking_requests WHERE request_id=?").bind(V2_REQUEST).first(),attempts:(await db.prepare("SELECT attempt_id FROM guesty_inquiry_sync_attempts WHERE request_id=?").bind(V2_REQUEST).all()).results,ratePlanId:e.ratePlanId,guest,now:clock()});
}
