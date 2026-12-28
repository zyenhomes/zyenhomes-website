import assert from "node:assert/strict";
import {DatabaseSync} from "node:sqlite";
import {readFileSync} from "node:fs";
import {registerV2,planV2Release,ASSERT_ONE} from "./v2-registration-adapter.mjs";
import {COMPARISON_EVIDENCE as e,V2_KEY,V2_REQUEST} from "./prepare-v2-quote-registration.mjs";
import {TEST_BOOKING as b} from "./controlled-guesty-quote.mjs";
import {DB,BASELINE_VERSION} from "./nonblocking-upload-preflight.mjs";
import {DISABLED_ACTIVE} from "./controlled-activation-release-plan.mjs";
const now=Date.parse(e.expiresAt)-600000,guest={email:"test@example.com",phone:"+14165550123"},tag={ref:e.tag,object:{sha:e.sourceCommit,type:"commit"}};
const raw={_id:e.quoteId,accountId:b.accountId,unitTypeId:b.listingId,checkInDateLocalized:b.checkIn,checkOutDateLocalized:b.checkOut,guestsCount:b.guests,createdAt:new Date(now-1000).toISOString(),expiresAt:e.expiresAt,rates:{ratePlans:[{ratePlan:{_id:"mock-plan",money:{currency:"CAD",invoiceItems:[{amount:1661.4}]}}}]}};
const sql=new DatabaseSync(":memory:");
sql.exec(readFileSync(new URL("../cloudflare/isolated-migrations/0001_controlled_quote_attempt.sql",import.meta.url),"utf8"));
sql.exec("CREATE TABLE booking_requests(request_id TEXT PRIMARY KEY,property_id TEXT,guest_name TEXT,guest_email TEXT,guest_phone TEXT,check_in TEXT,check_out TEXT,guests INTEGER,message TEXT,quote_total_cents INTEGER,quote_currency TEXT,request_status TEXT,guesty_sync_status TEXT,marketing_consent INTEGER,guesty_quote_id TEXT,guesty_reference TEXT,guesty_sync_claim_token TEXT,guesty_sync_attempt_count INTEGER DEFAULT 0);CREATE TABLE guesty_inquiry_sync_attempts(request_id TEXT,attempt_id TEXT);");
sql.exec("INSERT INTO booking_requests(request_id) VALUES('old-v1');");
function binding(fail=false){return {prepare(query){ // deterministic offline clock for SQL expiry predicates
 const stmt=sql.prepare(query.replaceAll("julianday('now')","julianday('2026-12-01T15:00:00Z')"));
 const item={args:[],bind(...args){this.args=args;return this},first(){return stmt.get(...this.args)},all(){return {results:stmt.all(...this.args)}},run(){return {success:true,results:stmt.all(...this.args)}}};return item;
 },async batch(items){sql.exec("BEGIN IMMEDIATE");try{const results=items.map((x,i)=>{if(fail&&i===2)throw Error("simulated insert failure");return x.run()});sql.exec("COMMIT");return results}catch(e){sql.exec("ROLLBACK");throw e}}};}
const input={verified:{raw,ratePlanId:"mock-plan",writeAuthorized:false},tag,guest,metadata:{uuid:DB,name:"zyenhomes-booking-test"},authorization:{approved:true,requestId:V2_REQUEST,quoteId:e.quoteId,databaseId:DB},clock:()=>now};
await assert.rejects(()=>registerV2({...input,db:binding(true)}));assert.equal(sql.prepare("SELECT count(*) n FROM controlled_quote_attempts").get().n,0);
const race=await Promise.allSettled([registerV2({...input,db:binding()}),registerV2({...input,db:binding()})]);assert.equal(race.filter(x=>x.status==="fulfilled").length,1);assert.equal(sql.prepare("SELECT count(*) n FROM controlled_quote_attempts").get().n,1);assert.equal(sql.prepare("SELECT count(*) n FROM booking_requests").get().n,2);
const verifiedReadback=race.find(x=>x.status==="fulfilled").value;
const release={verifiedReadback,start:new Date(now+60000).toISOString(),cutoff:new Date(now+300000).toISOString(),sourceCommit:"a".repeat(40),activeVersion:DISABLED_ACTIVE,recoveryVersion:BASELINE_VERSION,now};assert.equal(planV2Release(release).deployAuthorized,false);assert.throws(()=>planV2Release({...release,activeVersion:"wrong"}));assert.throws(()=>planV2Release({...release,cutoff:new Date(Date.parse(e.expiresAt)+1).toISOString()}));assert.throws(()=>planV2Release({...release,verifiedReadback:{...verifiedReadback,requestId:"old-v1"}}));sql.close();
console.log("PASS: SQLite transactional rollback, duplicate registration, V1 preservation, V2 release bounds and recovery pin");
