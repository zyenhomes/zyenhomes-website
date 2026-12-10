// Isolated test quote authorization. No default network transport or CLI.
import {APPROVED_PLATER_JAN13_QUOTE,APPROVED_PLATER_QUOTE,APPROVED_QUOTE,CONSUMED_FRESH_QUOTE,PREVIOUS_CONSUMED_QUOTE,RUN_114_CONSUMED_QUOTE,RUN_120_CONSUMED_QUOTE,RUN_125_CONSUMED_QUOTE,RUN_130_CONSUMED_QUOTE} from "./controlled-booking-identity.mjs";
import {DB} from "./nonblocking-upload-preflight.mjs";
import {TEST_BOOKING,PLATER_TEST_BOOKING,PLATER_JAN10_TEST_BOOKING,PLATER_JAN13_TEST_BOOKING,createControlledQuote} from "./controlled-guesty-quote.mjs";

// Fixed for the entire approved test, not a per-run or per-commit key.
// Never delete or reset after an uncertain request.
export const QUOTE_TEST_KEY="quote-149-tyrolean-20270118-20270120-6-v1";
export const REPLACEMENT_QUOTE_TEST_KEY="quote-149-tyrolean-20270118-20270120-6-v2";
export const FRESH_QUOTE_TEST_KEY="quote-149-tyrolean-20270118-20270120-6-v3";
export const NEXT_QUOTE_TEST_KEY="quote-149-tyrolean-20270118-20270120-6-v4";
export const FOLLOWUP_QUOTE_TEST_KEY="quote-149-tyrolean-20270118-20270120-6-v5";
export const POST_RUN_114_QUOTE_TEST_KEY="quote-149-tyrolean-20270118-20270120-6-v6";
export const POST_RUN_120_QUOTE_TEST_KEY="quote-149-tyrolean-20270118-20270120-6-v7";
export const POST_RUN_125_QUOTE_TEST_KEY="quote-149-tyrolean-20270118-20270120-6-v8";
export const POST_RUN_130_QUOTE_TEST_KEY="quote-149-tyrolean-20270118-20270120-6-v9";
export const RUN_130_CLOSURE="3659b4283e8acf9f4845f471c1dfb774af21d469";
export const RUN_125_CLOSURE="1fbcfc0873bcd7b686bf384506bafb35f0d18c1f";
export const RUN_120_CLOSURE="7d107bb2db1ebabfa56ee85e1c7447f5372d7fe4";
export const RUN_114_CLOSURE="310b4efe42472a566360877ca348ae8f3ebaa03b";
export const LATEST_CONSUMED_INQUIRY_CLOSURE="986d1b3e0c4c34342f30fab4665b45534c709971";
export const CONSUMED_INQUIRY_CLOSURE="29d7fcdde1dd2e8979f228c9a1886a1715ebf1fe";
export const PRIOR_REPLACEMENT_QUOTE=Object.freeze({
  quoteId:"6b0ecf1f2d8983b0d82521ed",expiresAt:"2026-12-02T13:43:59.620Z",
  sourceRun:"46658393933",sourceCommit:"3b7a31f8cb18656d91b03432128d9368c2e5c9e6",
  ratePlanId:"default-rateplan-id",currency:"CAD",totalCents:166140
});
const CLAIM_FROM_PENDING_BOOKING=`
INSERT INTO controlled_quote_attempts (test_key,run_id,commit_sha)
SELECT ?,?,?
FROM controlled_quote_attempts AS prior
JOIN booking_requests AS booking ON booking.guesty_quote_id=prior.quote_id
WHERE prior.test_key=? AND prior.state='verified'
  AND prior.quote_id=? AND prior.quote_expires_at=? AND prior.run_id=? AND prior.commit_sha=?
  AND prior.rate_plan_id=? AND prior.currency=? AND prior.total_cents=?
  AND booking.request_id=? AND booking.guesty_sync_status='pending'
  AND booking.guesty_sync_attempt_count=0
  AND booking.guesty_sync_claim_token IS NULL AND booking.guesty_reference IS NULL
  AND NOT EXISTS (
    SELECT 1 FROM guesty_inquiry_sync_attempts AS audit WHERE audit.request_id=booking.request_id
  )
`.trim();
const PRIOR_EXPIRED="AND julianday(prior.quote_expires_at)<=julianday('now')";
const CLAIM_ONCE=`
ON CONFLICT(test_key) DO NOTHING
RETURNING test_key,run_id,commit_sha
`.trim();
export const CLAIM_REPLACEMENT_QUOTE_SQL=[CLAIM_FROM_PENDING_BOOKING,PRIOR_EXPIRED,CLAIM_ONCE].join("\n");
const EXACT_HISTORICAL_AUDIT=`
  AND EXISTS (
    SELECT 1 FROM controlled_quote_attempts AS history
    WHERE history.test_key=? AND history.state='verified'
      AND history.quote_id=? AND history.quote_expires_at=?
      AND history.run_id=? AND history.commit_sha=?
      AND history.rate_plan_id=? AND history.currency=? AND history.total_cents=?
  )
`.trim();
const EXACT_EXPIRED_AUDIT=EXACT_HISTORICAL_AUDIT.replace(
  /\)$/, "  AND julianday(history.quote_expires_at)<=julianday('now')\n  )"
);
export const CLAIM_FRESH_QUOTE_SQL=`
${CLAIM_FROM_PENDING_BOOKING}
${PRIOR_EXPIRED}
${EXACT_EXPIRED_AUDIT}
${CLAIM_ONCE}
`.trim();
export const CLAIM_NEXT_QUOTE_SQL=[
  CLAIM_FROM_PENDING_BOOKING,EXACT_EXPIRED_AUDIT,EXACT_EXPIRED_AUDIT,CLAIM_ONCE
].join("\n");
export const CLAIM_FOLLOWUP_QUOTE_SQL=[
  CLAIM_FROM_PENDING_BOOKING,EXACT_HISTORICAL_AUDIT,EXACT_EXPIRED_AUDIT,EXACT_EXPIRED_AUDIT,CLAIM_ONCE
].join("\n");
export const CLAIM_POST_RUN_114_QUOTE_SQL=[
  CLAIM_FROM_PENDING_BOOKING,EXACT_HISTORICAL_AUDIT,EXACT_HISTORICAL_AUDIT,
  EXACT_EXPIRED_AUDIT,EXACT_EXPIRED_AUDIT,CLAIM_ONCE
].join("\n");
export const CLAIM_POST_RUN_120_QUOTE_SQL=[
  CLAIM_FROM_PENDING_BOOKING,EXACT_HISTORICAL_AUDIT,EXACT_HISTORICAL_AUDIT,EXACT_HISTORICAL_AUDIT,
  EXACT_EXPIRED_AUDIT,EXACT_EXPIRED_AUDIT,CLAIM_ONCE
].join("\n");
export const CLAIM_POST_RUN_125_QUOTE_SQL=[
  CLAIM_FROM_PENDING_BOOKING,EXACT_HISTORICAL_AUDIT,EXACT_HISTORICAL_AUDIT,EXACT_HISTORICAL_AUDIT,EXACT_HISTORICAL_AUDIT,
  EXACT_EXPIRED_AUDIT,EXACT_EXPIRED_AUDIT,CLAIM_ONCE
].join("\n");
export const CLAIM_POST_RUN_130_QUOTE_SQL=[
  CLAIM_FROM_PENDING_BOOKING,EXACT_HISTORICAL_AUDIT,EXACT_HISTORICAL_AUDIT,EXACT_HISTORICAL_AUDIT,EXACT_HISTORICAL_AUDIT,EXACT_HISTORICAL_AUDIT,
  EXACT_EXPIRED_AUDIT,EXACT_EXPIRED_AUDIT,CLAIM_ONCE
].join("\n");
export const READ_REPLACEMENT_QUOTE_GUARDS_SQL=`
SELECT
  replacement.test_key IS NOT NULL AS replacement_exists,
  EXISTS (
    SELECT 1 FROM controlled_quote_attempts
    WHERE test_key=? AND state='verified' AND quote_id=? AND quote_expires_at=?
      AND run_id=? AND commit_sha=? AND rate_plan_id=? AND currency=? AND total_cents=?
      AND julianday(quote_expires_at)<=julianday('now')
  ) AS exact_expired_quote,
  EXISTS (
    SELECT 1 FROM booking_requests WHERE request_id=? AND guesty_quote_id=?
  ) AS booking_quote_link,
  EXISTS (
    SELECT 1 FROM booking_requests WHERE request_id=? AND guesty_sync_status='pending'
      AND guesty_sync_attempt_count=0
  ) AS booking_pending_unused,
  EXISTS (
    SELECT 1 FROM booking_requests WHERE request_id=? AND guesty_sync_claim_token IS NULL
  ) AS booking_unclaimed,
  EXISTS (
    SELECT 1 FROM booking_requests WHERE request_id=? AND guesty_reference IS NULL
  ) AS booking_no_reference,
  NOT EXISTS (
    SELECT 1 FROM guesty_inquiry_sync_attempts WHERE request_id=?
  ) AS inquiry_audit_empty,
  replacement.state, replacement.run_id, replacement.commit_sha,
  replacement.quote_id, replacement.quote_expires_at, replacement.rate_plan_id,
  replacement.currency, replacement.total_cents
FROM (SELECT 1)
LEFT JOIN controlled_quote_attempts AS replacement ON replacement.test_key=?
`.trim();
export const CLAIM_QUOTE_SQL=`
INSERT INTO controlled_quote_attempts (test_key,run_id,commit_sha)
VALUES (?,?,?)
ON CONFLICT(test_key) DO NOTHING
RETURNING test_key,run_id,commit_sha
`.trim();
export const VERIFY_QUOTE_SQL=`
UPDATE controlled_quote_attempts
SET state='verified',completed_at=CURRENT_TIMESTAMP,
    quote_id=?,quote_expires_at=?,rate_plan_id=?,currency=?,total_cents=?
WHERE test_key=? AND run_id=? AND commit_sha=? AND state='claimed'
RETURNING test_key,run_id,commit_sha,state
`.trim();
export const UNCERTAIN_QUOTE_SQL=`
UPDATE controlled_quote_attempts
SET state='uncertain',completed_at=CURRENT_TIMESTAMP
WHERE test_key=? AND run_id=? AND commit_sha=? AND state='claimed'
RETURNING test_key,run_id,commit_sha,state
`.trim();

