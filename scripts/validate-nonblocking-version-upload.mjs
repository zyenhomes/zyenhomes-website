import assert from "node:assert/strict";
import {uploadOne,assertUploadAuthorization} from "./nonblocking-version-upload.mjs";
import {DB,FLAGS,CONFIG,ACCOUNT_ID,BASELINE_VERSION,PREVIOUS_VERSION,TARGET} from "./nonblocking-upload-preflight.mjs";
function fixture(){
 const before=["GUESTY_OPEN_API_CLIENT_ID","GUESTY_OPEN_API_CLIENT_SECRET","GUESTY_BOOKING_ENGINE_CLIENT_ID","GUESTY_BOOKING_ENGINE_CLIENT_SECRET","GUESTY_QUOTE_DIAGNOSTIC_ACCESS_TOKEN"].map(name=>({name,type:"secret_text"}));
 const after=[...before,{name:"GUESTY_EXPECTED_ACCOUNT_ID",type:"plain_text",text:ACCOUNT_ID},...Object.entries(FLAGS).map(([name,text])=>({name,text,type:"plain_text"})),{name:"ISOLATED_BOOKING_DB",type:"d1",id:DB}];
 let calls=0;
 const input={approvedVersion:"a",read:async path=>{
 if(path==="/deployments")return [{id:"deployment",created_on:"2026-01-01",versions:[{version_id:"a",percentage:100}]}];
 if(path==="/versions")return [{id:"a",created_on:"2026-01-01"},...(calls?[{id:"b",created_on:"2026-01-02"}]:[])];
 if(path==="/versions/a")return {id:"a",resources:{bindings:before}};
 if(path==="/versions/b")return {resources:{bindings:after}};
 throw Error("unexpected path");
 },upload:async args=>{calls++;assert.deepEqual(args,["versions","upload","--config",CONFIG]) }};
 return {input,after,calls:()=>calls};
}
let f=fixture();assert.deepEqual(await uploadOne(f.input),{versionId:"b",deployed:false});assert.equal(f.calls(),1);
f=fixture();f.input.approvedVersion="wrong";await assert.rejects(()=>uploadOne(f.input),/approved_baseline_changed/);assert.equal(f.calls(),0);
f=fixture();f.after.at(-1).id="wrong";await assert.rejects(()=>uploadOne(f.input),/wrong_database/);assert.equal(f.calls(),1);
f=fixture();let attempts=0;f.input.upload=async()=>{attempts++;throw Error("uncertain")};await assert.rejects(()=>uploadOne(f.input),/uncertain/);assert.equal(attempts,1);
f=fixture();const original=f.input.read;f.input.approvedLatestVersion="saved";f.input.read=async p=>p==="/versions"?[...(await original(p)),{id:"saved",created_on:"2026-01-01T12:00:00Z"}]:p==="/versions/saved"?{...(await original("/versions/a")),id:"saved"}:original(p);assert.deepEqual(await uploadOne(f.input),{versionId:"b",deployed:false});
const isolatedDb={name:"ISOLATED_BOOKING_DB",type:"d1",id:DB};

f=fixture();
let readBaseline=f.input.read;
f.input.read=async p=>{
 const result=await readBaseline(p);
 if(p==="/versions/a"){
  return {...result,resources:{bindings:[...result.resources.bindings,isolatedDb]}};
 }
 return result;
};
assert.deepEqual(await uploadOne(f.input),{versionId:"b",deployed:false});
assert.equal(f.calls(),1);

for(const invalid of [
 [{...isolatedDb,id:"wrong"}],
 [{...isolatedDb,name:"WRONG_DB"}],
 [isolatedDb,{name:"EXTRA_DB",type:"d1",id:DB}],
 [isolatedDb,isolatedDb]
]){
 f=fixture();
 const read=f.input.read;
 f.input.read=async p=>{
  const result=await read(p);
  if(p==="/versions/a"){
   return {...result,resources:{bindings:[...result.resources.bindings,...invalid]}};
  }
  return result;
 };
 await assert.rejects(()=>uploadOne(f.input));
 assert.equal(f.calls(),0);
}

