import assert from "node:assert/strict";
import {authenticateAndRead,authorizeFreshDiagnostic} from "./authenticate-and-read-existing-quote.mjs";
import {APPROVED_QUOTE as a} from "./controlled-booking-identity.mjs";
import {TEST_BOOKING as b} from "./controlled-guesty-quote.mjs";
const now=Date.parse(a.expiresAt)-600000,head="a".repeat(40),iso=t=>new Date(t).toISOString();
const env={GITHUB_SHA:head,GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_REF:"refs/heads/fast-track/nonblocking-inquiry",GITHUB_RUN_ATTEMPT:"1",APPROVAL:"AUTH_ONCE_READ_EXISTING_QUOTE "+head+" "+a.quoteId,GUESTY_OPEN_API_CLIENT_ID:"mock-id",GUESTY_OPEN_API_CLIENT_SECRET:"mock-secret"};
const quote={_id:a.quoteId,accountId:b.accountId,unitTypeId:b.listingId,checkInDateLocalized:b.checkIn,checkOutDateLocalized:b.checkOut,guestsCount:b.guests,status:"valid",createdAt:iso(now-1000),expiresAt:a.expiresAt,rates:{ratePlans:[{ratePlan:{_id:a.ratePlanId,money:{currency:"CAD",invoiceItems:[{amount:1661.4}]}}}]}};
let calls=[];
const input={env,head,clock:()=>now,report:()=>{},transport:async(url,o)=>{calls.push(o.method);assert.equal(o.redirect,"error");return o.method==="POST"?{ok:true,json:async()=>({access_token:"mock-token",expires_in:3600})}:{ok:true,json:async()=>quote};}};
const result=await authenticateAndRead(input);assert.deepEqual(calls,["POST","GET"]);assert.equal(result.totalCents,166140);assert.equal(result.oauthRequests,1);
for(const status of [401,403,429,503]){calls=[];await assert.rejects(()=>authenticateAndRead({...input,transport:async(url,o)=>{calls.push(o.method);return {ok:false,status}}}),/quote_auth_/);assert.deepEqual(calls,["POST"]);}
calls=[];await assert.rejects(()=>authenticateAndRead({...input,env:{...env,GITHUB_RUN_ATTEMPT:"2"}}));assert.equal(calls.length,0);
assert.throws(()=>authorizeFreshDiagnostic(env,head,Date.parse(a.expiresAt)));
console.log("PASS: one OAuth request, one GET, no retry, exact quote, expired or unauthorized runs blocked");

const {readFileSync}=await import("node:fs");
const workflow=readFileSync(new URL("../.github/workflows/create-isolated-flag-version.yml",import.meta.url),"utf8");
assert.match(workflow,/authenticate_read_existing_quote_once:\s*#[^\n]*\n\s*if: \$\{\{ false \}\}/);
for(const job of ["combined_controlled_inquiry","upload_restricted_activation_version","upload_next_window","execute_controlled_inquiry"])assert.match(workflow,new RegExp(job+":\\s*#[^\\n]*\\n\\s*if: \\$\\{\\{ false \\}\\}"));