function validRun(runId,commitSha){
  if(typeof runId!=="string"||!/^[0-9]{1,30}$/.test(runId)||
     typeof commitSha!=="string"||!/^[a-f0-9]{40}$/.test(commitSha))
    throw Error("invalid_quote_run_identity");
}

function exactRow(row,runId,commitSha,testKey){
  return row?.test_key===testKey&&row.run_id===runId&&row.commit_sha===commitSha;
}

export function createIsolatedQuoteStore(options){
  return openQuoteStore(options,QUOTE_TEST_KEY,CLAIM_QUOTE_SQL,[]);
}

export const PLATER_QUOTE_TEST_KEY="quote-109-plater-20270118-20270120-6-v1";

export async function runClaimedPlaterQuote({account,token,transport,...input}={}){
  const store=await openQuoteStore({account,token,transport},PLATER_QUOTE_TEST_KEY,CLAIM_QUOTE_SQL,[]);
  return runClaimedControlledQuote({...input,store,transport,booking:PLATER_TEST_BOOKING});
}

export const FRESH_PLATER_QUOTE_TEST_KEY="quote-109-plater-20270118-20270120-6-v2";
export const CLAIM_FRESH_PLATER_QUOTE_SQL=[
  "INSERT INTO controlled_quote_attempts (test_key,run_id,commit_sha) SELECT ?,?,? WHERE 1=1",
  EXACT_EXPIRED_AUDIT,
  CLAIM_ONCE
].join("\n");

