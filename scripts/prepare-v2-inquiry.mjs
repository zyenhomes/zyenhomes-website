// V2 preparation only. Explicit injected transports; no default network or database writes.
import {COMPARISON_EVIDENCE as e,V2_KEY,V2_REQUEST,prepareV2Registration} from "./prepare-v2-quote-registration.mjs";
import {TEST_BOOKING,validateControlledQuote} from "./controlled-guesty-quote.mjs";
import {quoteReadUrl,parseRetrievedQuote} from "../cloudflare/guesty-controlled-quote-read.js";
import {DB,TARGET} from "./nonblocking-upload-preflight.mjs";
export const V2_CONFIG=Object.freeze({worker:TARGET,database:DB,requestId:V2_REQUEST,testKey:V2_KEY,quoteId:e.quoteId,expiry:e.expiresAt,totalCents:e.totalCents,currency:e.currency,sourceRun:e.sourceRun,sourceCommit:e.sourceCommit,executionEnabled:false});
export async function verifyV2RatePlan({token,transport,tag,now=Date.now()}={}){
 if(!Number.isFinite(now)||now>=Date.parse(e.expiresAt)||tag?.ref!==e.tag||tag.object?.sha!==e.sourceCommit||tag.object?.type!=="commit"||typeof token!=="string"||!token.trim()||/\s/.test(token)||typeof transport!=="function")throw Error("v2_read_preflight_invalid");
 const response=await transport(quoteReadUrl(e.quoteId),{method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),headers:{Authorization:"Bearer "+token,Accept:"application/json"}});
 if(response?.status!==200||!response.ok)throw Error("v2_read_failed_do_not_retry");
 const raw=await response.json();
 const q=raw?.results??raw;
 // The original creation and retrieval rate plans matched, but the ID was not recorded.
 // Derive it from this exact protected quote, then validate all other pinned fields.
 if(!q||typeof q!=="object"||Array.isArray(q)||Object.hasOwn(q,"status")&&q.status!=="valid")throw Error("v2_status_invalid");
 const candidate=validateControlledQuote({...q,status:"valid"},now);
 const verified=validateControlledQuote(parseRetrievedQuote(raw,{id:e.quoteId,account:TEST_BOOKING.accountId,now,httpStatus:200,expected:{...e,ratePlanId:candidate.ratePlanId}}),now);
 if(verified.quoteId!==e.quoteId||verified.expiresAt!==e.expiresAt||verified.totalCents!==e.totalCents||verified.currency!==e.currency)throw Error("v2_quote_mismatch");
 return Object.freeze({raw,ratePlanId:verified.ratePlanId,quoteId:e.quoteId,expiresAt:e.expiresAt,totalCents:e.totalCents,currency:e.currency,writeAuthorized:false});
}
export function prepareAtomicV2({verified,tag,guest,metadata,now=Date.now()}={}){
 if(metadata?.uuid!==DB||metadata.name!=="zyenhomes-booking-test"||verified?.writeAuthorized!==false)throw Error("v2_isolated_target_invalid");
 const plan=prepareV2Registration({raw:verified.raw,httpStatus:200,verifiedRatePlanId:verified.ratePlanId,sourceRun:e.sourceRun,sourceCommit:e.sourceCommit,tagRef:tag?.ref,tagSha:tag?.object?.sha,guest,now});
 // Registration is a single SQLite statement using an AFTER INSERT trigger in a future approved transaction,
 // or an atomic D1 batch with an explicit abort assertion. Never use sequential REST writes.
 const assertion={sql:"SELECT CASE WHEN (SELECT COUNT(*) FROM controlled_quote_attempts WHERE test_key=? AND quote_id=? AND state='verified')=1 AND (SELECT COUNT(*) FROM booking_requests WHERE request_id=? AND guesty_quote_id=? AND guesty_sync_status='pending' AND guesty_sync_attempt_count=0 AND guesty_reference IS NULL)=1 THEN 1 ELSE 0 END AS verified",params:[V2_KEY,e.quoteId,V2_REQUEST,e.quoteId]};
 return Object.freeze({databaseId:DB,statements:Object.freeze([plan.audit,plan.record]),readback:Object.freeze(assertion),requiresAtomicExecutor:true,writeAuthorized:false});
}
export function verifyV2Readback({audit,record,ratePlanId,guest,attempts,now=Date.now()}={}){
 const a={test_key:V2_KEY,run_id:e.sourceRun,commit_sha:e.sourceCommit,state:"verified",quote_id:e.quoteId,quote_expires_at:e.expiresAt,rate_plan_id:ratePlanId,currency:e.currency,total_cents:e.totalCents};
 const r={request_id:V2_REQUEST,property_id:"149-tyrolean",guest_name:"Zyen Test",guest_email:guest?.email,guest_phone:guest?.phone,check_in:TEST_BOOKING.checkIn,check_out:TEST_BOOKING.checkOut,guests:TEST_BOOKING.guests,quote_total_cents:e.totalCents,quote_currency:e.currency,guesty_quote_id:e.quoteId,request_status:"received",guesty_sync_status:"pending",guesty_sync_attempt_count:0,guesty_sync_claim_token:null,guesty_reference:null,marketing_consent:0};
 if(!Number.isFinite(now)||now>=Date.parse(e.expiresAt)||typeof ratePlanId!=="string"||!ratePlanId.trim()||!guest?.email||!guest?.phone||!Array.isArray(attempts)||attempts.length!==0||!Object.entries(a).every(([k,v])=>audit?.[k]===v)||!Object.entries(r).every(([k,v])=>record?.[k]===v))throw Error("v2_readback_invalid");
 return Object.freeze({...V2_CONFIG,ratePlanId,readbackVerified:true,inquiryAuthorized:false});
}
