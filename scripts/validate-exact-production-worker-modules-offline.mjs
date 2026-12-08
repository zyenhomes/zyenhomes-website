import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {inspectExactProductionArtifact,REVIEW_VERSION} from "./inspect-exact-production-worker-modules-readonly.mjs";

const account="a".repeat(32),token="fixture-token";
const deployed=[
 {name:"entry.js",content_base64:Buffer.from("private fixture code").toString("base64")},
 {name:"data.bin",content_base64:Buffer.from([1,2,3]).toString("base64")}
];
const reference={worker:"zyenhomes-booking-api",version:REVIEW_VERSION,buildCommit:"b".repeat(40),mainModule:"entry.js",
 modules:deployed.map(module=>({name:module.name,sha256:createHash("sha256").update(Buffer.from(module.content_base64,"base64")).digest("hex")}))};
function fixture(edit=()=>{}){
 const version={id:REVIEW_VERSION,main_module:"entry.js",modules:structuredClone(deployed),
  bindings:["GUESTY_WEBHOOK_SECRET","GUESTY_OPEN_API_CLIENT_ID","GUESTY_OPEN_API_CLIENT_SECRET"].map(name=>({name,type:"secret_text",text:"fixture secret"}))};
 edit(version);
 let calls=0;
 const run=(reference,preservationOnly=false)=>inspectExactProductionArtifact({account,token,reference,preservationOnly,transport:async(url,options)=>{
  assert.equal(++calls,1);
  assert.equal(url,"https://api.cloudflare.com/client/v4/accounts/"+account+
   "/workers/workers/zyenhomes-booking-api/versions/"+REVIEW_VERSION+"?include=modules");
  assert.equal(options.method,"GET");
  assert.equal(options.redirect,"error");
  assert.equal(options.body,undefined);
  return {ok:true,json:async()=>({success:true,result:version})};
 }});
 return {run,count:()=>calls};
}
const unverified=await fixture().run();
assert.equal(unverified.parity,"unverified_no_pinned_build");
assert.equal(unverified.documentedInheritanceSourceVersion,REVIEW_VERSION);
assert.equal(unverified.secretPreservationVerified,false);
assert.equal(unverified.secretBindings.length,3);
assert.deepEqual(unverified.missingExpectedSecretBindings,[]);
const match=await fixture(v=>v.modules.reverse()).run(reference);
assert.equal(match.parity,"match");
for(const hidden of ["private fixture code","fixture secret",deployed[0].content_base64,reference.modules[0].sha256,token,account])
 assert.ok(!JSON.stringify(match).includes(hidden));
for(const change of [
 v=>{v.modules[1].content_base64="YQ=="},
 v=>{v.modules.pop()},
 v=>{v.main_module="data.bin"},
 v=>{v.modules.push({name:"extra.js",content_base64:"YQ=="})}
])assert.equal((await fixture(change).run(reference)).parity,"mismatch");
assert.deepEqual((await fixture(v=>{v.bindings[0].type="plain_text"}).run()).missingExpectedSecretBindings,["GUESTY_WEBHOOK_SECRET"]);
for(const [change,error] of [
 [v=>{v.id="latest"},/identity could not be verified/],
 [v=>{delete v.modules},/module evidence unavailable/],
 [v=>{v.modules[0].content_base64="invalid!"},/content encoding/],
 [v=>{v.modules.push(v.modules[0])},/module identity/],
 [v=>{v.main_module="missing.js"},/entry module missing/],
 [v=>{v.bindings.push(v.bindings[0])},/binding identity/]
])await assert.rejects(fixture(change).run(),error);
const invalid=fixture();
await assert.rejects(invalid.run({...reference,buildCommit:"latest"}),/Invalid pinned build reference/);
assert.equal(invalid.count(),0);
console.log("PASS: one exact-version GET, pinned module parity, missing reference handling, and secret-safe binding review");