console.log("PASS: existing D1 baseline upload safety tests");

console.log("PASS: simulated version-only upload");

for(const value of ["wrong",undefined]){
 f=fixture();
 const index=f.after.findIndex(b=>b.name==="GUESTY_EXPECTED_ACCOUNT_ID");
 if(value===undefined)f.after.splice(index,1);else f.after[index].text=value;
 await assert.rejects(()=>uploadOne(f.input),/account_binding_mismatch/);
 assert.equal(f.calls(),1);
}
console.log("PASS: simulated upload rejects missing or incorrect account");

const {diagnose}=await import("./inspect-nonblocking-isolated-target.mjs");
assert.notEqual(BASELINE_VERSION,PREVIOUS_VERSION);
async function inspectFixture({active=BASELINE_VERSION,latest=BASELINE_VERSION,percentage=100,unsafe=false}={}){
 const bindings=fixture().after;
 if(unsafe)bindings.find(b=>b.name==="BOOKING_REQUESTS_ENABLED").text="true";
 const logs=[];
 const ok=await diagnose({account:"a".repeat(32),token:"mock",report:x=>logs.push(x),transport:async(url,options)=>{
  assert.equal(options.method,"GET");
  let result;
  if(url.endsWith("/d1/database/"+DB))result={uuid:DB,name:"zyenhomes-booking-test"};
  else if(url.endsWith("/deployments"))result=[{created_on:"2026-01-01",versions:[{version_id:active,percentage}]}];
  else if(url.endsWith("/versions"))result=[{id:latest,created_on:"2026-01-02"}];
  else if(url.endsWith("/versions/"+BASELINE_VERSION))result={id:BASELINE_VERSION,resources:{bindings}};
  else if(url.endsWith("/versions/"+PREVIOUS_VERSION))result={id:PREVIOUS_VERSION};
  else throw Error("unexpected_path");
  return {ok:true,status:200,json:async()=>({success:true,result})};
 }});
 return {ok,logs};
}
assert.equal((await inspectFixture()).ok,true);
for(const opts of [{active:PREVIOUS_VERSION},{latest:PREVIOUS_VERSION},{percentage:50},{unsafe:true}])assert.equal((await inspectFixture(opts)).ok,false);
console.log("PASS: read-only baseline, traffic and recovery safety checks");

const approvedSha="a".repeat(40);
const approvalEnv={APPROVED_COMMIT:approvedSha,GITHUB_SHA:approvedSha,GITHUB_EVENT_NAME:"workflow_dispatch",
 GITHUB_REF:"refs/heads/fast-track/nonblocking-inquiry",GITHUB_RUN_ATTEMPT:"1",
 TEST_CONFIRMATION:"UPLOAD_ONE_DISABLED_ISOLATED_VERSION "+approvedSha};
assert.equal(assertUploadAuthorization(approvalEnv,approvedSha),true);
for(const mismatch of [{GITHUB_RUN_ATTEMPT:"2"},{GITHUB_REF:"refs/heads/main"},{GITHUB_EVENT_NAME:"pull_request"},
 {APPROVED_COMMIT:"b".repeat(40)},{GITHUB_SHA:"b".repeat(40)},{TEST_CONFIRMATION:"UPLOAD_ONE_DISABLED_ISOLATED_VERSION"},
 {TEST_CONFIRMATION:approvalEnv.TEST_CONFIRMATION+" extra"}])
 assert.throws(()=>assertUploadAuthorization({...approvalEnv,...mismatch},approvedSha),/approval_required/);
assert.throws(()=>assertUploadAuthorization(approvalEnv,"b".repeat(40)),/approval_required/);
console.log("PASS: exact commit-specific manual first-attempt authorization");

