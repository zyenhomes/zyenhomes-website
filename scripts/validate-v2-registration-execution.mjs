import assert from "node:assert/strict";
import {authorizeRegistration,claimRegistration,REGISTRATION_CLAIM,CANDIDATE} from "./execute-v2-registration.mjs";
import {UPLOAD_START,UPLOAD_CUTOFF} from "./run-v2-pinned-upload.mjs";
import {runV2Sequence} from "./wire-v2-inquiry.mjs";
const head="a".repeat(40),now=Date.parse(UPLOAD_START)+1000,env={GITHUB_SHA:head,GITHUB_REPOSITORY:"zyenhomes/zyenhomes-website",GITHUB_REF:"refs/heads/fast-track/nonblocking-inquiry",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_RUN_ATTEMPT:"1",APPROVAL:"REGISTER_ONE_V2 "+head+" "+CANDIDATE};
assert.throws(()=>authorizeRegistration({env,head,now}),{message:"v2_registration_approval_invalid"});
for(const patch of [{GITHUB_RUN_ATTEMPT:"2"},{APPROVAL:"wrong"},{GITHUB_REF:"refs/heads/main"}])assert.throws(()=>authorizeRegistration({env:{...env,...patch},head,now}));
for(const n of [Date.parse(UPLOAD_START)-1,Date.parse(UPLOAD_CUTOFF)-1000])assert.throws(()=>authorizeRegistration({env,head,now:n}));
let consumed=false;const transport=async(url,o)=>{assert.equal(JSON.parse(o.body).ref,REGISTRATION_CLAIM);if(consumed)return {status:422};consumed=true;return {status:201,json:async()=>({ref:REGISTRATION_CLAIM,object:{sha:head,type:"commit"}})}};
const race=await Promise.allSettled([1,2].map(()=>claimRegistration({head,token:"test",transport})));assert.equal(race.filter(x=>x.status==="fulfilled").length,1);
for(const failure of ["deploy","invoke","none"]){const trace=[];const seq=runV2Sequence({deploy:async()=>{trace.push("deploy");if(failure==="deploy")throw Error("test")},invoke:async()=>{trace.push("invoke");if(failure==="invoke")throw Error("test");return true},restore:async()=>trace.push("restore"),verifyDisabled:async()=>{trace.push("verify");return true}});if(failure==="none")assert.equal(await seq,true);else await assert.rejects(()=>seq);assert.deepEqual(trace.slice(-2),["restore","verify"]);}
console.log("PASS: exact registration authorization, one-time marker, cutoff and recovery on failure");
