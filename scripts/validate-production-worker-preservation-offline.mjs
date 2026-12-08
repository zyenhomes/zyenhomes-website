import assert from "node:assert/strict";
import {REVIEW_VERSION} from "./inspect-exact-production-worker-modules-readonly.mjs";

import {planProductionWorkerPreservation, PRESERVATION_BINDING_TYPES as bindingTypes,
  REVIEW_COMPATIBILITY_DATE} from "./plan-production-worker-preservation.mjs";

import {dryRunProductionWorkerPreservation} from "./dry-run-production-worker-preservation.mjs";

const runtimeEvidence = {version: REVIEW_VERSION, compatibilityDate: REVIEW_COMPATIBILITY_DATE, explicitFlags: []};
const rehearse = version => planProductionWorkerPreservation(version, runtimeEvidence);

const fixture = {
  id: REVIEW_VERSION,
  main_module: "entry.js",
  compatibility_date: REVIEW_COMPATIBILITY_DATE,
  modules: [
    {name: "entry.js", content_type: "application/javascript+module",
      content_base64: Buffer.from("export default {};\r\n").toString("base64")},
    {name: "data.bin", content_type: "application/octet-stream",
      content_base64: Buffer.from([0, 128, 255]).toString("base64")}
  ],
  bindings: [...bindingTypes].map(([name, type]) => type !== "plain_text" ?
    {name, type, get text() { throw Error("secret value was accessed"); }} :
    {name, type, text: "false"})
};

const plan = rehearse(fixture);
const wire = JSON.parse(JSON.stringify(plan));
assert.deepEqual(wire.modules, fixture.modules);
assert.equal(wire.main_module, fixture.main_module);
assert.equal(wire.compatibility_date, fixture.compatibility_date);
assert.deepEqual(wire.compatibility_flags, []);
assert.throws(() => planProductionWorkerPreservation(fixture, {...runtimeEvidence, version:"latest"}), /version mismatch/);
assert.throws(() => planProductionWorkerPreservation(fixture, {...runtimeEvidence, explicitFlags:["nodejs_compat"]}), /flags mismatch/);
assert.deepEqual(wire.bindings, [
  ...[...bindingTypes].filter(([, type]) => type !== "plain_text")
    .map(([name]) => ({name, type: "inherit", version_id: REVIEW_VERSION})),
  {name: "BOOKING_REQUESTS_ENABLED", type: "plain_text", text: "false"},
  {name: "GUESTY_WEBHOOKS_ENABLED", type: "plain_text", text: "true"}
]);
for (const [input, error] of [
  [{id: "latest"}, /exact source version/],
  [{compatibility_date: undefined}, /unexpected exact-version compatibility date/],
  [{compatibility_flags: ["nodejs_compat"]}, /flags disagree/],
  [{main_module: "absent.js"}, /missing entry module/],
  [{modules: [...fixture.modules, fixture.modules[0]]}, /invalid module name/],
  [{modules: [{...fixture.modules[0], content_base64: "AB=="}]}, /invalid module bytes/],
  [{bindings: fixture.bindings.slice(1)}, /unresolved required binding/],
  [{bindings: fixture.bindings.map(binding => binding.name === "GUESTY_WEBHOOK_SECRET" ?
    {name: binding.name, type: "plain_text"} : binding)}, /unresolved required binding/],
  [{bindings: [...fixture.bindings, fixture.bindings[0]]}, /invalid binding metadata/],
  [{bindings: fixture.bindings.map(binding => binding.name === "BOOKING_REQUESTS_ENABLED" ?
    {...binding, text: "true"} : binding)}, /unexpected baseline flag/]
]) {
  assert.throws(() => rehearse({...fixture, ...input}), error);
}
console.log("PASS: fixture-only Worker module and pinned secret inheritance rehearsal");

async function dryRunFixture(change=()=>{}) {
 const account="a".repeat(32), token="fixture-token";
 const root="https://api.cloudflare.com/client/v4/accounts/"+account+"/workers";
 const script="/scripts/zyenhomes-booking-api";
 const suffix="/versions/"+REVIEW_VERSION;
 const deployment={id:"fixture-deployment",created_on:"2026-12-08T12:00:00Z",
  versions:[{version_id:REVIEW_VERSION,percentage:100}]};
 const responses=[
  [script+"/deployments",{deployments:[structuredClone(deployment)]}],
  [script+suffix,{id:REVIEW_VERSION,resources:{script_runtime:{compatibility_date:REVIEW_COMPATIBILITY_DATE}}}],
  ["/workers/zyenhomes-booking-api"+suffix+"?include=modules",{...fixture,bindings:fixture.bindings.map(binding=>{
   if(binding.name==="BOOKING_DB")return {...Object.fromEntries([["name",binding.name],["type",binding.type]]),id:"fixture-db"};
   if(binding.name==="GUESTY_TOKEN_KV")return {name:binding.name,type:binding.type,namespace_id:"fixture-kv"};
   if(binding.name==="BOOKING_RATE_LIMITER")return {name:binding.name,type:binding.type,namespace_id:1001,simple:{limit:10,period:60}};
   return binding;
  })}],
  [script+"/deployments",{deployments:[structuredClone(deployment)]}]
 ];
 change(responses);
 let calls=0;
 const run=()=>dryRunProductionWorkerPreservation({account,token,transport:async(url,options)=>{
  const [path,result]=responses[calls++];
  assert.equal(url,root+path);
  assert.equal(options.method,"GET");
  assert.equal(options.redirect,"error");
  assert.equal(options.body,undefined);
  return {ok:true,json:async()=>({success:true,result})};
 }});
 return {run,count:()=>calls};
}

const confirmed=await dryRunFixture();
assert.deepEqual(await confirmed.run(),{activeVersionVerified:true,moduleBytesPreserved:true,
 runtimeSettingsPreserved:true,bindingReferencesPinned:true,webhookFlagOnly:true});
assert.equal(confirmed.count(),4);
for(const [change,error,calls] of [
 [r=>{r[0][1].deployments[0].versions[0].percentage=50},/traffic changed/,1],
 [r=>{r[1][1].id="latest"},/runtime version changed/,2],
 [r=>{r[1][1].resources.script_runtime.compatibility_flags=["nodejs_compat"]},/flags mismatch/,3],
 [r=>{r[2][1].id="latest"},/module version changed/,3],
 [r=>{r[2][1].bindings=r[2][1].bindings.filter(b=>b.name!=="GUESTY_WEBHOOK_SECRET")},/inputs incomplete/,3],
 [r=>{r[2][1].bindings=r[2][1].bindings.map(b=>b.name==="GUESTY_WEBHOOKS_ENABLED"?{...b,text:"true"}:b)},/baseline flag/,3],
 [r=>{r[3][1].deployments[0].id="fixture-new-deployment"},/changed during dry run/,4]
]){
 const blocked=await dryRunFixture(change);
 await assert.rejects(blocked.run(),error);
 assert.equal(blocked.count(),calls);
}
console.log("PASS: GET-only preservation plan, sanitized output, and fail-closed baseline checks");
