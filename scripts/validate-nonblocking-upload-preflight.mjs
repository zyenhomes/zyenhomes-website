import assert from "node:assert/strict";
import {TARGET,DB,FLAGS,CONFIG,ACCOUNT_ID,planUpload,verifyCandidate,verifyUploadConfig} from "./nonblocking-upload-preflight.mjs";
import {readFileSync} from "node:fs";
const account={name:"GUESTY_EXPECTED_ACCOUNT_ID",type:"plain_text",text:ACCOUNT_ID};
const before=["GUESTY_OPEN_API_CLIENT_ID","GUESTY_OPEN_API_CLIENT_SECRET","GUESTY_BOOKING_ENGINE_CLIENT_ID","GUESTY_BOOKING_ENGINE_CLIENT_SECRET","GUESTY_QUOTE_DIAGNOSTIC_ACCESS_TOKEN","EXTRA_SECRET"].map(name=>({name,type:"secret_text"}));
before.push({name:"OTHER_VAR",type:"plain_text",text:"preserve"});
const input={worker:TARGET,bindings:before,activeVersion:"version-a",latestVersion:"version-a"};
assert.equal(planUpload(input).authorized,false);
assert.equal(planUpload({...input,latestVersion:"version-b",approvedLatestVersion:"version-b"}).authorized,false);
for(const extra of [{worker:"zyenhomes-booking-api"},{latestVersion:"version-b"},{bindings:before.slice(1)}])assert.throws(()=>planUpload({...input,...extra}));
const after=[...before,account,...Object.entries(FLAGS).map(([name,text])=>({name,text,type:"plain_text"})),{name:"ISOLATED_BOOKING_DB",type:"d1",id:DB}];
assert.equal(verifyCandidate(before,after),true);
for(const mutate of [a=>a.shift(),a=>a.at(-1).id="wrong",a=>a.push({name:"EXTRA_DB",type:"d1",id:DB}),a=>a.find(b=>b.name==="OTHER_VAR").text="changed",a=>a.find(b=>b.name==="GUESTY_TEST_MODE").text="live"]){const a=structuredClone(after);mutate(a);assert.throws(()=>verifyCandidate(before,a));}
const isolatedDb={name:"ISOLATED_BOOKING_DB",type:"d1",id:DB};
const existing=[...before,isolatedDb];

assert.equal(planUpload({...input,bindings:existing}).authorized,false);
assert.equal(verifyCandidate(existing,after),true);

for(const invalid of [
 [...before,{...isolatedDb,id:"wrong"}],
 [...before,{...isolatedDb,name:"WRONG_DB"}],
 [...existing,{name:"EXTRA_DB",type:"d1",id:DB}],
 [...existing,isolatedDb],
 [...before,{name:"ISOLATED_BOOKING_DB",type:"plain_text",text:DB}]
]){
 assert.throws(()=>planUpload({...input,bindings:invalid}));
}

console.log("PASS: existing isolated D1 binding safety tests");

console.log("PASS: offline upload preflight and binding verification");

const config=readFileSync(new URL("../"+CONFIG,import.meta.url),"utf8");
assert.equal(verifyUploadConfig(config),true);
assert.equal(planUpload(input).command.at(-1),CONFIG);
assert.equal(verifyCandidate([...before,account],after),true);
for(const invalid of [{...account,text:"wrong"},{...account,type:"secret_text"}]){
 assert.throws(()=>planUpload({...input,bindings:[...before,invalid]}),/account_binding_mismatch/);
 assert.throws(()=>verifyCandidate(before,after.map(b=>b.name===account.name?invalid:b)),/account_binding_mismatch/);
}
assert.throws(()=>verifyCandidate(before,after.filter(b=>b.name!==account.name)),/account_binding_mismatch/);
assert.throws(()=>verifyCandidate(before,[...after,account]),/account_binding_mismatch/);
assert.throws(()=>verifyCandidate(before,[...after,{name:"UNAPPROVED",type:"plain_text",text:"x"}]),/unexpected_binding/);
for(const invalid of [
 config.replace(ACCOUNT_ID,"wrong"),
 config.replace('BOOKING_REQUESTS_ENABLED = "false"','BOOKING_REQUESTS_ENABLED = "true"'),
 config.replace(DB,"wrong"),
 config+'\nEXTRA = "x"\n'
])assert.throws(()=>verifyUploadConfig(invalid),/config_mismatch/);
console.log("PASS: exact controlled account and configuration safety");
