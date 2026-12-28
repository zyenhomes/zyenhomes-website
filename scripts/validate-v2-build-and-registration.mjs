import assert from "node:assert/strict";
import {makeRegistrationInvocation,runRegistrationRelease} from "./run-v2-registration-release.mjs";
import {RATE_PLAN_EVIDENCE as e} from "./v2-rate-plan-evidence.mjs";
import {V2_REQUEST} from "./prepare-v2-quote-registration.mjs";
import {verifyLocalBundle,archiveWorkerSources} from "./build-v2-local.mjs";
import {mkdtempSync,writeFileSync,rmSync,mkdirSync,existsSync,readFileSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {tmpdir} from "node:os";
import {join} from "node:path";
let calls=0;const invoke=makeRegistrationInvocation({token:"x".repeat(64),guest:{email:"test@example.com",phone:"+14165550123"},clock:()=>Date.parse(e.verifiedAt)+1000,transport:async(url,o)=>{calls++;assert.equal(o.method,"POST");assert.ok(url.endsWith("/internal/v2-register"));assert.equal(JSON.parse(o.body).evidence.ratePlanId,e.ratePlanId);return {status:200,json:async()=>({requestId:V2_REQUEST,quoteId:e.quoteId,ratePlanId:e.ratePlanId,readbackVerified:true,inquiryAuthorized:false})}}});
assert.equal((await invoke()).readbackVerified,true);await assert.rejects(invoke);assert.equal(calls,1);await assert.rejects(()=>runRegistrationRelease({}),{message:"v2_registration_runner_disabled"});
const dir=mkdtempSync(join(tmpdir(),"v2-bundle-"));try{const manifest={entry:"worker.js"};writeFileSync(join(dir,"worker.js"),"export default {};");assert.match(verifyLocalBundle({dir,manifest}).checksum,/^[a-f0-9]{64}$/);writeFileSync(join(dir,"unexpected.js"),"");assert.throws(()=>verifyLocalBundle({dir,manifest}));}finally{rmSync(dir,{recursive:true,force:true})}
console.log("PASS: one native registration invocation, disabled release runner, exact local artifact module checks");

const fixture=mkdtempSync(join(tmpdir(),"v2-archive-"));
try{
 const source=join(fixture,"repo"),stage=join(fixture,"stage");mkdirSync(source);mkdirSync(stage);
 const git=(...args)=>execFileSync("git",["-C",source,...args],{encoding:"utf8",stdio:["ignore","pipe","pipe"]});
 git("init");git("config","user.email","test@example.com");git("config","user.name","Offline Test");
 for(const p of ["cloudflare","scripts","photos"])mkdirSync(join(source,p));
 writeFileSync(join(source,"cloudflare","worker.js"),"export default {};");writeFileSync(join(source,"scripts","helper.mjs"),"export const test=1;");writeFileSync(join(source,"photos","excluded.jpg"),Buffer.alloc(2*1024*1024));
 git("add",".");git("commit","-m","fixture");const head=git("rev-parse","HEAD").trim();
 archiveWorkerSources({source,head,stage,archive:join(fixture,"source.tar")});
 assert.equal(readFileSync(join(stage,"cloudflare","worker.js"),"utf8"),"export default {};");
 assert.ok(existsSync(join(stage,"scripts","helper.mjs")));assert.ok(!existsSync(join(stage,"photos")));
 assert.throws(()=>archiveWorkerSources({source,head:"a".repeat(40),stage,archive:join(fixture,"wrong.tar")}),{message:"v2_archive_source_mismatch"});
}finally{rmSync(fixture,{recursive:true,force:true})}
console.log("PASS: disk-backed source archive excludes website assets and checks exact commit");
