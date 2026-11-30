// Reuse exact previously verified executable; no network or write operation in this module.
import {createHash} from "node:crypto";
import {BUILD_SHA,ENTRY,START,CUTOFF,LIVE_FLAGS,TAG} from "./controlled-activation-version-only.mjs";
import {TARGET,DB,FLAGS,BASELINE_VERSION} from "./nonblocking-upload-preflight.mjs";
import {SECRET_SOURCE,verifySecretSource} from "./controlled-activation-artifact.mjs";
import {DISABLED_ACTIVE} from "./controlled-activation-release-plan.mjs";
import {APPROVED_QUOTE} from "./controlled-booking-identity.mjs";
export const PRIOR="69a0ec03-001f-47ef-b27d-a7cbc33ef20e";
export const OLD_START="2026-11-30T23:00:00.000Z",OLD_CUTOFF="2026-11-30T23:15:00.000Z";
export function verifyPriorExecutable(v){
 if(v?.id!==PRIOR||v.main_module!==ENTRY||v.modules?.length!==1||v.modules[0].name!==ENTRY||v.modules[0].content_type!=="application/javascript+module"||typeof v.modules[0].content_base64!=="string")throw Error("prior_module_identity_mismatch");
 const bytes=Buffer.from(v.modules[0].content_base64,"base64");
 if(bytes.toString("base64")!==v.modules[0].content_base64||createHash("sha256").update(bytes).digest("hex")!==BUILD_SHA)throw Error("prior_executable_checksum_mismatch");
 return bytes;
}
export function prepareNextVersion({account,prior,secretSource,active,attemptCount,now=Date.now()}){
 if(!/^[a-f0-9]{32}$/i.test(account??"")||!Number.isFinite(now)||now>=Date.parse(START)||Date.parse(CUTOFF)-Date.parse(START)!==900000||Date.parse(CUTOFF)>Date.parse(APPROVED_QUOTE.expiresAt)||active!==DISABLED_ACTIVE||attemptCount!==0)throw Error("new_window_or_state_invalid");
 const bytes=verifyPriorExecutable(prior);
 verifySecretSource(secretSource);
 const before=prior.bindings;
 const expected=new Map(secretSource.bindings.map(b=>[b.name,b.type==="plain_text"?{name:b.name,type:b.type,text:LIVE_FLAGS[b.name]??b.text}:b.type==="d1"?{name:b.name,type:b.type,id:DB}:{name:b.name,type:b.type}]));
 for(const [name,text] of Object.entries(LIVE_FLAGS))expected.set(name,{name,type:"plain_text",text});
 expected.set("GUESTY_CONTROLLED_EXECUTION_START",{name:"GUESTY_CONTROLLED_EXECUTION_START",type:"plain_text",text:OLD_START});
 expected.set("GUESTY_CONTROLLED_EXECUTION_DEADLINE",{name:"GUESTY_CONTROLLED_EXECUTION_DEADLINE",type:"plain_text",text:OLD_CUTOFF});
 if(!Array.isArray(before)||before.length!==expected.size||new Set(before.map(b=>b.name)).size!==before.length||before.some(b=>{const e=expected.get(b.name);return !e||Object.entries(e).some(([k,val])=>b[k]!==val)}))throw Error("prior_binding_mismatch");
 const bindings=before.map(b=>b.type==="secret_text"?{name:b.name,type:"inherit",version_id:PRIOR}:b.type==="d1"?{name:b.name,type:"d1",id:DB}:{name:b.name,type:"plain_text",text:LIVE_FLAGS[b.name]??b.text});
 return {url:"https://api.cloudflare.com/client/v4/accounts/"+account+"/workers/workers/"+TARGET+"/versions?deploy=false",body:{annotations:{"workers/tag":TAG,"workers/message":"Same verified executable; fixed new controlled window; "+BUILD_SHA},main_module:ENTRY,compatibility_date:"2026-10-24",bindings,modules:[{name:ENTRY,content_type:"application/javascript+module",content_base64:bytes.toString("base64")}]},restore:DISABLED_ACTIVE,historicalRecovery:BASELINE_VERSION,authorized:false};
}
