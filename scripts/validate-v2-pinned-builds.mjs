import assert from "node:assert/strict";
import {BUILDS,BUILD_SOURCE,freshFlags,pinnedUploadPlan,verifyRegistrationRuntime} from "./v2-pinned-builds.mjs";
import {runPinnedUpload,claimRegistrationUpload,UPLOAD_CLAIM} from "./run-v2-pinned-upload.mjs";
import {V2_ID} from "./v2-inquiry-identity.mjs";
const now=Date.parse(V2_ID.expiresAt)-3600000,start=new Date(now+60000).toISOString(),cutoff=new Date(now+960000).toISOString();
assert.equal(freshFlags({mode:"registration",start,cutoff,now}).GUESTY_OPEN_API_AUTH_ENABLED,"false");
assert.equal(freshFlags({mode:"inquiry",start,cutoff,now}).GUESTY_V2_REGISTRATION_ENABLED,"false");
assert.throws(()=>freshFlags({mode:"registration",start,cutoff,now:Date.parse(start)}));
assert.throws(()=>freshFlags({mode:"registration",start,cutoff:V2_ID.expiresAt,now}));
assert.throws(()=>pinnedUploadPlan({mode:"registration",bundle:Buffer.from("wrong"),receipt:{head:BUILD_SOURCE,...BUILDS.registration,mode:"registration",uploadAuthorized:false,deployAuthorized:false}}));
let calls=0;assert.equal(await verifyRegistrationRuntime({clock:()=>now,deadline:now+60000,sleep:async()=>{},transport:async(url,o)=>{calls++;assert.equal(o.method,"GET");return {status:403,json:async()=>({code:"REGISTRATION_ONLY",writeAuthorized:false})}}}),true);assert.equal(calls,1);
await assert.rejects(()=>verifyRegistrationRuntime({clock:()=>now,deadline:now+60000,sleep:async()=>{},transport:async()=>({status:403,json:async()=>({code:"ISOLATED_WRITES_DISABLED"})})}));
await assert.rejects(()=>runPinnedUpload({}),{message:"v2_upload_approval_invalid"});
console.log("PASS: pinned artifact hashes, fresh window, read-only registration propagation, upload disabled");

let consumed=false,posts=0;const claimTransport=async(url,o)=>{posts++;assert.equal(JSON.parse(o.body).ref,UPLOAD_CLAIM);if(consumed)return {status:422};consumed=true;return {status:201,json:async()=>({ref:UPLOAD_CLAIM,object:{sha:"a".repeat(40),type:"commit"}})}};const race=await Promise.allSettled([1,2].map(()=>claimRegistrationUpload({head:"a".repeat(40),token:"mock",transport:claimTransport})));assert.equal(race.filter(x=>x.status==="fulfilled").length,1);assert.equal(posts,2);
console.log("PASS: atomic create-only upload marker rejects duplicate authorization");
