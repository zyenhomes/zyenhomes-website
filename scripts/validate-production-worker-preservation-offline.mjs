import assert from "node:assert/strict";
import {REVIEW_VERSION} from "./inspect-exact-production-worker-modules-readonly.mjs";

import {planProductionWorkerPreservation, PRESERVATION_BINDING_TYPES as bindingTypes,
  REVIEW_COMPATIBILITY_DATE} from "./plan-production-worker-preservation.mjs";

import {CANDIDATE_VERSION,transitionProductionWorker} from "./transition-production-worker-preservation.mjs";
import {uploadProductionPreservation} from "./upload-production-worker-preservation.mjs";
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

async function dryRunFixture(change=()=>{}, upload=false) {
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
   if(binding.name==="BOOKING_DB")return {name:binding.name,type:binding.type,id:"fixture-db"};
   if(binding.name==="GUESTY_TOKEN_KV")return {name:binding.name,type:binding.type,namespace_id:"fixture-kv"};
   if(binding.name==="BOOKING_RATE_LIMITER")return {name:binding.name,type:binding.type,namespace_id:1001,simple:{limit:10,period:60}};
   return binding;
  })}],
  [script+"/deployments",{deployments:[structuredClone(deployment)]}]
 ];
 const candidateId="11111111-1111-4111-8111-111111111111";
 const versionPath="/workers/zyenhomes-booking-api/versions";
 const sha="a".repeat(40);
 const approval="UPLOAD_ONE_UNDEPLOYED_WORKER "+sha+" "+REVIEW_VERSION;
 if(upload){
  const source=responses[2][1];
  responses.push(
   [versionPath,{id:candidateId},"POST"],
   [script+"/versions/"+candidateId,{...responses[1][1],id:candidateId}],
   [versionPath+"/"+candidateId+"?include=modules",{...source,id:candidateId,
    bindings:source.bindings.map(binding=>binding.name==="GUESTY_WEBHOOKS_ENABLED"?
     {...binding,text:"true"}:binding)}],
   [script+"/deployments",{deployments:[structuredClone(deployment)]}]
  );
 }
 change(responses);
 let calls=0,posts=0;
 const transport=async(url,options)=>{
  const [path,result,method="GET"]=responses[calls++];
  assert.equal(url,root+path);
  assert.equal(options.method,method);
  assert.equal(options.redirect,"error");
  if(method==="POST"){
   assert.equal(++posts,1);
   const sent=JSON.parse(options.body);
   assert.deepEqual(sent.modules,fixture.modules);
   assert.deepEqual(sent.compatibility_flags,[]);
   assert.equal(sent.compatibility_date,REVIEW_COMPATIBILITY_DATE);
   assert.equal(sent.annotations["workers/message"],"Preservation candidate "+sha);
   assert.deepEqual(sent.bindings,wire.bindings);
  }else assert.equal(options.body,undefined);
  return result===null?{ok:false}:{ok:true,json:async()=>({success:true,result})};
 };
 const run=(approved=approval)=>upload?
  uploadProductionPreservation({account,token,transport,sha,approval:approved}):
  dryRunProductionWorkerPreservation({account,token,transport});
 return {run,count:()=>calls,posts:()=>posts,candidateId};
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

const uploaded=await dryRunFixture(()=>{},true);
assert.deepEqual(await uploaded.run(),{candidateId:uploaded.candidateId,activeTrafficUnchanged:true,
 moduleBytesMatch:true,runtimeSettingsMatch:true,visibleBindingsMatch:true,webhookFlagOnly:true,secretValuesCompared:false});
assert.equal(uploaded.count(),8);
assert.equal(uploaded.posts(),1);
const denied=await dryRunFixture(()=>{},true);
await assert.rejects(()=>denied.run("wrong approval"),/exact upload approval required/);
assert.equal(denied.count(),0);
for(const [change,error,calls,posts] of [
 [r=>{r[3][1].deployments[0].id="changed"},/changed before upload/,4,0],
 [r=>{r[4][1]=null},/candidate_upload_unconfirmed/,5,1],
 [r=>{r[5][1].resources={script_runtime:{compatibility_date:REVIEW_COMPATIBILITY_DATE,
  compatibility_flags:["nodejs_compat"]}}},/candidate_verification_incomplete/,6,1],
 [r=>{r[6][1].modules=[{...r[6][1].modules[0],content_base64:"YQ=="}]},/candidate_verification_incomplete/,7,1],
 [r=>{r[6][1].bindings=r[6][1].bindings.map(b=>b.name==="BOOKING_DB"?{...b,id:"different"}:b)},
  /candidate_verification_incomplete/,7,1],
 [r=>{r[6][1].bindings=r[6][1].bindings.map(b=>b.name==="BOOKING_REQUESTS_ENABLED"?{...b,text:"true"}:b)},
  /candidate_verification_incomplete/,7,1],
 [r=>{r[7][1].deployments[0].id="changed"},/candidate_verification_incomplete/,8,1]
]){
 const blocked=await dryRunFixture(change,true);
 await assert.rejects(()=>blocked.run(),error);
 assert.equal(blocked.count(),calls);
 assert.equal(blocked.posts(),posts);
}
console.log("PASS: one version-only upload, exact read-back, unchanged active traffic, and no automatic retries");

