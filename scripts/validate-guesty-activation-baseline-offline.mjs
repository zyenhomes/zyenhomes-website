import assert from "node:assert/strict";
import {inspectProductionBaseline} from "./preflight-guesty-activation-baseline-readonly.mjs";

const account="a".repeat(32),token="fixture-token";
const expected="f7f21644-8fae-43ea-afef-38efaf3cd6ba",other="1".repeat(8)+"-1111-1111-1111-"+"1".repeat(12);
const id="2".repeat(8)+"-2222-2222-2222-"+"2".repeat(12);
const bindings=[
 {name:"GUESTY_WEBHOOK_SECRET",type:"secret_text",text:"fixture-secret"},
 {name:"BOOKING_DB",type:"d1",id:"6669a8ef-2b3b-41d0-ad24-4e881873bd2e"},
 {name:"GUESTY_TOKEN_KV",type:"kv_namespace",namespace_id:"f8be7cfd423f45ef90f9dccc1f4d232a"},
 {name:"BOOKING_RATE_LIMITER",type:"ratelimit",namespace_id:"1001",simple:{limit:10,period:60}},
 {name:"BOOKING_REQUESTS_ENABLED",type:"plain_text",text:"false"},
 {name:"GUESTY_WEBHOOKS_ENABLED",type:"plain_text",text:"false"}
];

function fixture(){
 const v={id:expected,resources:{bindings:structuredClone(bindings),script:{etag:"fixture-etag"},
  script_runtime:{compatibility_date:"2026-10-24",compatibility_flags:[]}}};
 const deployment={id,created_on:"2026-11-01T01:00:00.000Z",versions:[{version_id:expected,percentage:100}]};
 const before=structuredClone(deployment),after=structuredClone(deployment);
 const calls=[];
 const transport=async(url,options)=>{
  const prefix="https://api.cloudflare.com/client/v4/accounts/"+account+"/workers/scripts/zyenhomes-booking-api";
  assert.ok(url.startsWith(prefix));
  assert.equal(options.method,"GET");
  assert.equal(options.redirect,"error");
  assert.equal(options.headers.Authorization,"Bearer "+token);
  assert.equal(options.body,undefined);
  const path=url.slice(prefix.length);
  calls.push(path);
  assert.ok(path==="/deployments"||path==="/versions/"+expected);
  const result=path==="/deployments"?{deployments:[calls.length===1?before:after]}:v;
  return {ok:true,json:async()=>({success:true,result})};
 };
 return {before,after,v,calls,run:()=>inspectProductionBaseline({account,token,expected,transport})};
}

const good=fixture(), evidence=await good.run();
assert.equal(evidence.activeVersion,expected);
assert.equal(evidence.proposedRollbackVersion,expected);
assert.equal(evidence.trafficPercent,100);
assert.deepEqual(good.calls,["/deployments","/versions/"+expected,"/deployments"]);
assert.ok(Object.values(evidence.targets).every(value=>value==="match"));
assert.match(evidence.scriptEtagDigest,/^[a-f0-9]{64}$/);
assert.equal(evidence.rollbackExecuted,false);
assert.equal(evidence.secretValuesVerified,false);
for(const privateValue of ["fixture-secret","fixture-etag",token,account,bindings[1].id,bindings[2].namespace_id])
 assert.ok(!JSON.stringify(evidence).includes(privateValue));

for(const [change,error] of [
 [f=>{f.before.versions[0].version_id=other},/traffic differs/],
 [f=>{f.before.versions[0].percentage=75},/traffic differs/],
 [f=>{f.after.id=other},/deployment changed/],
 [f=>{f.v.id=other},/rollback version metadata unavailable/],
 [f=>{f.v.resources.bindings[1].database_id=other},/binding target mismatch/],
 [f=>{f.v.resources.bindings[3].simple.period=30},/binding target mismatch/],
 [f=>{f.v.resources.bindings[0].type="plain_text"},/binding type/],
 [f=>{f.v.resources.bindings[4].text="true"},/flag is not disabled/],
 [f=>{f.v.resources.bindings.push(f.v.resources.bindings[0])},/Duplicate/]
]){
 const f=fixture();change(f);await assert.rejects(f.run,error);
}
const opaque=fixture();
delete opaque.v.resources.bindings[3].simple;
delete opaque.v.resources.script.etag;
const opaqueEvidence=await opaque.run();
assert.equal(opaqueEvidence.targets.ratePeriod,"unavailable");
assert.equal(opaqueEvidence.scriptEtagDigest,null);
console.log("PASS: GET-only exact active and rollback metadata, stable traffic, disabled flags, target drift and secret-safe output");
