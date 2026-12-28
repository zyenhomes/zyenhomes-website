// Prepared D1 transactional adapter. No live caller. Only exact isolated binding is accepted by future caller.
import {prepareAtomicV2,verifyV2Readback,V2_CONFIG} from "./prepare-v2-inquiry.mjs";
import {COMPARISON_EVIDENCE as e,V2_KEY,V2_REQUEST} from "./prepare-v2-quote-registration.mjs";
import {DB,BASELINE_VERSION,FLAGS,ACCOUNT_ID} from "./nonblocking-upload-preflight.mjs";
import {DISABLED_ACTIVE,GATE_CHANGES} from "./controlled-activation-release-plan.mjs";
// SQLite's abs(min-int) raises an error, forcing D1 batch rollback if either INSERT affects zero rows.
export const ASSERT_ONE="SELECT CASE WHEN changes()=1 THEN 1 ELSE abs(-9223372036854775808) END AS verified";
export async function registerV2({db,verified,tag,guest,metadata,authorization,clock=Date.now}={}){
 if(authorization?.approved!==true||authorization.requestId!==V2_REQUEST||authorization.quoteId!==e.quoteId||authorization.databaseId!==DB||!db||typeof db.prepare!=="function"||typeof db.batch!=="function")throw Error("v2_registration_not_authorized");
 const plan=prepareAtomicV2({verified,tag,guest,metadata,now:clock()});
 const [a,b]=plan.statements;
 // D1 batch is a transaction. An assertion error after either INSERT aborts both.
 let results;
 try{results=await db.batch([db.prepare(a.sql).bind(...a.params),db.prepare(ASSERT_ONE),db.prepare(b.sql).bind(...b.params),db.prepare(ASSERT_ONE)]);}catch{throw Error("v2_registration_failed_do_not_retry");}
 if(!Array.isArray(results)||results.length!==4||results.some(r=>r?.success!==true)||results[0].results?.[0]?.quote_id!==e.quoteId||results[2].results?.[0]?.request_id!==V2_REQUEST||results[1].results?.[0]?.verified!==1||results[3].results?.[0]?.verified!==1)throw Error("v2_registration_uncertain_do_not_retry");
 const audit=await db.prepare("SELECT * FROM controlled_quote_attempts WHERE test_key=?").bind(V2_KEY).first();
 const record=await db.prepare("SELECT * FROM booking_requests WHERE request_id=?").bind(V2_REQUEST).first();
 const attempts=await db.prepare("SELECT attempt_id FROM guesty_inquiry_sync_attempts WHERE request_id=?").bind(V2_REQUEST).all();
 return verifyV2Readback({audit,record,ratePlanId:verified.ratePlanId,guest,attempts:attempts.results,now:clock()});
}
export function planV2Release({verifiedReadback,start,cutoff,sourceCommit,activeVersion,recoveryVersion,now=Date.now()}={}){
 const v=verifiedReadback;
 if(!v||v.readbackVerified!==true||v.inquiryAuthorized!==false||Object.entries(V2_CONFIG).some(([k,x])=>v[k]!==x)||typeof v.ratePlanId!=="string"||!v.ratePlanId.trim()||!Number.isFinite(now)||!Number.isFinite(Date.parse(start))||!Number.isFinite(Date.parse(cutoff))||Date.parse(start)<now||Date.parse(cutoff)-Date.parse(start)<120000||Date.parse(cutoff)-Date.parse(start)>900000||Date.parse(cutoff)>Date.parse(e.expiresAt)||! /^[a-f0-9]{40}$/.test(sourceCommit??"")||activeVersion!==DISABLED_ACTIVE||recoveryVersion!==BASELINE_VERSION)throw Error("v2_release_invalid");
 return Object.freeze({identity:V2_CONFIG,ratePlanId:v.ratePlanId,sourceCommit,start,cutoff,restoreVersion:DISABLED_ACTIVE,historicalRecovery:BASELINE_VERSION,gateChanges:GATE_CHANGES,flags:Object.freeze({...FLAGS,GUESTY_ISOLATED_INQUIRY_TEST_ENABLED:"true",GUESTY_TEST_MODE:"controlled_live",GUESTY_OPEN_API_AUTH_ENABLED:"true",GUESTY_EXPECTED_ACCOUNT_ID:ACCOUNT_ID,GUESTY_CONTROLLED_EXECUTION_START:start,GUESTY_CONTROLLED_EXECUTION_DEADLINE:cutoff}),uploadAuthorized:false,deployAuthorized:false,inquiryAuthorized:false});
}