function preservationFixture(change=()=>{}) {
 return fixture(version=>{
  version.modules.forEach(module=>{module.content_type="application/octet-stream"});
  version.compatibility_date="2026-01-01";
  version.compatibility_flags=[];
  version.bindings.push(
   ...["GUESTY_CLIENT_ID","GUESTY_CLIENT_SECRET","ZYEN_QUOTE_TEST_KEY"]
    .map(name=>({name,type:"secret_text",text:"fixture secret"})),
   {name:"BOOKING_REQUESTS_ENABLED",type:"plain_text",text:"false"},
   {name:"GUESTY_WEBHOOKS_ENABLED",type:"plain_text",text:"false"},
   {name:"BOOKING_DB",type:"d1",id:"fixture-db"},
   {name:"GUESTY_TOKEN_KV",type:"kv_namespace",namespace_id:"fixture-kv"},
   {name:"BOOKING_RATE_LIMITER",type:"ratelimit",namespace_id:1001,simple:{limit:10,period:60}}
  );
  change(version);
 });
}
assert.deepEqual(await preservationFixture().run(undefined,true),{complete:true,missing:[]});
const incomplete = await preservationFixture(version=>{
 delete version.main_module;
 delete version.modules[0].content_type;
 version.modules[1].content_base64="AB==";
 delete version.compatibility_date;
 delete version.compatibility_flags;
 version.bindings=version.bindings.filter(binding=>binding.name!=="GUESTY_WEBHOOK_SECRET");
 delete version.bindings.find(binding=>binding.name==="BOOKING_DB").id;
}).run(undefined,true);
assert.deepEqual(incomplete,{complete:false,missing:[
 "entry_module","module_bytes","module_content_types","compatibility_date","compatibility_flags",
 "binding:GUESTY_WEBHOOK_SECRET","binding_target:BOOKING_DB"
]});
const absent = await preservationFixture(version=>{
 delete version.modules;
 delete version.bindings;
}).run(undefined,true);
assert.equal(absent.complete,false);
assert.ok(absent.missing.includes("module_inventory"));
assert.ok(absent.missing.includes("binding:GUESTY_WEBHOOK_SECRET"));
await assert.rejects(preservationFixture(version=>{version.id="latest"}).run(undefined,true),
 /identity could not be verified/);
console.log("PASS: exact-version preservation preflight reports only input completeness and missing metadata");

async function flagsFixture(runtime,id=REVIEW_VERSION,expectedError) {
 let calls=0;
 const run=()=>inspectExactProductionArtifact({account,token,compatibilityFlagsOnly:true,
  transport:async(url,options)=>{
   assert.equal(++calls,1);
   assert.equal(url,"https://api.cloudflare.com/client/v4/accounts/"+account+
    "/workers/scripts/zyenhomes-booking-api/versions/"+REVIEW_VERSION);
   assert.equal(options.method,"GET");
   assert.equal(options.redirect,"error");
   assert.equal(options.body,undefined);
   return {ok:true,json:async()=>({success:true,result:{id,resources:{script_runtime:runtime,
    get bindings(){throw Error("Binding values must remain unread");}}}})};
  }});
 if(expectedError)await assert.rejects(run,expectedError);
 else {
  const result=await run();
  assert.equal(calls,1);
  return result;
 }
 assert.equal(calls,1);
}
const date="2026-01-01";
for(const [fields,explicitFlags] of [
 [{},[]],
 [{compatibility_flags:[]},[]],
 [{compatibility_flags:["nodejs_compat","no_global_navigator"]},["nodejs_compat","no_global_navigator"]]
])assert.deepEqual(await flagsFixture({compatibility_date:date,...fields}),
 {verified:true,compatibilityDate:date,explicitFlags});
for(const value of [null,"nodejs_compat",[42],["bad flag"],["nodejs_compat","nodejs_compat"]]){
 assert.deepEqual(await flagsFixture({compatibility_date:date,compatibility_flags:value}),
  {verified:false,reason:"compatibility_flags_invalid"});
}
assert.deepEqual(await flagsFixture(undefined),{verified:false,reason:"runtime_date_unavailable"});
assert.deepEqual(await flagsFixture({compatibility_date:"2026-02-30"}),{verified:false,reason:"runtime_date_invalid"});
await flagsFixture({compatibility_date:date},"latest",/identity could not be verified/);
console.log("PASS: exact-version flags distinguish explicit, omitted and malformed metadata");