async function transitionFixture(action,failAt){
 const initial=action==="promote"?REVIEW_VERSION:CANDIDATE_VERSION;
 const target=action==="promote"?CANDIDATE_VERSION:REVIEW_VERSION;
 const sha="a".repeat(40);
 const key=action==="promote"?"PROMOTE_REVIEWED_WORKER":"ROLL_BACK_REVIEWED_WORKER";
 const approval=[key,sha,CANDIDATE_VERSION,REVIEW_VERSION].join(" ");
 const account="a".repeat(32),token="fixture-token";
 const script="/scripts/zyenhomes-booking-api";
 const prefix="/workers/zyenhomes-booking-api/versions/";
 const where=script+"/deployments";
 const listing=(id,version,percentage=100)=>({deployments:[{id,created_on:"2026-12-08T12:00:00Z",
  versions:[{version_id:version,percentage}]}]});
 let baseline;
 await dryRunFixture(responses=>{baseline=responses[2][1]});
 const candidate={...baseline,id:CANDIDATE_VERSION,bindings:baseline.bindings.map(binding=>
  binding.name==="GUESTY_WEBHOOKS_ENABLED"?{...binding,text:"true"}:binding)};
 const versionReads=(id,modules)=>[
  [script+"/versions/"+id,{id,resources:{script_runtime:{compatibility_date:REVIEW_COMPATIBILITY_DATE}}}],
  [prefix+id+"?include=modules",modules]
 ];
 const queue=[
  [where,listing("before",initial,failAt==="split"?90:100)],
  ...versionReads(REVIEW_VERSION,baseline),
  ...versionReads(CANDIDATE_VERSION,failAt==="candidate"?{...candidate,modules:[]}:candidate),
  [where,listing(failAt==="race"?"changed":"before",initial)],
  [where,failAt==="post"?null:{id:"after"},"POST"],
  [where,listing("after",failAt==="wrong-after"?initial:target)],
  ...(action==="promote"?versionReads(CANDIDATE_VERSION,candidate):
   [[where,listing("after",target)],...versionReads(REVIEW_VERSION,baseline)]),
  [where,listing("after",target)]
 ];
 let calls=0,posts=0;
 const transport=async(url,options)=>{
  const [path,result,method="GET"]=queue[calls++];
  assert.equal(url,"https://api.cloudflare.com/client/v4/accounts/"+account+"/workers"+path);
  assert.equal(options.method,method);
  assert.equal(options.redirect,"error");
  if(method==="POST"){
   assert.equal(++posts,1);
   assert.deepEqual(JSON.parse(options.body),{strategy:"percentage",versions:[{version_id:target,percentage:100}]});
  }else assert.equal(options.body,undefined);
  return result===null?{ok:false}:{ok:true,json:async()=>({success:true,result})};
 };
 return {run:(approved=approval)=>transitionProductionWorker({account,token,transport,action,approval:approved,sha}),
  calls:()=>calls,posts:()=>posts,target};
}
for(const action of ["promote","rollback"]){
 const good=await transitionFixture(action);
 assert.deepEqual(await good.run(),{action,activeVersion:good.target,trafficPercentage:100,bookingRequestsEnabled:false,
  webhookEnabled:action==="promote"});
 assert.equal(good.posts(),1);
 const denied=await transitionFixture(action);
 await assert.rejects(()=>denied.run("wrong approval"),/exact transition approval required/);
 assert.equal(denied.calls(),0);
}
for(const [failure,expected,error] of [
 ["split",0,/traffic changed/],
 ["candidate",0,/complete/],
 ["race",0,/baseline changed/],
 ["post",1,/transition_unconfirmed_reconcile_read_only/],
 ["wrong-after",1,/transition_unconfirmed_reconcile_read_only/]
]){
 const trial=await transitionFixture("promote",failure);
 await assert.rejects(()=>trial.run(),error);
 assert.equal(trial.posts(),expected);
}
console.log("PASS: independently approved one-write promotion and rollback with exact preflight and read-back");
