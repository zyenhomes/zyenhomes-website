import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import worker from "../cloudflare/worker.js";
import {readWebsiteInquiryQuote} from "./read-website-inquiry-quote-readonly.mjs";
import {verifyWebsiteInquiryQuote} from "../cloudflare/booking-request-quote-provenance.js";
import {createBookingRequestTransport} from "../booking-request-transport.mjs";

const database=new DatabaseSync(":memory:");
for(const migration of [
 "0001_booking_requests","0003_booking_request_guesty_quote_id",
 "0005_booking_request_idempotency","0006_booking_request_quote_claims","0007_booking_request_deliveries","0007_booking_request_deliveries","0008_booking_request_quote_provenance"
])database.exec(readFileSync("cloudflare/migrations/"+migration+".sql","utf8"));
database.exec("PRAGMA foreign_keys=ON");
const db={async batch(statements){
 database.exec("BEGIN");
 try {
  for(const statement of statements) await statement.run();
  database.exec("COMMIT");
 } catch(error) {
  database.exec("ROLLBACK");
  throw error;
 }
},prepare(sql){
 const statement=database.prepare(sql);
 return {first:async()=>statement.get(),bind(...values){
  return {first:async()=>statement.get(...values),run:async()=>statement.run(...values)};
 }};
}};
const env={BOOKING_REQUESTS_ENABLED:"true",BOOKING_DB:db,
 BOOKING_RATE_LIMITER:{limit:async()=>({success:true})},
 GUESTY_TOKEN_KV:{get:async()=>({accessToken:"fixture",expiresAt:Date.now()+3600000})}};
const day=offset=>new Date(Date.now()+offset*86400000).toISOString().slice(0,10);
const draft={propertyId:"109-plater",name:"Fixture Guest",email:"fixture@example.com",phone:"5550100000",
 checkIn:day(2),checkOut:day(4),guests:6,marketingConsent:false,requestKey:"fixture_booking_claim_123456"};
const request=(body=draft,bindings=env)=>worker.fetch(new Request("https://fixture.test/api/public/booking-request",{
 method:"POST",headers:{Origin:"https://zyenhomes.com","CF-Connecting-IP":"192.0.2.1","Content-Type":"application/json"},
 body:JSON.stringify(body)
}),bindings);

