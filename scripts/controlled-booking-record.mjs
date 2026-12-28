// Isolated-only booking record preparation. No implicit network or CLI.
import {DB} from "./nonblocking-upload-preflight.mjs";
import {TEST_BOOKING,PLATER_TEST_BOOKING,PLATER_JAN10_TEST_BOOKING,PLATER_JAN13_TEST_BOOKING} from "./controlled-guesty-quote.mjs";
import {FRESH_PLATER_JAN13_QUOTE_ONLY_TEST_KEY,PLATER_JAN13_QUOTE_ONLY_TEST_KEY,PLATER_JAN10_QUOTE_TEST_KEY,FRESH_PLATER_QUOTE_TEST_KEY,PLATER_QUOTE_TEST_KEY,POST_RUN_130_QUOTE_TEST_KEY,QUOTE_TEST_KEY} from "./controlled-guesty-quote-claim.mjs";
import {APPROVED_FRESH_PLATER_JAN13_QUOTE,APPROVED_PLATER_JAN13_QUOTE,APPROVED_PLATER_JAN10_QUOTE,APPROVED_FRESH_PLATER_QUOTE,APPROVED_PLATER_QUOTE,RUN_130_CONSUMED_QUOTE,VERIFIED_FRESH_QUOTE,assertApprovedAudit} from "./controlled-booking-identity.mjs";
import {buildGuestyInquiryRequest} from "./build-guesty-inquiry-request-offline.mjs";

export const FRESH_BOOKING_QUOTE_TEST_KEY=POST_RUN_130_QUOTE_TEST_KEY;
export {VERIFIED_FRESH_QUOTE} from "./controlled-booking-identity.mjs";
export const CONTROLLED_REQUEST_ID="controlled-149-20270118-20270120-v1";
export const PROPERTY_ID="149-tyrolean";
export const PLATER_REQUEST_ID="controlled-109-20270118-20270120-v1";
export const FRESH_PLATER_REQUEST_ID="controlled-109-20270118-20270120-v2";
export const PLATER_JAN13_REQUEST_ID="controlled-109-20270113-20270115-v1";
export const PLATER_JAN10_REQUEST_ID="controlled-109-20270110-20270112-v1";
export const LINK_FRESH_QUOTE_SQL=`
UPDATE booking_requests
SET guesty_quote_id=?,quote_total_cents=?
WHERE request_id=? AND property_id=? AND check_in=? AND check_out=? AND guests=?
  AND guest_name=? AND guest_email=? AND guest_phone=?
  AND guesty_quote_id=? AND quote_total_cents=? AND quote_currency='CAD'
  AND request_status='received' AND guesty_sync_status='pending' AND marketing_consent=0
  AND guesty_sync_attempt_count=0 AND guesty_sync_claim_token IS NULL AND guesty_reference IS NULL
  AND NOT EXISTS (SELECT 1 FROM guesty_inquiry_sync_attempts WHERE request_id=?)
  AND NOT EXISTS (SELECT 1 FROM booking_requests WHERE guesty_quote_id=?)
  AND EXISTS (
    SELECT 1 FROM controlled_quote_attempts
    WHERE test_key=? AND state='verified' AND quote_id=? AND quote_expires_at=?
      AND rate_plan_id=? AND currency='CAD' AND total_cents=? AND run_id=? AND commit_sha=?
      AND julianday(quote_expires_at)>julianday('now')
  )
RETURNING request_id,guesty_quote_id,quote_total_cents
`.trim();
export const REQUIRED_BOOKING_COLUMNS=Object.freeze([
  "request_id","property_id","guest_name","guest_email","guest_phone",
  "check_in","check_out","guests","message","quote_total_cents","quote_currency",
  "request_status","guesty_sync_status","guesty_reference","marketing_consent",
  "guesty_quote_id","guesty_sync_claim_token","guesty_sync_attempt_count"
]);
export const REQUIRED_QUOTE_COLUMNS=Object.freeze([
  "test_key","run_id","commit_sha","state","quote_id","quote_expires_at",
  "rate_plan_id","currency","total_cents"
]);
export const READ_QUOTE_SQL=`
SELECT test_key,run_id,commit_sha,state,quote_id,quote_expires_at,rate_plan_id,currency,total_cents
FROM controlled_quote_attempts WHERE test_key=?
`.trim();
export const READ_RECORD_SQL=`
SELECT request_id,property_id,guest_name,guest_email,guest_phone,check_in,check_out,
       guests,message,quote_total_cents,quote_currency,request_status,
       guesty_sync_status,guesty_reference,marketing_consent,guesty_quote_id,
       guesty_sync_claim_token,guesty_sync_attempt_count
FROM booking_requests WHERE request_id=?
`.trim();
export const INSERT_RECORD_SQL=`
INSERT INTO booking_requests
 (request_id,property_id,guest_name,guest_email,guest_phone,check_in,check_out,
  guests,message,quote_total_cents,quote_currency,request_status,guesty_sync_status,
  marketing_consent,guesty_quote_id)
SELECT ?,?,?,?,?,?,?,?,?,total_cents,currency,'received','pending',0,quote_id
FROM controlled_quote_attempts
WHERE test_key=? AND state='verified' AND quote_id=? AND quote_expires_at=?
  AND rate_plan_id=? AND currency='CAD' AND total_cents=?
  AND julianday(quote_expires_at)>julianday('now')
  AND NOT EXISTS (SELECT 1 FROM booking_requests WHERE guesty_quote_id=? OR request_id=?)
RETURNING request_id,guesty_quote_id,quote_total_cents
`.trim();