export async function runClaimedFreshPlaterQuote({account,token,transport,...input}={}){
  const store=await openQuoteStore({account,token,transport},FRESH_PLATER_QUOTE_TEST_KEY,CLAIM_FRESH_PLATER_QUOTE_SQL,
    auditIdentity(PLATER_QUOTE_TEST_KEY,APPROVED_PLATER_QUOTE));
  return runClaimedControlledQuote({...input,store,transport,booking:PLATER_TEST_BOOKING});
}

export const PLATER_JAN10_QUOTE_TEST_KEY="quote-109-plater-20270110-20270112-6-v1";

export async function runClaimedPlaterJan10Quote({account,token,transport,...input}={}){
  const store=await openQuoteStore({account,token,transport},PLATER_JAN10_QUOTE_TEST_KEY,CLAIM_QUOTE_SQL,[]);
  return runClaimedControlledQuote({...input,store,transport,booking:PLATER_JAN10_TEST_BOOKING});
}

export const PLATER_JAN10_QUOTE_ONLY_TEST_KEY="quote-109-plater-20270110-20270112-6-v2";

export async function runClaimedPlaterJan10QuoteOnly({account,token,transport,...input}={}){
  const store=await openQuoteStore({account,token,transport},PLATER_JAN10_QUOTE_ONLY_TEST_KEY,CLAIM_QUOTE_SQL,[]);
  return runClaimedControlledQuote({...input,store,transport,booking:PLATER_JAN10_TEST_BOOKING});
}

