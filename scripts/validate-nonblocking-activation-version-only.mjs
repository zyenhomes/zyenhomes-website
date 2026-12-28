import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {planVersionOnly,verifyUploadedVersion,BUILD_SHA,START,CUTOFF} from "./controlled-activation-version-only.mjs";
const now=Date.parse(START)-600000;
assert.match(BUILD_SHA,/^[a-f0-9]{64}$/);
assert.equal(Date.parse(CUTOFF)-Date.parse(START),900000);
assert.throws(()=>planVersionOnly({account:"a".repeat(32),bundle:Buffer.from("tampered"),now}),/approved_bundle_or_window_mismatch/);
assert.throws(()=>planVersionOnly({account:"a".repeat(32),bundle:Buffer.from("tampered"),now:Date.parse(START)}));
assert.throws(()=>verifyUploadedVersion({candidate:"invalid"}));
const workflow=readFileSync(new URL("../.github/workflows/create-isolated-flag-version.yml",import.meta.url),"utf8");
assert.match(workflow,/upload_restricted_activation_version:\s*#[^\n]*\n\s*if: \$\{\{ false \}\}/);
assert.match(workflow,/execute_controlled_inquiry:\s*#[^\n]*\n\s*if: \$\{\{ false \}\}/);
const {authorizeUpload}=await import("./upload-controlled-activation-version.mjs");
const head="a".repeat(40),env={GITHUB_SHA:head,GITHUB_REF:"refs/heads/fast-track/nonblocking-inquiry",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_RUN_ATTEMPT:"1",APPROVAL:"UPLOAD_ONE_RESTRICTED_ACTIVATION_VERSION "+head+" "+BUILD_SHA};
assert.doesNotThrow(()=>authorizeUpload(env,head,now));
for(const patch of [{GITHUB_RUN_ATTEMPT:"2"},{GITHUB_REF:"refs/heads/main"},{APPROVAL:"wrong"},{GITHUB_SHA:"b".repeat(40)}])assert.throws(()=>authorizeUpload({...env,...patch},head,now));
assert.throws(()=>authorizeUpload(env,head,Date.parse(START)));
console.log("PASS: pinned checksum, explicit first-attempt authorization, cutoff, inquiry job disabled");

const {readMetadata}=await import("./controlled-activation-metadata.mjs");
let calls=0,delays=[],logs=[];
const opts={url:"https://example.invalid/metadata",label:"recovery-test",token:"fake-secret",report:m=>logs.push(m),sleep:async ms=>{delays.push(ms)}};
const result=await readMetadata({...opts,transport:async(url,o)=>{assert.equal(o.method,"GET");calls++;return calls<3?{ok:false,status:500}:{ok:true,json:async()=>({success:true,result:{id:"ok"}})};}});
assert.equal(result.id,"ok");assert.equal(calls,3);assert.deepEqual(delays,[1000,2000]);assert.ok(logs.every(m=>!m.includes("fake-secret")));
for(const status of [400,401,403,404,500,503]){calls=0;await assert.rejects(()=>readMetadata({...opts,transport:async()=>{calls++;return {ok:false,status}}}),new RegExp("metadata_read_http_"+status+":recovery-test"));assert.equal(calls,status>=500?3:1);}
console.log("PASS: transient GET retries bounded; permanent failures fail closed; no upload retry");