const expiresAt=new Date(Date.now()+3600000).toISOString();
let quotes=0;
const entered=Promise.withResolvers(),release=Promise.withResolvers();
const originalFetch=globalThis.fetch;
globalThis.fetch=async(url,options)=>{
 assert.equal(url,"https://booking.guesty.com/api/reservations/quotes");
 assert.equal(options.method,"POST");
 assert.equal(options.headers.Authorization,"Bearer fixture");
 quotes++;
 if(quotes===1||quotes===3){
  if(quotes===1){entered.resolve();await release.promise;}
  return Response.json({_id:"b".repeat(24),expiresAt,rates:{ratePlans:[{ratePlan:{id:"default-rateplan-id",money:{hostPayout:100,currency:"CAD"}}}]}});
 }
 throw Error("fixture simulates uncertain quote transport");
};
try{
 assert.equal((await request(draft,{...env,BOOKING_REQUESTS_ENABLED:"false"})).status,503);
 assert.equal(quotes,0);
 const first=request();
 assert.equal(await Promise.race([entered.promise.then(()=>true),first.then(()=>false)]),true,
  "winning request must reach the fixture quote");
 const duplicate=await request();
 assert.equal(duplicate.status,202);
 const pending=await duplicate.json();
 assert.equal(pending.status,"pending_review");
 assert.ok(pending.requestId);
 assert.equal((await request({...draft,guests:7})).status,409);
 assert.equal(quotes,1);
 release.resolve();
 const saved=await first;
 assert.equal(saved.status,201);
 assert.equal((await saved.json()).requestId,pending.requestId);
 const repeated=await request();
 assert.equal(repeated.status,200);
 assert.equal((await repeated.json()).requestId,pending.requestId);
 assert.equal(quotes,1);
 assert.equal(database.prepare("SELECT count(*) AS n FROM booking_requests").get().n,1);

 const record=database.prepare("SELECT * FROM booking_requests WHERE request_id=?").get(pending.requestId);
 assert.equal(record.guesty_quote_rate_plan_id,"default-rateplan-id");
 assert.equal(record.guesty_quote_expires_at,expiresAt);
 const accountId="c".repeat(24);
 const listing="69140412df75040043bc8c0d";
 const quote={_id:"b".repeat(24),accountId,unitTypeId:listing,status:"valid",expiresAt,
  checkInDateLocalized:draft.checkIn,checkOutDateLocalized:draft.checkOut,guestsCount:6,
  rates:{ratePlans:[{ratePlan:{id:"default-rateplan-id",money:{hostPayout:100,currency:"CAD"}}}]}};
 assert.deepEqual(verifyWebsiteInquiryQuote({record,quote,accountId}),{verified:true,quoteId:quote._id,
  ratePlanId:"default-rateplan-id",listingId:listing,expiresAt});
 for(const changed of [
  {...quote,status:undefined},{...quote,accountId:"d".repeat(24)},{...quote,guestsCount:7},
  {...quote,rates:{ratePlans:[{ratePlan:{id:"default-rateplan-id",money:{hostPayout:101,currency:"CAD"}}}]}},
  {...quote,rates:{ratePlans:[{ratePlan:{id:"default-rateplan-id"},notApplicable:{bookingWindow:true}}]}}
 ])assert.equal(verifyWebsiteInquiryQuote({record,quote:changed,accountId}).verified,false);
 assert.equal(verifyWebsiteInquiryQuote({record:{...record,guesty_quote_rate_plan_id:null},quote,accountId}).verified,false);
 assert.equal(verifyWebsiteInquiryQuote({record,quote,accountId,now:Date.parse(expiresAt)}).verified,false);
 let reads=0;
 const opts={record,accountId,token:"mock-open-api-token",transport:async(url,options)=>{
  reads++;
  assert.equal(url,"https://open-api.guesty.com/v1/quotes/"+quote._id+
   "?includePaymentsTemplate=false&mergeAccommodationFarePriceComponents=false&applyGuestFacingMerges=false");
  assert.equal(options.method,"GET");
  assert.equal(options.redirect,"error");
  assert.equal(options.body,undefined);
  assert.equal(options.headers.Authorization,"Bearer mock-open-api-token");
  return Response.json({results:quote});
 }};
 assert.deepEqual(await readWebsiteInquiryQuote(opts),{verified:true});
 assert.equal(reads,1);
 assert.deepEqual(await readWebsiteInquiryQuote({...opts,clock:()=>Date.parse(expiresAt)}),
  {verified:false,reason:"saved_quote_provenance_unverified"});
 assert.deepEqual(await readWebsiteInquiryQuote({...opts,token:null}),
  {verified:false,reason:"quote_read_configuration_invalid"});
 assert.equal(reads,1);
 assert.deepEqual(await readWebsiteInquiryQuote({...opts,transport:async()=>new Response(null,{status:410})}),
  {verified:false,reason:"quote_read_410"});
 assert.deepEqual(await readWebsiteInquiryQuote({...opts,transport:async()=>Response.json({...quote,accountId:"d".repeat(24)})}),
  {verified:false,reason:"quote_identity_unverified",identityFailures:[{field:"account_id",issue:"mismatch"}]});
 const queued=database.prepare("SELECT request_id,channel,status FROM booking_request_deliveries ORDER BY channel").all()
  .map(row=>({...row}));
 assert.deepEqual(queued,[
  {request_id:pending.requestId,channel:"guesty_inquiry",status:"pending"},
  {request_id:pending.requestId,channel:"staff_email",status:"waiting_for_inquiry"}
 ]);
 const uncertain={...draft,requestKey:"fixture_booking_claim_654321"};
 assert.equal((await request(uncertain)).status,503);
 const transport=createBookingRequestTransport({fetchImpl:async()=>request(uncertain)});
 const unresolved=await transport(uncertain);
 assert.equal(unresolved.reason,"uncertain_manual_review");
 assert.equal(unresolved.retryAutomatically,false);
 assert.ok(unresolved.requestId);
 assert.equal(quotes,2);
 assert.equal(database.prepare("SELECT count(*) AS n FROM booking_requests").get().n,1);
 assert.equal(database.prepare("SELECT count(*) AS n FROM booking_request_deliveries").get().n,2);
 database.exec(`CREATE TRIGGER fail_staff_delivery BEFORE INSERT ON booking_request_deliveries
   WHEN NEW.channel='staff_email' BEGIN SELECT RAISE(ABORT,'fixture delivery insert failure'); END`);
 const failed={...draft,requestKey:"fixture_booking_claim_failed1"};
 assert.equal((await request(failed)).status,503);
 assert.equal(database.prepare("SELECT count(*) AS n FROM booking_requests").get().n,1);
 assert.equal(database.prepare("SELECT count(*) AS n FROM booking_request_deliveries").get().n,2);
 assert.equal((await request(failed)).status,202);
 assert.equal(quotes,3,"rollback must retain the quote claim without creating another quote");
 database.exec("DROP TRIGGER fail_staff_delivery");
 database.exec("DROP TABLE booking_request_deliveries");
 assert.equal((await request({...draft,requestKey:"fixture_delivery_schema_missing"})).status,503);
 assert.equal(quotes,3,"missing delivery schema must block before quote creation");
 const gone={...draft,requestKey:"fixture_booking_claim_987654"};
 database.exec(readFileSync("cloudflare/migrations/0007_booking_request_deliveries.sql","utf8"));
 database.exec("DROP TABLE booking_request_quote_claims");
 assert.equal((await request(gone)).status,503);
 assert.equal(quotes,3,"missing migration must block before external calls");
}finally{
 release.resolve();
 globalThis.fetch=originalFetch;
}
console.log("PASS: SQLite claim admits one quote per key, preserves saved references, and blocks uncertain replays; intake and delivery work items commit atomically");
