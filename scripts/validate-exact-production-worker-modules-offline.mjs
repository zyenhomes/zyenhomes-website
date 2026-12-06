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
 const run=reference=>inspectExactProductionArtifact({account,token,reference,transport:async(url,options)=>{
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
