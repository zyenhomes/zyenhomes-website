import assert from "node:assert/strict";
import {quoteReadUrl,authFailure,retrieveControlledQuote,parseRetrievedQuote,inspectRetrievedQuote} from "../cloudflare/guesty-controlled-quote-read.js";
import {APPROVED_QUOTE as a} from "./controlled-booking-identity.mjs";
import {TEST_BOOKING as b} from "./controlled-guesty-quote.mjs";
const now=Date.parse(a.expiresAt)-600000;
const q={_id:a.quoteId,accountId:b.accountId,unitTypeId:b.listingId,checkInDateLocalized:b.checkIn,checkOutDateLocalized:b.checkOut,guestsCount:b.guests,status:"valid",createdAt:new Date(now-1000).toISOString(),expiresAt:a.expiresAt,rates:{ratePlans:[{ratePlan:{_id:a.ratePlanId,money:{currency:"CAD",invoiceItems:[{amount:1661.4}]}}}]}};
assert.deepEqual(parseRetrievedQuote(q,{id:a.quoteId,account:b.accountId,now}),q);
assert.deepEqual(parseRetrievedQuote({results:q},{id:a.quoteId,account:b.accountId,now}),q);
for(const [raw,code] of [[{results:[q]},"shape"],[{...q,accountId:"wrong"},"identity_account"],[{...q,expiresAt:new Date(now).toISOString()},"expiry"],[{...q,rates:null},"invoice"]])assert.throws(()=>parseRetrievedQuote(raw,{id:a.quoteId,account:b.accountId,now}),new RegExp("quote_read_"+code+"_invalid"));
assert.equal(authFailure({reason:"authentication_rejected",status:429}),"quote_auth_429");
assert.equal(authFailure({reason:"transport_error"}),"quote_auth_transport");
let calls=0;
const input={id:a.quoteId,account:b.accountId,getToken:async()=>"mock",clock:()=>now};
for(const status of [400,401,403,404,410,429,503]){calls=0;await assert.rejects(()=>retrieveControlledQuote({...input,transport:async(url,opts)=>{calls++;assert.equal(url,quoteReadUrl(a.quoteId));assert.equal(opts.method,"GET");return {ok:false,status};}}),new RegExp("quote_read_"+(status===503?"5xx":status)));assert.equal(calls,1);}
calls=0;await assert.rejects(()=>retrieveControlledQuote({...input,getToken:async()=>{throw Error("quote_auth_429")},transport:async()=>{calls++;}}),/quote_auth_429/);assert.equal(calls,0);
assert.deepEqual(await retrieveControlledQuote({...input,transport:async()=>({ok:true,json:async()=>q})}),q);
console.log("PASS: exact quote read contract, response validation, auth and HTTP diagnostics; no live calls");

for(const [key,value,field] of [["_id","wrong","id"],["accountId",undefined,"account"],["unitTypeId","wrong","listing"],["checkInDateLocalized","wrong","check_in"],["checkOutDateLocalized","wrong","check_out"],["guestsCount","6","guests"]])assert.throws(()=>parseRetrievedQuote({...q,[key]:value},{id:a.quoteId,account:b.accountId,now}),{message:"quote_read_identity_"+field+"_invalid"});
console.log("PASS: field-specific diagnostics without raw values or relaxed validation");

const {status:discarded,...missingStatus}=q;
for(const [raw,code] of [[missingStatus,"missing"],[{...q,status:"expired"},"expired"],[{...q,status:null},"malformed"],[{...q,status:undefined},"malformed"],[{...q,status:0},"malformed"],[{...q,status:{}},"malformed"],[{...q,status:""},"malformed"],[{...q,status:" "},"malformed"],[{...q,status:"VALID"},"unknown"],[{...q,status:"valid "},"unknown"],[{...q,status:"unexpected-sensitive-value"},"unknown"]]){
 assert.throws(()=>parseRetrievedQuote(raw,{id:a.quoteId,account:b.accountId,now}),{message:"quote_read_status_"+code});
 calls=0;await assert.rejects(()=>retrieveControlledQuote({...input,transport:async()=>{calls++;return {ok:true,json:async()=>raw}}}),{message:"quote_read_status_"+code});assert.equal(calls,1);
}
console.log("PASS: explicit valid status required; missing, expired, malformed and unknown rejected without raw values");

const report=inspectRetrievedQuote({...q,status:"unknown-private-value"},{id:a.quoteId,account:b.accountId,now,expected:a});
assert.equal(report.status,"quote_read_status_unknown");assert.equal(report.expectedTotalMatches,true);assert.equal(report.writeAuthorized,false);assert.ok(!JSON.stringify(report).includes("unknown-private-value"));assert.ok(!JSON.stringify(report).includes(a.quoteId));
const multiple=inspectRetrievedQuote({...q,status:null,guestsCount:7,checkInDateLocalized:"wrong"},{id:a.quoteId,account:b.accountId,now,expected:a});assert.equal(multiple.checks.guests,false);assert.equal(multiple.checks.checkIn,false);assert.equal(multiple.writeAuthorized,false);
assert.equal(inspectRetrievedQuote(null).shapeValid,false);
assert.throws(()=>parseRetrievedQuote({...q,createdAt:a.expiresAt},{id:a.quoteId,account:b.accountId,now}),{message:"quote_read_expiry_invalid"});
let observed;await assert.rejects(()=>retrieveControlledQuote({...input,onDiagnostic:(raw,ctx)=>{observed=inspectRetrievedQuote(raw,{...ctx,expected:a})},transport:async()=>({ok:true,json:async()=>({...q,status:"expired"})})}),{message:"quote_read_status_expired"});assert.equal(observed.expectedTotalMatches,true);assert.equal(observed.writeAuthorized,false);
console.log("PASS: consolidated sanitized diagnostic never authorizes writes");

// Observed Guesty GET contract: omission only, exact trusted creation identity and HTTP 200.
const ctx={id:a.quoteId,account:b.accountId,now,expected:a,httpStatus:200};
assert.deepEqual(parseRetrievedQuote(missingStatus,ctx),q);
assert.equal(Object.hasOwn(missingStatus,"status"),false);
assert.deepEqual(await retrieveControlledQuote({...input,expected:a,transport:async()=>({ok:true,status:200,json:async()=>missingStatus})}),q);
for(const patch of [{expected:undefined},{httpStatus:201},{httpStatus:undefined}])assert.throws(()=>parseRetrievedQuote(missingStatus,{...ctx,...patch}),{message:"quote_read_status_missing"});
for(const patch of [{quoteId:"wrong"},{ratePlanId:"wrong"},{totalCents:166141},{currency:"USD"},{expiresAt:new Date(now+1000).toISOString()}])assert.throws(()=>parseRetrievedQuote(missingStatus,{...ctx,expected:{...a,...patch}}));
for(const status of ["expired",null,undefined,"unknown","VALID"])assert.throws(()=>parseRetrievedQuote({...q,status},ctx));
for(const patch of [{accountId:"wrong"},{unitTypeId:"wrong"},{guestsCount:7},{checkInDateLocalized:"wrong"},{checkOutDateLocalized:"wrong"},{expiresAt:new Date(now).toISOString()},{rates:null}])assert.throws(()=>parseRetrievedQuote({...missingStatus,...patch},ctx));
await assert.rejects(()=>retrieveControlledQuote({...input,expected:a,transport:async()=>({ok:false,status:410,json:async()=>missingStatus})}),{message:"quote_read_410"});
console.log("PASS: omitted GET status normalized only with exact verified creation provenance; all other statuses and mismatches blocked");