export const PLATER_JAN13_QUOTE_ONLY_TEST_KEY="quote-109-plater-20270113-20270115-6-v1";

export async function runClaimedPlaterJan13QuoteOnly({account,token,transport,...input}={}){
  const store=await openQuoteStore({account,token,transport},PLATER_JAN13_QUOTE_ONLY_TEST_KEY,CLAIM_QUOTE_SQL,[]);
  return runClaimedControlledQuote({...input,store,transport,booking:PLATER_JAN13_TEST_BOOKING});
}

export const FRESH_PLATER_JAN13_QUOTE_ONLY_TEST_KEY="quote-109-plater-20270113-20270115-6-v2";
export const CLAIM_FRESH_PLATER_JAN13_QUOTE_ONLY_SQL=[CLAIM_FROM_PENDING_BOOKING,CLAIM_ONCE].join("\n");

export async function runClaimedFreshPlaterJan13QuoteOnly({account,token,transport,...input}={}){
  const store=await openQuoteStore({account,token,transport},FRESH_PLATER_JAN13_QUOTE_ONLY_TEST_KEY,
    CLAIM_FRESH_PLATER_JAN13_QUOTE_ONLY_SQL,[
      ...auditIdentity(PLATER_JAN13_QUOTE_ONLY_TEST_KEY,APPROVED_PLATER_JAN13_QUOTE),"controlled-109-20270113-20270115-v1"
    ]);
  return runClaimedControlledQuote({...input,store,transport,booking:PLATER_JAN13_TEST_BOOKING});
}

function auditIdentity(key,quote){
  return [key,quote.quoteId,quote.expiresAt,quote.sourceRun,quote.sourceCommit,
    quote.ratePlanId,quote.currency,String(quote.totalCents)];
}

const PENDING_BOOKING_GUARDS=Object.freeze([
  ...auditIdentity(QUOTE_TEST_KEY,APPROVED_QUOTE),"controlled-149-20270118-20270120-v1"
]);

export function createIsolatedReplacementQuoteStore(options){
  return openQuoteStore(options,REPLACEMENT_QUOTE_TEST_KEY,CLAIM_REPLACEMENT_QUOTE_SQL,PENDING_BOOKING_GUARDS);
}

export function createIsolatedFreshQuoteStore(options){
  return openQuoteStore(options,FRESH_QUOTE_TEST_KEY,CLAIM_FRESH_QUOTE_SQL,[
    ...PENDING_BOOKING_GUARDS,...auditIdentity(REPLACEMENT_QUOTE_TEST_KEY,PRIOR_REPLACEMENT_QUOTE)
  ]);
}

async function verifyConsumedInquiry(quote,closure,{githubToken,githubTransport}={}){
  if(typeof githubToken!=="string"||!githubToken.trim()||typeof githubTransport!=="function")
    throw Error("consumed_quote_claim_lookup_required");
  const ref="refs/tags/isolated-fresh-inquiry-"+quote.quoteId;
  const response=await githubTransport(
    "https://api.github.com/repos/zyenhomes/zyenhomes-website/git/ref/"+ref.slice(5),
    {method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),
     headers:{Authorization:"Bearer "+githubToken,Accept:"application/vnd.github+json"}}
  );
  if(response?.status!==200)throw Error("consumed_quote_claim_unverified");
  const claim=await response.json();
  if(claim.ref!==ref||claim.object?.type!=="commit"||claim.object?.sha!==closure)
    throw Error("consumed_quote_claim_unverified");
}