f=fixture();
const boundedRead=f.input.read;
f.input.read=async p=>p==="/versions"&&f.calls()===0?[...(await boundedRead(p)),{id:"old",created_on:"2025-01-01"}]:boundedRead(p);
assert.deepEqual(await uploadOne(f.input),{versionId:"b",deployed:false});
console.log("PASS: bounded historical version list does not imply deletion");
const {verifyExisting,EXISTING_CANDIDATE}=await import("./verify-nonblocking-uploaded-version.mjs");
async function verifyFixture({candidate=EXISTING_CANDIDATE,latest=EXISTING_CANDIDATE,active=BASELINE_VERSION,expectDeployed=false,unsafe=false,missingRecovery=false,missingAccount=false,lostSecret=false,percentage=100,changedDeployment=false}={}){
 let deploymentReads=0;
 const uploaded=fixture().after;
 const baseline=uploaded.filter(b=>b.name!=="GUESTY_EXPECTED_ACCOUNT_ID").map(b=>({...b}));
 if(unsafe)uploaded.find(b=>b.name==="BOOKING_REQUESTS_ENABLED").text="true";
 if(missingAccount)uploaded.splice(uploaded.findIndex(b=>b.name==="GUESTY_EXPECTED_ACCOUNT_ID"),1);
 if(lostSecret)uploaded.shift();
 return verifyExisting({account:"a".repeat(32),token:"mock",candidate,expectDeployed,report:()=>{},transport:async(url,options)=>{
  assert.equal(options.method,"GET");
  let result;
  if(url.endsWith("/d1/database/"+DB))result={uuid:DB,name:"zyenhomes-booking-test"};
  else if(url.endsWith("/deployments"))result=[{id:changedDeployment?String(++deploymentReads):"active",created_on:"2026-01-01",versions:[{version_id:active,percentage}]}];
  else if(url.endsWith("/versions")){
   assert.equal(expectDeployed,false,"deployed checks use exact IDs");
   result=[{id:latest,created_on:"2026-01-02"}];
  }else if(url.endsWith("/versions/"+BASELINE_VERSION)){
   if(missingRecovery)return {ok:false,status:404};
   result={id:BASELINE_VERSION,resources:{bindings:baseline}};
  }else if(url.endsWith("/versions/"+EXISTING_CANDIDATE))result={id:EXISTING_CANDIDATE,resources:{bindings:uploaded}};
  else throw Error("unexpected_path");
  return {ok:true,status:200,json:async()=>({success:true,result})};
 }});
}
assert.deepEqual(await verifyFixture(),{candidate:EXISTING_CANDIDATE,active:BASELINE_VERSION,deployed:false});
for(const opts of [{candidate:BASELINE_VERSION},{latest:BASELINE_VERSION},{active:EXISTING_CANDIDATE},{unsafe:true},{missingRecovery:true},{missingAccount:true},{lostSecret:true}])
 await assert.rejects(()=>verifyFixture(opts));
console.log("PASS: exact existing candidate verified by ID; unsafe states rejected");

const {verifyCode,SOURCE_COMMIT,ENTRY}=await import("./verify-isolated-code-provenance.mjs");
const local=Buffer.from("export default {};\n");
const module={name:ENTRY,content_type:"application/javascript+module",content_base64:local.toString("base64")};
async function codeFixture({id=EXISTING_CANDIDATE,modules=[module],sourceCommit=SOURCE_COMMIT,main=ENTRY}={}){
 return verifyCode({account:"a".repeat(32),token:"mock",candidate:EXISTING_CANDIDATE,sourceCommit,local,report:()=>{},transport:async(url,options)=>{
  assert.equal(options.method,"GET");
  assert.ok(url.endsWith("/versions/"+EXISTING_CANDIDATE+"?include=modules"));
  return {ok:true,json:async()=>({success:true,result:{id,main_module:main,modules}})};
 }});
}
assert.match((await codeFixture()).sha256,/^[a-f0-9]{64}$/);
for(const opts of [{id:BASELINE_VERSION},{sourceCommit:"b".repeat(40)},{main:"other.js"},{modules:[]},{modules:[module,module]},{modules:[{...module,content_base64:Buffer.from("different").toString("base64")}]}])await assert.rejects(()=>codeFixture(opts));
console.log("PASS: version-specific byte-for-byte code provenance checks");

