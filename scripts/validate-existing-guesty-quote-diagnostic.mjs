import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {authorizeDiagnostic,diagnoseExistingQuote} from "./diagnose-existing-guesty-quote.mjs";
import {APPROVED_QUOTE as a} from "./controlled-booking-identity.mjs";
import {TEST_BOOKING as b} from "./controlled-guesty-quote.mjs";
import {quoteReadUrl} from "../cloudflare/guesty-controlled-quote-read.js";
const now=Date.parse(a.expiresAt)-600000,head="a".repeat(40),iso=t=>new Date(t).toISOString();
const env={GITHUB_SHA:head,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/fast-track/nonblocking-inquiry",GITHUB_RUN_ATTEMPT:"1",APPROVAL:"READ_ONE_EXISTING_GUESTY_QUOTE "+head+" "+a.quoteId};
assert.doesNotThrow(()=>authorizeDiagnostic(env,head,now));
for(const patch of [{GITHUB_RUN_ATTEMPT:"2"},{APPROVAL:"bad"},{GITHUB_REF:"refs/heads/main"}])assert.throws(()=>authorizeDiagnostic({...env,...patch},head,now));
assert.throws(()=>authorizeDiagnostic(env,head,Date.parse(a.expiresAt)));
const quote={_id:a.quoteId,accountId:b.accountId,unitTypeId:b.listingId,checkInDateLocalized:b.checkIn,checkOutDateLocalized:b.checkOut,guestsCount:b.guests,status:"valid",createdAt:iso(now-1000),expiresAt:a.expiresAt,rates:{ratePlans:[{ratePlan:{_id:a.ratePlanId,money:{currency:"CAD",invoiceItems:[{amount:1661.4}]}}}]}};
let calls=0;
const input={token:"mock-token",tokenExpiresAt:iso(now+600000),clock:()=>now,transport:async(url,o)=>{calls++;assert.equal(url,quoteReadUrl(a.quoteId));assert.equal(o.method,"GET");assert.equal(o.headers.Authorization,"Bearer mock-token");return {ok:true,json:async()=>quote};}};
const result=await diagnoseExistingQuote(input);
assert.equal(result.totalCents,166140);assert.equal(result.tokenGenerated,false);assert.equal(result.requests,1);assert.equal(calls,1);
for(const patch of [{token:""},{tokenExpiresAt:iso(now)},{tokenExpiresAt:"invalid"},{clock:()=>Date.parse(a.expiresAt)}]){calls=0;await assert.rejects(()=>diagnoseExistingQuote({...input,...patch}));assert.equal(calls,0);}
for(const status of [401,403,404,410,429,503]){calls=0;await assert.rejects(()=>diagnoseExistingQuote({...input,transport:async()=>{calls++;return {ok:false,status};}}),new RegExp("quote_read_"+(status===503?"5xx":status)));assert.equal(calls,1);}
await assert.rejects(()=>diagnoseExistingQuote({...input,transport:async()=>({ok:true,json:async()=>({...quote,rates:{ratePlans:[{ratePlan:{_id:a.ratePlanId,money:{currency:"CAD",invoiceItems:[{amount:1661.41}]}}}]}})})}),/diagnostic_exact_quote_mismatch:totalCents/);
const workflow=readFileSync(new URL("../.github/workflows/create-isolated-flag-version.yml",import.meta.url),"utf8");
assert.match(workflow,/diagnose_existing_guesty_quote:\s*#[^\n]*\n\s*if: \$\{\{ false \}\}/);
console.log("PASS: existing token only, no OAuth fallback, one GET, exact pricing and disabled diagnostic gate");

const {selectExistingOpenApiToken}=await import("./diagnose-existing-guesty-quote.mjs");
const token="x".repeat(32),expiry=iso(now+600000);
assert.deepEqual(selectExistingOpenApiToken({EXISTING_OPEN_API_TOKEN:token,EXISTING_OPEN_API_TOKEN_EXPIRES_AT:expiry},now),{token,tokenExpiresAt:expiry});
assert.deepEqual(selectExistingOpenApiToken({LEGACY_OPEN_API_TOKEN:token,LEGACY_OPEN_API_TOKEN_EXPIRES_AT:String(now+600000)},now),{token,tokenExpiresAt:expiry});
for(const bad of [{},{GUESTY_CLIENT_ID:"mock",GUESTY_CLIENT_SECRET:"mock"},{EXISTING_OPEN_API_TOKEN:token},{LEGACY_OPEN_API_TOKEN:token,LEGACY_OPEN_API_TOKEN_EXPIRES_AT:String(now)},{LEGACY_OPEN_API_TOKEN:token,LEGACY_OPEN_API_TOKEN_EXPIRES_AT:String(now+600000),EXISTING_OPEN_API_TOKEN:token,EXISTING_OPEN_API_TOKEN_EXPIRES_AT:expiry}])assert.throws(()=>selectExistingOpenApiToken(bad,now));
console.log("PASS: existing Open API token sources only; no Booking Engine fallback or token generation");