export async function createIsolatedNextQuoteStore(options,github){
  await verifyConsumedInquiry(CONSUMED_FRESH_QUOTE,CONSUMED_INQUIRY_CLOSURE,github);
  return openQuoteStore(options,NEXT_QUOTE_TEST_KEY,CLAIM_NEXT_QUOTE_SQL,[
    ...auditIdentity(FRESH_QUOTE_TEST_KEY,CONSUMED_FRESH_QUOTE),PENDING_BOOKING_GUARDS.at(-1),
    ...auditIdentity(QUOTE_TEST_KEY,APPROVED_QUOTE),
    ...auditIdentity(REPLACEMENT_QUOTE_TEST_KEY,PRIOR_REPLACEMENT_QUOTE)
  ]);
}

export async function createIsolatedFollowupQuoteStore(options,github){
  await verifyConsumedInquiry(PREVIOUS_CONSUMED_QUOTE,LATEST_CONSUMED_INQUIRY_CLOSURE,github);
  return openQuoteStore(options,FOLLOWUP_QUOTE_TEST_KEY,CLAIM_FOLLOWUP_QUOTE_SQL,[
    ...auditIdentity(NEXT_QUOTE_TEST_KEY,PREVIOUS_CONSUMED_QUOTE),PENDING_BOOKING_GUARDS.at(-1),
    ...auditIdentity(FRESH_QUOTE_TEST_KEY,CONSUMED_FRESH_QUOTE),
    ...auditIdentity(QUOTE_TEST_KEY,APPROVED_QUOTE),
    ...auditIdentity(REPLACEMENT_QUOTE_TEST_KEY,PRIOR_REPLACEMENT_QUOTE)
  ]);
}

export async function createIsolatedPostRun114QuoteStore(options,github){
  await verifyConsumedInquiry(RUN_114_CONSUMED_QUOTE,RUN_114_CLOSURE,github);
  return openQuoteStore(options,POST_RUN_114_QUOTE_TEST_KEY,CLAIM_POST_RUN_114_QUOTE_SQL,[
    ...auditIdentity(FOLLOWUP_QUOTE_TEST_KEY,RUN_114_CONSUMED_QUOTE),PENDING_BOOKING_GUARDS.at(-1),
    ...auditIdentity(NEXT_QUOTE_TEST_KEY,PREVIOUS_CONSUMED_QUOTE),
    ...auditIdentity(FRESH_QUOTE_TEST_KEY,CONSUMED_FRESH_QUOTE),
    ...auditIdentity(QUOTE_TEST_KEY,APPROVED_QUOTE),
    ...auditIdentity(REPLACEMENT_QUOTE_TEST_KEY,PRIOR_REPLACEMENT_QUOTE)
  ]);
}

export async function createIsolatedPostRun120QuoteStore(options,github){
  await verifyConsumedInquiry(RUN_120_CONSUMED_QUOTE,RUN_120_CLOSURE,github);
  return openQuoteStore(options,POST_RUN_120_QUOTE_TEST_KEY,CLAIM_POST_RUN_120_QUOTE_SQL,[
    ...auditIdentity(POST_RUN_114_QUOTE_TEST_KEY,RUN_120_CONSUMED_QUOTE),PENDING_BOOKING_GUARDS.at(-1),
    ...auditIdentity(FOLLOWUP_QUOTE_TEST_KEY,RUN_114_CONSUMED_QUOTE),
    ...auditIdentity(NEXT_QUOTE_TEST_KEY,PREVIOUS_CONSUMED_QUOTE),
    ...auditIdentity(FRESH_QUOTE_TEST_KEY,CONSUMED_FRESH_QUOTE),
    ...auditIdentity(QUOTE_TEST_KEY,APPROVED_QUOTE),
    ...auditIdentity(REPLACEMENT_QUOTE_TEST_KEY,PRIOR_REPLACEMENT_QUOTE)
  ]);
}

export async function createIsolatedPostRun125QuoteStore(options,github){
  await verifyConsumedInquiry(RUN_125_CONSUMED_QUOTE,RUN_125_CLOSURE,github);
  return openQuoteStore(options,POST_RUN_125_QUOTE_TEST_KEY,CLAIM_POST_RUN_125_QUOTE_SQL,[
    ...auditIdentity(POST_RUN_120_QUOTE_TEST_KEY,RUN_125_CONSUMED_QUOTE),PENDING_BOOKING_GUARDS.at(-1),
    ...auditIdentity(POST_RUN_114_QUOTE_TEST_KEY,RUN_120_CONSUMED_QUOTE),
    ...auditIdentity(FOLLOWUP_QUOTE_TEST_KEY,RUN_114_CONSUMED_QUOTE),
    ...auditIdentity(NEXT_QUOTE_TEST_KEY,PREVIOUS_CONSUMED_QUOTE),
    ...auditIdentity(FRESH_QUOTE_TEST_KEY,CONSUMED_FRESH_QUOTE),
    ...auditIdentity(QUOTE_TEST_KEY,APPROVED_QUOTE),
    ...auditIdentity(REPLACEMENT_QUOTE_TEST_KEY,PRIOR_REPLACEMENT_QUOTE)
  ]);
}

