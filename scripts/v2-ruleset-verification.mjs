// Pinned from independent owner-authorized GitHub GET responses on 2026-12-01.
// A read token may omit bypass_actors; omission is NOT equivalent to an empty array.
// Only unchanged, independently verified ruleset revisions are accepted.
export const RULESET_PINS=Object.freeze({
 comparison:Object.freeze({id:28479403,ref:"refs/tags/guesty-quote-comparison-149-20270118-20270120-6-v2-consumed",updatedAt:"2026-12-01T13:29:51.994Z"}),
 ratePlan:Object.freeze({id:28496274,ref:"refs/tags/guesty-v2-rate-plan-6b0ecf1f2d8983b0d82521ed-consumed",updatedAt:"2026-12-01T17:13:05.004Z"})
});
export function verifyPinnedRuleset(rule,pin){
 const deny=field=>{throw Error("v2_ruleset_"+field+"_invalid")};
 if(!rule||typeof rule!=="object")deny("shape");
 if(rule.id!==pin.id)deny("id");
 if(rule.source!=="zyenhomes/zyenhomes-website"||rule.source_type!=="Repository")deny("source");
 if(rule.target!=="tag")deny("target");
 if(rule.enforcement!=="active")deny("enforcement");
 if(typeof rule.updated_at!=="string"||Date.parse(rule.updated_at)!==Date.parse(pin.updatedAt))deny("revision");
 const refs=rule.conditions?.ref_name;
 if(!Array.isArray(refs?.include)||refs.include.length!==1||refs.include[0]!==pin.ref)deny("include");
 if(!Array.isArray(refs.exclude)||refs.exclude.length!==0)deny("exclude");
 if(!Array.isArray(rule.rules)||rule.rules.length!==2||!["deletion","update"].every(k=>rule.rules.some(x=>x.type===k)))deny("rules");
 if(Object.hasOwn(rule,"bypass_actors")&&(!Array.isArray(rule.bypass_actors)||rule.bypass_actors.length!==0))deny("bypass");
 if(Object.hasOwn(rule,"current_user_can_bypass")&&rule.current_user_can_bypass!=="never")deny("caller_bypass");
 return Object.freeze({verified:true,bypassVisibility:Object.hasOwn(rule,"bypass_actors")?"explicit_empty":"omitted_pinned_revision"});
}
