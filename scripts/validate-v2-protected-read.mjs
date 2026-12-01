import {RULESET_PINS,verifyPinnedRuleset} from "./v2-ruleset-verification.mjs";
import assert from "node:assert/strict";
import {claimV2Read,READ_CLAIM_REF} from "./claim-v2-rate-plan.mjs";
import {runV2Read} from "./run-v2-protected-read.mjs";
const head="a".repeat(40),env={GITHUB_REPOSITORY:"zyenhomes/zyenhomes-website",GITHUB_SHA:head,GITHUB_TOKEN:"mock"};
let consumed=false,posts=0;
const rule={id:RULESET_PINS.ratePlan.id,source:"zyenhomes/zyenhomes-website",source_type:"Repository",updated_at:RULESET_PINS.ratePlan.updatedAt,target:"tag",enforcement:"active",conditions:{ref_name:{include:[READ_CLAIM_REF],exclude:[]}},bypass_actors:[],rules:[{type:"update"},{type:"deletion"}]};
const transport=async(url,o)=>{if(o.method==="POST"){posts++;if(consumed)return {status:422};consumed=true;return {status:201,json:async()=>({ref:READ_CLAIM_REF,object:{sha:head,type:"commit"}})}}return {status:200,json:async()=>url.endsWith("/rulesets")?[rule]:rule}};
const race=await Promise.allSettled([claimV2Read({env,head,transport}),claimV2Read({env,head,transport})]);assert.equal(race.filter(x=>x.status==="fulfilled").length,1);assert.equal(posts,2);
await assert.rejects(()=>claimV2Read({env,head,transport:async()=>({status:200,json:async()=>[]})}),{message:"v2_ruleset_id_invalid"});
await assert.rejects(()=>runV2Read({env,head,transport}),{message:"v2_read_not_authorized"});
console.log("PASS: protected create-only OAuth marker, concurrent duplicate denial, commit-specific CLI authorization");

const {bypass_actors:ignored,...restricted}=rule;
assert.equal(verifyPinnedRuleset(restricted,RULESET_PINS.ratePlan).bypassVisibility,"omitted_pinned_revision");
for(const [patch,field] of [[{updated_at:"2026-12-01T17:13:06Z"},"revision"],[{bypass_actors:[{}]},"bypass"],[{bypass_actors:null},"bypass"],[{current_user_can_bypass:"always"},"caller_bypass"],[{enforcement:"disabled"},"enforcement"],[{target:"branch"},"target"],[{conditions:{ref_name:{include:["refs/tags/*"],exclude:[]}}},"include"],[{rules:[{type:"update"}]},"rules"],[{source:"wrong"},"source"]])assert.throws(()=>verifyPinnedRuleset({...restricted,...patch},RULESET_PINS.ratePlan),{message:"v2_ruleset_"+field+"_invalid"});
const before=posts;await assert.rejects(()=>claimV2Read({env,head,transport:async(url,o)=>{if(o.method==="POST")posts++;return {status:200,json:async()=>({...restricted,updated_at:"2026-12-01T17:13:06Z"})}}}));assert.equal(posts,before);
console.log("PASS: documented omission supported only at independently pinned revision; changed or malformed rulesets blocked before mutation");