export async function createIsolatedPostRun130QuoteStore(options,github){
  await verifyConsumedInquiry(RUN_130_CONSUMED_QUOTE,RUN_130_CLOSURE,github);
  return openQuoteStore(options,POST_RUN_130_QUOTE_TEST_KEY,CLAIM_POST_RUN_130_QUOTE_SQL,[
    ...auditIdentity(POST_RUN_125_QUOTE_TEST_KEY,RUN_130_CONSUMED_QUOTE),PENDING_BOOKING_GUARDS.at(-1),
    ...auditIdentity(POST_RUN_120_QUOTE_TEST_KEY,RUN_125_CONSUMED_QUOTE),
    ...auditIdentity(POST_RUN_114_QUOTE_TEST_KEY,RUN_120_CONSUMED_QUOTE),
    ...auditIdentity(FOLLOWUP_QUOTE_TEST_KEY,RUN_114_CONSUMED_QUOTE),
    ...auditIdentity(NEXT_QUOTE_TEST_KEY,PREVIOUS_CONSUMED_QUOTE),
    ...auditIdentity(FRESH_QUOTE_TEST_KEY,CONSUMED_FRESH_QUOTE),
    ...auditIdentity(QUOTE_TEST_KEY,APPROVED_QUOTE),
    ...auditIdentity(REPLACEMENT_QUOTE_TEST_KEY,PRIOR_REPLACEMENT_QUOTE)
  ]);
}