export const INSERT_PLATER_RECORD_SQL=INSERT_RECORD_SQL.replace(
  "AND julianday", "AND run_id=? AND commit_sha=? AND julianday"
);

export const INSERT_FRESH_PLATER_RECORD_SQL=INSERT_PLATER_RECORD_SQL.replace(
  "RETURNING", "AND NOT EXISTS (SELECT 1 FROM guesty_inquiry_sync_attempts WHERE request_id=?)\nRETURNING"
);

function validateAudit(a,now,testKey=QUOTE_TEST_KEY){
  if(a?.test_key!==testKey||a.state!=="verified"||
     typeof a.quote_id!=="string"||!/^[a-f0-9]{24}$/i.test(a.quote_id)||
     !(Date.parse(a.quote_expires_at)>now)||
     typeof a.rate_plan_id!=="string"||!a.rate_plan_id.trim()||
     a.currency!=="CAD"||!Number.isSafeInteger(a.total_cents)||a.total_cents<=0)
    throw Error("verified_unexpired_quote_required");
  return a;
}
function contact(input,quoteId){
  // A real controlled inbox/phone must be supplied by the operator, never a real guest.
  const payload=buildGuestyInquiryRequest({quoteId,firstName:"Zyen",lastName:"Test",
    email:input?.email,phones:[input?.phone]});
  return {name:"Zyen Test",email:payload.guest.email,phone:payload.guest.phones[0]};
}
export async function openControlledBookingStore({account,token,transport}={}){
  if(typeof account!=="string"||!/^[a-f0-9]{32}$/i.test(account)||
     typeof token!=="string"||!token.trim()||typeof transport!=="function")
    throw Error("missing_controlled_booking_store");
  const root="https://api.cloudflare.com/client/v4/accounts/"+account+"/d1/database/"+DB;
  async function request(path,method,body){
    const r=await transport(root+path,{method,redirect:"error",signal:AbortSignal.timeout(15000),
      headers:{Authorization:"Bearer "+token,Accept:"application/json","Content-Type":"application/json"},
      ...(body===undefined?{}:{body:JSON.stringify(body)})});
    if(!r?.ok)throw Error("booking_store_http_failure");
    const j=await r.json();
    if(j?.success!==true||!j.result||(Array.isArray(j.errors)&&j.errors.length))
      throw Error("booking_store_api_failure");
    return j.result;
  }
  const metadata=await request("","GET");
  if(metadata.uuid!==DB||metadata.name!=="zyenhomes-booking-test")
    throw Error("wrong_booking_database");
  async function query(sql,params=[]){
    const rows=await request("/query","POST",{sql,params});
    const r=Array.isArray(rows)&&rows.length===1?rows[0]:null;
    if(r?.success!==true||!Array.isArray(r.results)||
       !Number.isSafeInteger(r.meta?.changes)||r.meta.changes<0)
      throw Error("booking_query_result_unverified");
    return r;
  }
  async function columns(table,required){
    const r=await query("SELECT name FROM pragma_table_info('"+table+"')");
    if(!required.every(name=>r.results.some(x=>x.name===name)))
      throw Error("controlled_booking_schema_missing");
  }
  async function preflight(testKey=QUOTE_TEST_KEY,requestId=CONTROLLED_REQUEST_ID){
    await columns("booking_requests",REQUIRED_BOOKING_COLUMNS);
    await columns("controlled_quote_attempts",REQUIRED_QUOTE_COLUMNS);
    const pk=await query("SELECT name, pk FROM pragma_table_info('controlled_quote_attempts') WHERE pk>0");
    if(pk.results.length!==1||pk.results[0].name!=="test_key"||pk.results[0].pk!==1)
      throw Error("quote_claim_primary_key_missing");
    const q=await query("SELECT COUNT(*) AS n FROM controlled_quote_attempts WHERE test_key=?",[testKey]);
    const b=await query("SELECT COUNT(*) AS n FROM booking_requests WHERE request_id=?",[requestId]);
    if(![q,b].every(x=>x.results.length===1&&Number.isSafeInteger(x.results[0].n)&&x.results[0].n>=0))
      throw Error("controlled_booking_count_unverified");
    return {quoteAttempts:q.results[0].n,bookingRecords:b.results[0].n};
  }
  async function readPreparedRecord({approvedQuoteId,guest,expectedAudit,now=Date.now()}={},testKey=QUOTE_TEST_KEY,
    {requestId=CONTROLLED_REQUEST_ID,propertyId=PROPERTY_ID,booking=TEST_BOOKING,preflightKey=QUOTE_TEST_KEY}={}){
    if(typeof approvedQuoteId!=="string"||!/^[a-f0-9]{24}$/i.test(approvedQuoteId)||!Number.isFinite(now))
      throw Error("explicit_quote_id_required");
    const g=contact(guest,approvedQuoteId);
    const status=await preflight(preflightKey,requestId);
    if(status.quoteAttempts!==1||status.bookingRecords!==1)throw Error("controlled_record_not_ready");
    const qr=await query(READ_QUOTE_SQL,[testKey]);
    const rr=await query(READ_RECORD_SQL,[requestId]);
    if(qr.results.length!==1||rr.results.length!==1)throw Error("controlled_record_not_ready");
    const a=validateAudit(qr.results[0],now,testKey),row=rr.results[0];
    if(expectedAudit!==undefined)assertApprovedAudit(a,expectedAudit,now);
    const expected={request_id:requestId,property_id:propertyId,
      guest_name:g.name,guest_email:g.email,guest_phone:g.phone,
      check_in:booking.checkIn,check_out:booking.checkOut,guests:booking.guests,
      quote_total_cents:a.total_cents,quote_currency:"CAD",request_status:"received",
      guesty_sync_status:"pending",guesty_reference:null,marketing_consent:0,
      guesty_quote_id:approvedQuoteId,guesty_sync_claim_token:null,guesty_sync_attempt_count:0};
    if(a.quote_id!==approvedQuoteId||!Object.entries(expected).every(([k,v])=>row[k]===v))
      throw Error("controlled_record_mismatch");
    return Object.freeze({quoteId:a.quote_id,ratePlanId:a.rate_plan_id,expiresAt:a.quote_expires_at,
      currency:"CAD",totalCents:a.total_cents});
  }
  async function prepareRecord({approvedQuoteId,guest,expected,now=Date.now()}={},
    {requestId=CONTROLLED_REQUEST_ID,propertyId=PROPERTY_ID,booking=TEST_BOOKING,testKey=QUOTE_TEST_KEY}={}){
    if(typeof approvedQuoteId!=="string"||!/^[a-f0-9]{24}$/i.test(approvedQuoteId))
      throw Error("explicit_quote_id_required");
    if(!Number.isFinite(now))throw Error("invalid_clock");
    const g=contact(guest,approvedQuoteId);
    const status=await preflight(testKey,requestId);
    if(status.quoteAttempts!==1||status.bookingRecords!==0)
      throw Error("record_preflight_not_ready");
    const qr=await query(READ_QUOTE_SQL,[testKey]);
    if(qr.results.length!==1)throw Error("verified_unexpired_quote_required");
    const a=validateAudit(qr.results[0],now,testKey);
    if(a.quote_id!==approvedQuoteId)throw Error("approved_quote_mismatch");
    if(expected!==undefined)assertApprovedAudit(a,expected,now);
    const freshPlater=testKey===FRESH_PLATER_QUOTE_TEST_KEY||testKey===PLATER_JAN10_QUOTE_TEST_KEY||testKey===PLATER_JAN13_QUOTE_ONLY_TEST_KEY;
    const pinQuoteSource=freshPlater||testKey===PLATER_QUOTE_TEST_KEY;
    const args=[requestId,propertyId,g.name,g.email,g.phone,
      booking.checkIn,booking.checkOut,String(booking.guests),
      "Controlled integration test - do not confirm or collect payment.",
      testKey,a.quote_id,a.quote_expires_at,a.rate_plan_id,String(a.total_cents),
      ...(pinQuoteSource?[a.run_id,a.commit_sha]:[]),
      a.quote_id,requestId,...(freshPlater?[requestId]:[])];
    const insertSql=freshPlater?INSERT_FRESH_PLATER_RECORD_SQL:pinQuoteSource?INSERT_PLATER_RECORD_SQL:INSERT_RECORD_SQL;
    const r=await query(insertSql,args);
    if(r.meta.changes!==1||r.results.length!==1||
       r.results[0].request_id!==requestId||
       r.results[0].guesty_quote_id!==a.quote_id||
       r.results[0].quote_total_cents!==a.total_cents)
      throw Error("record_insert_unverified_do_not_retry");
    const check=await query(READ_RECORD_SQL,[requestId]);
    const row=check.results.length===1?check.results[0]:null;
    const expectedRecord={request_id:requestId,property_id:propertyId,
      guest_name:g.name,guest_email:g.email,guest_phone:g.phone,
      check_in:booking.checkIn,check_out:booking.checkOut,guests:booking.guests,
      message:"Controlled integration test - do not confirm or collect payment.",
      quote_total_cents:a.total_cents,quote_currency:"CAD",request_status:"received",
      guesty_sync_status:"pending",guesty_reference:null,marketing_consent:0,
      guesty_quote_id:a.quote_id,guesty_sync_claim_token:null,guesty_sync_attempt_count:0};
    if(!row||!Object.entries(expectedRecord).every(([k,v])=>row[k]===v))
      throw Error("record_readback_unverified_do_not_retry");
    return Object.freeze({requestId:requestId,quoteId:a.quote_id,
      ratePlanId:a.rate_plan_id,expiresAt:a.quote_expires_at,currency:"CAD",totalCents:a.total_cents});
  }
  async function verifyPlaterPreparedInquiry({guest,now=Date.now()}={},q,requestId,testKey,booking=PLATER_TEST_BOOKING){
      const record=await readPreparedRecord({approvedQuoteId:q.quoteId,guest,expectedAudit:q,now},
        testKey,{requestId,propertyId:"109-plater",booking,preflightKey:testKey});
      const audit=await query("SELECT COUNT(*) AS n FROM guesty_inquiry_sync_attempts WHERE request_id=?",[requestId]);
      if(audit.results.length!==1||audit.results[0].n!==0)
        throw Error("plater_inquiry_audit_not_empty");
      return Object.freeze({...record,requestId:requestId,syncStatus:"pending",attemptCount:0,auditRows:0});
  }
  async function reconcilePlaterInquiry({runId,includeMatchingReference=false}={},q,requestId,booking=PLATER_TEST_BOOKING){
      if(!/^[1-9][0-9]{0,19}$/.test(runId??""))throw Error("plater_reconciliation_run_invalid");
      const rr=await query(READ_RECORD_SQL,[requestId]);
      const r=rr.results[0];
      if(rr.results.length!==1||r.request_id!==requestId||r.property_id!=="109-plater"||
         r.check_in!==booking.checkIn||r.check_out!==booking.checkOut||
         r.guests!==booking.guests||r.guesty_quote_id!==q.quoteId||
         r.quote_total_cents!==q.totalCents||r.quote_currency!==q.currency||
         !Number.isSafeInteger(r.guesty_sync_attempt_count)||r.guesty_sync_attempt_count<0)
        throw Error("plater_reconciliation_booking_mismatch");
      const rows=await query("SELECT attempt_id,outcome,guesty_reference,completed_at FROM guesty_inquiry_sync_attempts WHERE request_id=?",[requestId]);
      const knownStatuses=["pending","processing","manual_review","failed","synced"];
      const knownOutcomes=["processing","succeeded","failed","uncertain","manual_review"];
      return Object.freeze({
        requestId,quoteId:q.quoteId,
        syncStatus:knownStatuses.includes(r.guesty_sync_status)?r.guesty_sync_status:"other",
        attemptCount:r.guesty_sync_attempt_count,auditRows:rows.results.length,
        audit:rows.results.map(row=>({
          matchesRun:row.attempt_id==="attempt-"+runId,
          outcome:knownOutcomes.includes(row.outcome)?row.outcome:"other",
          guestyReferenceRecorded:/^[a-f0-9]{24}$/i.test(row.guesty_reference??""),
          ...(includeMatchingReference&&row.attempt_id==="attempt-"+runId&&/^[a-f0-9]{24}$/i.test(row.guesty_reference??"")?{guestyReference:row.guesty_reference}:{}),
          completed:typeof row.completed_at==="string"&&row.completed_at.length>0
        }))
      });
  }
  async function inspectPlaterClaimGuard(){
      const rows=await query(`
        SELECT prior.guesty_sync_claim_token IS NOT NULL AS priorClaimPresent,
               prior.guesty_quote_id=next.guesty_quote_id AS sameQuote,
               prior.property_id=next.property_id AND prior.check_in=next.check_in AND prior.check_out=next.check_out AS sameStay,
               lower(trim(prior.guest_email))=lower(trim(next.guest_email)) AS sameContact
        FROM booking_requests AS prior CROSS JOIN booking_requests AS next
        WHERE prior.request_id=? AND prior.guesty_quote_id=? AND next.request_id=? AND next.guesty_quote_id=?
      `.trim(),[PLATER_REQUEST_ID,APPROVED_PLATER_QUOTE.quoteId,FRESH_PLATER_REQUEST_ID,APPROVED_FRESH_PLATER_QUOTE.quoteId]);
      const row=rows.results[0];
      const fields=["priorClaimPresent","sameQuote","sameStay","sameContact"];
      if(rows.results.length!==1||!fields.every(field=>row[field]===0||row[field]===1))
        throw Error("plater_claim_guard_unverified");
      const [priorClaimPresent,sameQuote,sameStay,sameContact]=fields.map(field=>row[field]===1);
      return {priorClaimPresent,sameQuote,sameStay,sameContact,
        blockedByOriginalClaim:priorClaimPresent&&(sameQuote||(sameStay&&sameContact))};
  }
  async function prepareSeparatePlaterRecord({approvedQuoteId,guest}={},expected,requestId,booking,testKey){
      if(approvedQuoteId!==expected.quoteId)throw Error("approved_quote_mismatch");
      const record=await prepareRecord({approvedQuoteId,guest,expected},{
        requestId,propertyId:"109-plater",booking,testKey
      });
      const audit=await query("SELECT COUNT(*) AS n FROM guesty_inquiry_sync_attempts WHERE request_id=?",[requestId]);
      if(audit.results.length!==1||audit.results[0].n!==0)
        throw Error("plater_inquiry_audit_not_empty_do_not_retry");
      return Object.freeze({...record,syncStatus:"pending",attemptCount:0,auditRows:0});
  }
  async function verifySeparatePlaterPreparedInquiry(input,quote,requestId,testKey,booking){
      const record=await verifyPlaterPreparedInquiry(input,quote,requestId,testKey,booking);
      const check=await query(`
        SELECT EXISTS(
          SELECT 1 FROM booking_requests AS prior
          WHERE prior.request_id <> next.request_id AND prior.guesty_sync_claim_token IS NOT NULL
            AND (prior.guesty_quote_id=next.guesty_quote_id OR
              (prior.property_id=next.property_id AND prior.check_in=next.check_in AND prior.check_out=next.check_out
               AND lower(trim(prior.guest_email))=lower(trim(next.guest_email))))
        ) AS blocked
        FROM booking_requests AS next WHERE next.request_id=? AND next.guesty_quote_id=?
      `.trim(),[requestId,quote.quoteId]);
      if(check.results.length!==1||check.results[0].blocked!==0)
        throw Error("fresh_inquiry_duplicate_claim_blocked");
      return record;
  }
  async function linkVerifiedQuote({contactInfo,expected,prior,requestId,propertyId,booking,testKey}){
      const r=await query(LINK_FRESH_QUOTE_SQL,[
        expected.quoteId,String(expected.totalCents),requestId,propertyId,
        booking.checkIn,booking.checkOut,String(booking.guests),
        contactInfo.name,contactInfo.email,contactInfo.phone,
        prior.quoteId,String(prior.totalCents),requestId,expected.quoteId,
        testKey,expected.quoteId,expected.expiresAt,expected.ratePlanId,
        String(expected.totalCents),expected.sourceRun,expected.sourceCommit
      ]);
      const row=r.results[0];
      if(r.meta.changes!==1||r.results.length!==1||row.request_id!==requestId||
         row.guesty_quote_id!==expected.quoteId||row.quote_total_cents!==expected.totalCents)
        throw Error("fresh_quote_link_unverified_do_not_retry");
      return Object.freeze({requestId:row.request_id,quoteId:row.guesty_quote_id,totalCents:row.quote_total_cents});
  }
  return Object.freeze({
    preflight,
    readPreparedRecord,
    readFreshPreparedRecord({guest,expected=VERIFIED_FRESH_QUOTE,now=Date.now()}={}){
      return readPreparedRecord({approvedQuoteId:expected.quoteId,guest,expectedAudit:expected,now},FRESH_BOOKING_QUOTE_TEST_KEY);
    },
    verifyPlaterPreparedInquiry:input=>verifyPlaterPreparedInquiry(input,APPROVED_PLATER_QUOTE,PLATER_REQUEST_ID,PLATER_QUOTE_TEST_KEY),
    verifyPlaterJan10PreparedInquiry:input=>verifySeparatePlaterPreparedInquiry(
      input,APPROVED_PLATER_JAN10_QUOTE,PLATER_JAN10_REQUEST_ID,PLATER_JAN10_QUOTE_TEST_KEY,PLATER_JAN10_TEST_BOOKING
    ),
    verifyFreshPlaterJan13PreparedInquiry:input=>verifySeparatePlaterPreparedInquiry(
      input,APPROVED_FRESH_PLATER_JAN13_QUOTE,PLATER_JAN13_REQUEST_ID,FRESH_PLATER_JAN13_QUOTE_ONLY_TEST_KEY,PLATER_JAN13_TEST_BOOKING
    ),
    verifyPlaterJan13PreparedInquiry:input=>verifySeparatePlaterPreparedInquiry(
      input,APPROVED_PLATER_JAN13_QUOTE,PLATER_JAN13_REQUEST_ID,PLATER_JAN13_QUOTE_ONLY_TEST_KEY,PLATER_JAN13_TEST_BOOKING
    ),
    async verifyFreshPlaterPreparedInquiry(input){
      const record=await verifyPlaterPreparedInquiry(input,APPROVED_FRESH_PLATER_QUOTE,FRESH_PLATER_REQUEST_ID,FRESH_PLATER_QUOTE_TEST_KEY);
      if((await inspectPlaterClaimGuard()).blockedByOriginalClaim)
        throw Error("fresh_inquiry_duplicate_claim_blocked");
      return record;
    },
    async linkFreshQuote({guest,expected=VERIFIED_FRESH_QUOTE}={}){
      const contactInfo=contact(guest,expected.quoteId);
      const status=await preflight();
      if(status.quoteAttempts!==1||status.bookingRecords!==1)throw Error("controlled_record_not_ready");
      return linkVerifiedQuote({contactInfo,expected,prior:RUN_130_CONSUMED_QUOTE,requestId:CONTROLLED_REQUEST_ID,
       propertyId:PROPERTY_ID,booking:TEST_BOOKING,testKey:FRESH_BOOKING_QUOTE_TEST_KEY});
    },
    linkFreshPlaterJan13Quote({guest}={}){
      const expected=APPROVED_FRESH_PLATER_JAN13_QUOTE;
      return linkVerifiedQuote({contactInfo:contact(guest,expected.quoteId),expected,prior:APPROVED_PLATER_JAN13_QUOTE,
       requestId:PLATER_JAN13_REQUEST_ID,propertyId:"109-plater",booking:PLATER_JAN13_TEST_BOOKING,testKey:FRESH_PLATER_JAN13_QUOTE_ONLY_TEST_KEY});
    },
    async inspectInquiryAudit({expectedQuoteId}={}){
      const status=await preflight();
      if(status.quoteAttempts!==1||status.bookingRecords!==1)throw Error("controlled_record_not_ready");
      const rows=await query("SELECT attempt_id,outcome,guesty_reference FROM guesty_inquiry_sync_attempts WHERE request_id=?",[CONTROLLED_REQUEST_ID]);
      const record=await query(READ_RECORD_SQL,[CONTROLLED_REQUEST_ID]);
      if(record.results.length!==1||record.results[0].request_id!==CONTROLLED_REQUEST_ID)throw Error("controlled_record_not_ready");
      const r=record.results[0];
      if(expectedQuoteId!==undefined&&r.guesty_quote_id!==expectedQuoteId)
        throw Error("inquiry_audit_quote_mismatch");
      return Object.freeze({syncStatus:r.guesty_sync_status,attemptCount:r.guesty_sync_attempt_count,audit:rows.results.map(a=>({attemptId:a.attempt_id,outcome:a.outcome,reference:a.guesty_reference}))});
    },
    reconcilePlaterInquiry:input=>reconcilePlaterInquiry(input,APPROVED_PLATER_QUOTE,PLATER_REQUEST_ID),
    inspectPlaterClaimGuard,
    reconcileFreshPlaterJan13Inquiry:()=>reconcilePlaterInquiry(
      {runId:"48093210697",includeMatchingReference:true},APPROVED_FRESH_PLATER_JAN13_QUOTE,PLATER_JAN13_REQUEST_ID,PLATER_JAN13_TEST_BOOKING
    ),
    reconcilePlaterJan13Inquiry:()=>reconcilePlaterInquiry(
      {runId:"48068400032"},APPROVED_PLATER_JAN13_QUOTE,PLATER_JAN13_REQUEST_ID,PLATER_JAN13_TEST_BOOKING
    ),
    reconcilePlaterJan10Inquiry:()=>reconcilePlaterInquiry(
      {runId:"47875375620"},APPROVED_PLATER_JAN10_QUOTE,PLATER_JAN10_REQUEST_ID,PLATER_JAN10_TEST_BOOKING
    ),
    reconcileFreshPlaterInquiry:input=>reconcilePlaterInquiry(input,APPROVED_FRESH_PLATER_QUOTE,FRESH_PLATER_REQUEST_ID),
    async inspectApprovedQuote({expected,now=Date.now()}={}){
      const status=await preflight();
      if(status.quoteAttempts!==1||status.bookingRecords!==0)throw Error("record_preflight_not_ready");
      const qr=await query(READ_QUOTE_SQL,[QUOTE_TEST_KEY]);
      if(qr.results.length!==1)throw Error("verified_unexpired_quote_required");
      const a=validateAudit(qr.results[0],now);
      assertApprovedAudit(a,expected,now);
      return Object.freeze({quoteId:a.quote_id,ratePlanId:a.rate_plan_id,expiresAt:a.quote_expires_at,currency:a.currency,totalCents:a.total_cents});
    },
    prepareRecord:input=>prepareRecord(input),
    prepareFreshPlaterRecord:input=>prepareSeparatePlaterRecord(input,APPROVED_FRESH_PLATER_QUOTE,FRESH_PLATER_REQUEST_ID,PLATER_TEST_BOOKING,FRESH_PLATER_QUOTE_TEST_KEY),
    preparePlaterJan13Record:input=>prepareSeparatePlaterRecord(input,APPROVED_PLATER_JAN13_QUOTE,PLATER_JAN13_REQUEST_ID,PLATER_JAN13_TEST_BOOKING,PLATER_JAN13_QUOTE_ONLY_TEST_KEY),
    preparePlaterJan10Record:input=>prepareSeparatePlaterRecord(input,APPROVED_PLATER_JAN10_QUOTE,PLATER_JAN10_REQUEST_ID,PLATER_JAN10_TEST_BOOKING,PLATER_JAN10_QUOTE_TEST_KEY),
    preparePlaterRecord:({approvedQuoteId,guest}={})=>{
      if(approvedQuoteId!==APPROVED_PLATER_QUOTE.quoteId)throw Error("approved_quote_mismatch");
      return prepareRecord({approvedQuoteId,guest,expected:APPROVED_PLATER_QUOTE},{
        requestId:PLATER_REQUEST_ID,propertyId:"109-plater",booking:PLATER_TEST_BOOKING,testKey:PLATER_QUOTE_TEST_KEY
      });
    }
  });
}