const {authorizeDeployment}=await import("./authorize-isolated-deployment.mjs");
const deployEnv={GITHUB_SHA:approvedSha,GITHUB_EVENT_NAME:"workflow_dispatch",
 GITHUB_REF:"refs/heads/fast-track/nonblocking-inquiry",GITHUB_RUN_ATTEMPT:"1",
 APPROVAL:"DEPLOY_ONE_DISABLED_ISOLATED_VERSION "+approvedSha+" "+EXISTING_CANDIDATE};
assert.equal(authorizeDeployment(deployEnv,approvedSha),true);
for(const mismatch of [{GITHUB_RUN_ATTEMPT:"2"},{GITHUB_REF:"refs/heads/main"},{GITHUB_EVENT_NAME:"pull_request"},
 {GITHUB_SHA:"b".repeat(40)},{APPROVAL:""},{APPROVAL:deployEnv.APPROVAL+" extra"},
 {APPROVAL:deployEnv.APPROVAL.replace(EXISTING_CANDIDATE,BASELINE_VERSION)}])
 assert.throws(()=>authorizeDeployment({...deployEnv,...mismatch},approvedSha),/deployment_approval_required/);
assert.throws(()=>authorizeDeployment(deployEnv,"b".repeat(40)),/deployment_approval_required/);
console.log("PASS: exact commit and candidate first-attempt deployment gate");

const {readFileSync:readWorkflowFile}=await import("node:fs");
const workflowText=readWorkflowFile(new URL("../.github/workflows/create-isolated-flag-version.yml",import.meta.url),"utf8");
const rebuildText=readWorkflowFile(new URL("./rebuild-isolated-provenance.sh",import.meta.url),"utf8");
assert.equal(workflowText.split('bash "$GITHUB_WORKSPACE/scripts/rebuild-isolated-provenance.sh"').length-1,2);
assert.match(rebuildText,/npm install --prefix "\$toolchain" --ignore-scripts --no-save --no-package-lock wrangler@4\.168\.0/);
assert.ok(rebuildText.includes('> "$toolchain/package.json"'));
assert.ok(rebuildText.includes('test -x "$wrangler"'));
assert.ok(rebuildText.includes('versions upload --dry-run'));
assert.ok(rebuildText.includes('test -z "${CLOUDFLARE_API_TOKEN:-}"'));
const deployBlock=workflowText.slice(workflowText.indexOf("  deploy_isolated:"),workflowText.indexOf("  restore_disabled:"));
assert.ok(deployBlock.includes('"$RUNNER_TEMP/isolated-provenance-toolchain/node_modules/.bin/wrangler" versions deploy'));
assert.ok(!deployBlock.includes('./node_modules/.bin/wrangler'));
assert.ok(!deployBlock.includes('npm install --ignore-scripts'));
console.log("PASS: shared isolated Wrangler rebuild and explicit toolchain path");

assert.deepEqual(await verifyFixture({active:EXISTING_CANDIDATE,expectDeployed:true,latest:"newer-undeployed-version"}),{candidate:EXISTING_CANDIDATE,active:EXISTING_CANDIDATE,deployed:true});
await assert.rejects(()=>verifyFixture({expectDeployed:true}),/active_traffic_mismatch/);
await assert.rejects(()=>verifyFixture({active:EXISTING_CANDIDATE,expectDeployed:true,unsafe:true}));
await assert.rejects(()=>verifyFixture({active:EXISTING_CANDIDATE,expectDeployed:true,percentage:99}),/active_traffic_mismatch/);
await assert.rejects(()=>verifyFixture({active:EXISTING_CANDIDATE,expectDeployed:true,changedDeployment:true}),/deployment_changed/);
await assert.rejects(()=>verifyFixture({active:EXISTING_CANDIDATE,expectDeployed:true,missingRecovery:true}),/HTTP 404/);
console.log("PASS: quote prerequisite verifies deployed disabled candidate and recovery");