async function openQuoteStore({account,token,transport}={},testKey,claimSql,claimGuards){
  if(typeof account!=="string"||!/^[a-f0-9]{32}$/i.test(account)||
     typeof token!=="string"||!token.trim()||typeof transport!=="function")
    throw Error("missing_isolated_quote_store");
  const root="https://api.cloudflare.com/client/v4/accounts/"+account+"/d1/database/"+DB;
  async function request(path,method,body){
    const r=await transport(root+path,{
      method,redirect:"error",signal:AbortSignal.timeout(15000),
      headers:{Authorization:"Bearer "+token,Accept:"application/json","Content-Type":"application/json"},
      ...(body===undefined?{}:{body:JSON.stringify(body)})
    });
    if(!r?.ok)throw Error("isolated_quote_store_http_failure");
    const j=await r.json();
    if(j?.success!==true||!j.result||
       (Array.isArray(j.errors)&&j.errors.length))
      throw Error("isolated_quote_store_api_failure");
    return j.result;
  }
  const metadata=await request("","GET");
  if(metadata.uuid!==DB||metadata.name!=="zyenhomes-booking-test")
    throw Error("wrong_quote_database");
  async function query(sql,params){
    const rows=await request("/query","POST",{sql,params});
    const r=Array.isArray(rows)&&rows.length===1?rows[0]:null;
    if(r?.success!==true||!Array.isArray(r.results)||
       !Number.isSafeInteger(r.meta?.changes)||r.meta.changes<0)
      throw Error("quote_claim_result_unverified");
    return r;
  }
  return Object.freeze({
    ...(testKey===REPLACEMENT_QUOTE_TEST_KEY?{
      async inspectClaimGuards(){
        const requestId=claimGuards.at(-1);
        const r=await query(READ_REPLACEMENT_QUOTE_GUARDS_SQL,[
          ...claimGuards,APPROVED_QUOTE.quoteId,requestId,requestId,requestId,requestId,testKey
        ]);
        const row=r.results[0];
        const fields=["replacement_exists","exact_expired_quote","booking_quote_link",
          "booking_pending_unused","booking_unclaimed","booking_no_reference","inquiry_audit_empty"];
        if(r.meta.changes!==0||r.results.length!==1||
           !fields.every(field=>row[field]===0||row[field]===1))
          throw Error("replacement_quote_diagnostic_unverified");
        const guards=Object.fromEntries(fields.map(field=>[field,row[field]===1]));
        if(!guards.replacement_exists)return {...guards,replacement:null};
        if(!["claimed","uncertain","verified"].includes(row.state)||
           !/^[0-9]{1,30}$/.test(row.run_id??"")||!/^[a-f0-9]{40}$/.test(row.commit_sha??""))
          throw Error("replacement_quote_audit_identity_unverified");
        const replacement={state:row.state,sourceRun:row.run_id,sourceCommit:row.commit_sha};
        if(row.state==="verified"){
          if(!/^[a-f0-9]{24}$/i.test(row.quote_id??"")||
             !Number.isFinite(Date.parse(row.quote_expires_at))||
             !/^[a-z0-9_-]{1,128}$/i.test(row.rate_plan_id??"")||
             row.currency!=="CAD"||!Number.isSafeInteger(row.total_cents)||row.total_cents<=0)
            throw Error("replacement_quote_audit_metadata_unverified");
          Object.assign(replacement,{
            quoteId:row.quote_id,expiresAt:row.quote_expires_at,ratePlanId:row.rate_plan_id,
            currency:row.currency,totalCents:row.total_cents
          });
        }
        return {...guards,replacement};
      }
    }:{}),
    async claim(runId,commitSha){
      validRun(runId,commitSha);
      const r=await query(claimSql,[testKey,runId,commitSha,...claimGuards]);
      if(r.meta.changes===0&&r.results.length===0)return false;
      if(r.meta.changes!==1||r.results.length!==1||
         !exactRow(r.results[0],runId,commitSha,testKey))
        throw Error("quote_claim_result_unverified");
      return true;
    },
    async verified(runId,commitSha,quote){
      validRun(runId,commitSha);
      if(!/^[a-f0-9]{24}$/i.test(quote?.quoteId??"")||
         !Number.isFinite(Date.parse(quote?.expiresAt))||
         typeof quote?.ratePlanId!=="string"||!quote.ratePlanId.trim()||
         quote.currency!=="CAD"||!Number.isSafeInteger(quote.totalCents)||quote.totalCents<=0)
        throw Error("invalid_quote_audit");
      const r=await query(VERIFY_QUOTE_SQL,[
        quote.quoteId,quote.expiresAt,quote.ratePlanId,quote.currency,String(quote.totalCents),
        testKey,runId,commitSha
      ]);
      if(r.meta.changes!==1||r.results.length!==1||
         !exactRow(r.results[0],runId,commitSha,testKey)||r.results[0].state!=="verified")
        throw Error("quote_audit_result_unverified");
    },
    async uncertain(runId,commitSha){
      validRun(runId,commitSha);
      const r=await query(UNCERTAIN_QUOTE_SQL,[testKey,runId,commitSha]);
      if(r.meta.changes!==1||r.results.length!==1||
         !exactRow(r.results[0],runId,commitSha,testKey)||r.results[0].state!=="uncertain")
        throw Error("quote_audit_result_unverified");
    }
  });
}

// Claim before authentication: even an ambiguous claim or auth failure blocks a retry.
// Never release the key, including after timeout, crash or failed audit.
export async function runClaimedControlledQuote({
  store,runId,commitSha,authenticate,transport,now=Date.now,booking=TEST_BOOKING
}={}){
  validRun(runId,commitSha);
  if(typeof store?.claim!=="function"||typeof store?.verified!=="function"||
     typeof store?.uncertain!=="function"||typeof authenticate!=="function"||
     typeof transport!=="function"||typeof now!=="function")
    throw Error("missing_quote_authorization_dependencies");
  if(await store.claim(runId,commitSha)!==true)
    throw Error("quote_authorization_already_consumed");

  let quote;
  try{
    const auth=await authenticate();
    if(auth?.ok!==true||typeof auth.accessToken!=="string"||!auth.accessToken.trim())
      throw Error("quote_authentication_failed");
    quote=await createControlledQuote({token:auth.accessToken,transport,now,booking});
  }catch{
    try{await store.uncertain(runId,commitSha);}catch{/* permanent claim remains */}
    throw Error("quote_attempt_uncertain_do_not_retry");
  }
  try{await store.verified(runId,commitSha,quote);}
  catch{throw Error("quote_audit_uncertain_do_not_retry");}
  return quote;
}
