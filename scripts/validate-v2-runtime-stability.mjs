import assert from "node:assert/strict";
import {requireStableInquiryRuntime,STABILIZE_MS,STABLE_INTERVAL_MS} from "./controlled-runtime-probe.mjs";
import {runV2Sequence} from "./wire-v2-inquiry.mjs";
const root="https://fixture.invalid",candidate="candidate",deploymentId="deployment";
async function fixture({samples=[true,true,true],changeAt=Infinity,deadline=120000,unauthorized=false}={}){
 let now=0,reads=0,probes=0,rootReads=0,posts=0;const logs=[];
 const traffic=async()=>({version:++reads>=changeAt?"old":candidate,id:deploymentId});
 const transport=async(url,o)=>{assert.equal(o.method,"GET");assert.equal(o.redirect,"error");if(o.method==="POST")posts++;if(url===root+"/"){rootReads++;return {status:200,json:async()=>({mode:"controlled_release",liveWritesEnabled:true,databaseWritesEnabled:true})}}const ok=samples[probes++]??false;return {status:unauthorized?401:ok?200:403,json:async()=>ok?{authenticated:true,writeAuthorized:false,mode:"controlled_release"}:{code:"LIVE_TEST_DISABLED"}}};
 const run=()=>requireStableInquiryRuntime({root,candidate,deploymentId,traffic,transport,token:"fixture",clock:()=>now,sleep:async ms=>{now+=ms},deadline,report:x=>logs.push(x)});
 return {run,stats:()=>({now,reads,probes,rootReads,posts,logs})};
}
let f=await fixture();let result=await f.run();assert.equal(result.candidate,candidate);assert.equal(f.stats().probes,3);assert.ok(f.stats().now>=STABILIZE_MS+2*STABLE_INTERVAL_MS);
f=await fixture({samples:[true,false,true,true,true]});await f.run();assert.equal(f.stats().probes,5);assert.ok(f.stats().logs.some(x=>x.endsWith("consecutive=0")));
f=await fixture({samples:[true,false,true,false,true,false,true,false,true]});await assert.rejects(f.run,{message:"v2_stability_not_verified"});assert.equal(f.stats().posts,0);
f=await fixture({changeAt:4});await assert.rejects(f.run,{message:"v2_stability_deployment_changed"});
f=await fixture({deadline:35000});await assert.rejects(f.run,{message:"v2_stability_window_exhausted"});assert.equal(f.stats().probes,0);
f=await fixture({unauthorized:true});await assert.rejects(f.run,{message:"worker_authentication_mismatch"});assert.equal(f.stats().probes,1);
let trace=[];f=await fixture({changeAt:4});await assert.rejects(()=>runV2Sequence({deploy:f.run,invoke:async()=>trace.push("invoke"),restore:async()=>trace.push("restore"),verifyDisabled:async()=>{trace.push("verify");return true}}));assert.deepEqual(trace,["restore","verify"]);
console.log("PASS: sustained read-only readiness, mixed runtime reset, exact deployment change denial, deadline and authentication rejection, recovery without invocation");
