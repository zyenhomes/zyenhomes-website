import {RULESET_PINS} from "./v2-ruleset-verification.mjs";
import assert from "node:assert/strict";
import {makeCloudflareFreshInquiry,makeCloudflareV2,makeV2ReadSession,authorizeV2Read} from "./v2-concrete-transports.mjs";
import {COMPARISON_EVIDENCE as e,INSERT_V2_AUDIT,INSERT_V2_RECORD} from "./prepare-v2-quote-registration.mjs";
import {ASSERT_ONE} from "./v2-registration-adapter.mjs";
import {DB} from "./nonblocking-upload-preflight.mjs";
const head="a".repeat(40),now=Date.parse(e.expiresAt)-600000,env={GITHUB_SHA:head,GITHUB_REPOSITORY:"zyenhomes/zyenhomes-website",GITHUB_REF:"refs/heads/fast-track/nonblocking-inquiry",GITHUB_EVENT_NAME:"workflow_dispatch",GITHUB_RUN_ATTEMPT:"1",APPROVAL:"VERIFY_ONE_V2_RATE_PLAN "+head+" "+e.quoteId,GITHUB_TOKEN:"mock",GUESTY_OPEN_API_CLIENT_ID:"mock",GUESTY_OPEN_API_CLIENT_SECRET:"mock"};
assert.doesNotThrow(()=>authorizeV2Read({env,head,now}));assert.throws(()=>authorizeV2Read({env,head,now:Date.parse(e.expiresAt)}));
let calls=0;const githubTransport=async url=>({status:200,json:async()=>url.includes("rulesets")?{id:RULESET_PINS.comparison.id,source:"zyenhomes/zyenhomes-website",source_type:"Repository",updated_at:RULESET_PINS.comparison.updatedAt,target:"tag",enforcement:"active",conditions:{ref_name:{include:[e.tag],exclude:[]}},bypass_actors:[],rules:[{type:"update"},{type:"deletion"}]}:{ref:e.tag,object:{sha:e.sourceCommit,type:"commit"}}});
const read=makeV2ReadSession({env,head,clock:()=>now,githubTransport,claim:async()=>false,transport:async()=>{calls++}});await assert.rejects(read);assert.equal(calls,0);await assert.rejects(read);assert.equal(calls,0);
let requests=[];const cf=makeCloudflareV2({account:"a".repeat(32),token:"mock",clock:()=>now,transport:async(url,o)=>{requests.push({url,body:o.body});return {ok:true,json:async()=>({success:true,result:o.method==="GET"?{uuid:DB,name:"zyenhomes-booking-test"}:[{success:true,results:[]}]})}}});
assert.equal((await cf.metadata()).uuid,DB);
const db=cf.binding();assert.throws(()=>db.prepare("DELETE FROM booking_requests"));await assert.rejects(()=>db.prepare(INSERT_V2_AUDIT).all());await assert.rejects(()=>db.batch([]));const before=requests.length;assert.throws(()=>cf.binding({allowBatch:true}),{message:"v2_rest_atomicity_unverified"});assert.equal(requests.length,before);
await assert.rejects(()=>cf.verifyCandidate({candidate:"wrong",checksum:"x",flags:{}}));
console.log("PASS: V2 concrete adapter boundaries, protected read preflight and single batch transport");

const rejected=makeCloudflareV2({account:"a".repeat(32),token:"mock",transport:async()=>({ok:false,status:403,json:async()=>({errors:[{code:10000,message:"private message"}]})})});await assert.rejects(()=>rejected.traffic(),{message:"v2_cf_http_failure:deployment_read:403:10000"});
console.log("PASS: sanitized HTTP error operation and numeric codes only");

{
 const seen=[];
 const settings={observability:{enabled:false,logs:{enabled:false,invocation_logs:false},
  traces:{enabled:false}},logpush:false,tail_consumers:[]};
 let versionSettings=settings,scriptSettings={...settings,tail_consumers:null};
 const cf=makeCloudflareFreshInquiry({account:"a".repeat(32),token:"mock",clock:()=>now,
  transport:async(url,options)=>{
   const path=new URL(url).pathname;
   seen.push([path,options.method]);
   assert.equal(options.method,"GET");
   let result;
   if(path.endsWith("/script-settings"))result=scriptSettings;
   else if(path.endsWith("/settings"))result=versionSettings;
   else if(path.endsWith("/deployments"))result={deployments:[{
    id:"deployment",versions:[{version_id:"unrelated",percentage:100}]
   }]};
   else assert.fail("unexpected read");
   return {ok:true,json:async()=>({success:true,result})};
  }});
 assert.equal(await cf.verifyPrivacy(),true);
 assert.equal(seen.length,2);
 versionSettings={...settings,tail_consumers:[{service:"unexpected"}]};
 await assert.rejects(()=>cf.verifyPrivacy(),/isolated_privacy_tail_unverified/);
 versionSettings={...settings,observability:{...settings.observability,enabled:true}};
 await assert.rejects(()=>cf.verifyPrivacy(),/v2_handoff_privacy_unverified:observability/);
 scriptSettings={logpush:false,tail_consumers:null};
 versionSettings={logpush:false,tail_consumers:[]};
 await assert.rejects(()=>cf.verifyPrivacy(),/v2_handoff_privacy_unverified/);
 assert.equal(await cf.verifyPrivacy("omitted_after_acknowledged_patch"),true);
 versionSettings={...versionSettings,logpush:true};
 await assert.rejects(()=>cf.verifyPrivacy("omitted_after_acknowledged_patch"),/v2_handoff_privacy_unverified/);
 versionSettings={...settings,observability:{...settings.observability,enabled:true}};
 await assert.rejects(()=>cf.verifyPrivacy("omitted_after_acknowledged_patch"),/v2_handoff_privacy_unverified/);
 await assert.rejects(()=>cf.recover({candidate:"expected"}),/fresh_inquiry_recovery_traffic_conflict/);
 assert.ok(seen.every(([,method])=>method==="GET"));
}
console.log("PASS: fresh inquiry checks paired privacy endpoints and refuses recovery over unrelated traffic");
