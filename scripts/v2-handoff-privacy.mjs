// Read-only, fail-closed script-level settings check for versioned Workers.
// https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/settings/methods/get/
// Optional fields with no documented safe default are not treated as false.
export const SCRIPT_SETTINGS_SUFFIX="/script-settings";
export function verifyHandoffPrivacy(settings){
 const o=settings?.observability;
 const checks={
 observability:o?.enabled===false,
 logs:o?.logs?.enabled===false,
 invocation_logs:o?.logs?.invocation_logs===false,
 traces:o?.traces?.enabled===false,
 logpush:settings?.logpush===false,
 tail_consumers:Array.isArray(settings?.tail_consumers)&&settings.tail_consumers.length===0,
 log_destinations:o?.logs?.destinations===undefined||(Array.isArray(o.logs.destinations)&&o.logs.destinations.length===0),
 trace_destinations:o?.traces?.destinations===undefined||(Array.isArray(o.traces.destinations)&&o.traces.destinations.length===0),
 agents:o?.agents===undefined||o.agents?.enabled===false,
 issues:o?.issues===undefined||o.issues?.enabled===false
 };
 const failed=Object.keys(checks).filter(k=>!checks[k]);
 if(failed.length)throw Error("v2_handoff_privacy_unverified:"+failed.join(","));
 return true;
}
export function verifyRunnerPrivacy(env){
 if([env?.ACTIONS_STEP_DEBUG,env?.ACTIONS_RUNNER_DEBUG,env?.RUNNER_DEBUG].some(x=>x==="true"||x==="1")||env?.NODE_DEBUG||env?.NODE_DEBUG_NATIVE)throw Error("v2_handoff_debug_enabled");
 return true;
}
export function maskGitHubToken(token,write=console.log){
 if(typeof token!=="string"||! /^[A-Za-z0-9._~+\/-]{16,4096}={0,2}$/.test(token))throw Error("v2_handoff_mask_invalid");
 write("::add-mask::"+token);
}
