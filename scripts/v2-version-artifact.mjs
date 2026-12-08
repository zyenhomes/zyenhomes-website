// Pure version-only upload plan and exact receipt verification. No CLI or implicit transport.
import {createHash} from "node:crypto";
import {DB,TARGET,FLAGS} from "./nonblocking-upload-preflight.mjs";
import {SECRET_SOURCE,verifySecretSource} from "./controlled-activation-artifact.mjs";
import {DISABLED_ACTIVE} from "./controlled-activation-release-plan.mjs";
import {APPROVED_FRESH_PLATER_JAN13_QUOTE,VERIFIED_FRESH_QUOTE} from "./controlled-booking-identity.mjs";
import {V2_ID} from "./v2-inquiry-identity.mjs";
export const REG_ENTRY="guesty-v2-registration-worker.js";
export const INQUIRY_ENTRY="guesty-nonblocking-isolated-worker-candidate.js";
const sha=b=>createHash("sha256").update(b).digest("hex");
export function planV2Version(input){
 return planVersion(input,V2_ID,false);
}
export function planFreshInquiryVersion(input){
 return planVersion(input,input?.flags?.GUESTY_CONTROLLED_V2_QUOTE_ID===APPROVED_FRESH_PLATER_JAN13_QUOTE.quoteId?APPROVED_FRESH_PLATER_JAN13_QUOTE:VERIFIED_FRESH_QUOTE,true);
}
function planVersion({account,bundle,checksum,entry,flags,secretSource,sourceCommit,now=Date.now()},quote,fresh){
 if(!/^[a-f0-9]{32}$/.test(account??"")||!Buffer.isBuffer(bundle)||!bundle.length||sha(bundle)!==checksum||![REG_ENTRY,INQUIRY_ENTRY].includes(entry)||!/^[a-f0-9]{40}$/.test(sourceCommit??"")||!Number.isFinite(now)||(fresh?!(now+360000<Date.parse(flags?.GUESTY_CONTROLLED_EXECUTION_DEADLINE)):!(now<Date.parse(flags?.GUESTY_CONTROLLED_EXECUTION_START)))||!Number.isFinite(Date.parse(flags.GUESTY_CONTROLLED_EXECUTION_START))||!(Date.parse(flags.GUESTY_CONTROLLED_EXECUTION_DEADLINE)>Date.parse(flags.GUESTY_CONTROLLED_EXECUTION_START))||Date.parse(flags.GUESTY_CONTROLLED_EXECUTION_DEADLINE)-Date.parse(flags.GUESTY_CONTROLLED_EXECUTION_START)>900000||Date.parse(flags.GUESTY_CONTROLLED_EXECUTION_DEADLINE)>Date.parse(quote.expiresAt)||flags.GUESTY_CONTROLLED_V2_QUOTE_ID!==quote.quoteId||flags.GUESTY_CONTROLLED_V2_RATE_PLAN_ID!==quote.ratePlanId)throw Error("v2_artifact_invalid");
 verifySecretSource(secretSource);
 const reg=entry===REG_ENTRY;
 if(fresh?(reg||flags.GUESTY_V2_AUTH_MODE!=="worker_oauth"||flags.GUESTY_V2_REGISTRATION_ENABLED!=="false"||flags.GUESTY_OPEN_API_AUTH_ENABLED!=="true"||Date.parse(flags.GUESTY_CONTROLLED_EXECUTION_DEADLINE)-Date.parse(flags.GUESTY_CONTROLLED_EXECUTION_START)<480000):(flags.GUESTY_V2_AUTH_MODE!==undefined&&(reg||flags.GUESTY_V2_AUTH_MODE!=="github_ephemeral")))throw Error("v2_artifact_auth_mode_invalid");
 for(const [k,v] of Object.entries(FLAGS))if(flags[k]!==(!reg&&k==="GUESTY_ISOLATED_INQUIRY_TEST_ENABLED"?"true":!reg&&k==="GUESTY_TEST_MODE"?"controlled_live":v))throw Error("v2_artifact_flags_invalid");
 if(reg?flags.GUESTY_V2_REGISTRATION_ENABLED!=="true":flags.GUESTY_V2_REGISTRATION_ENABLED==="true")throw Error("v2_artifact_flags_invalid");
 const bindings=secretSource.bindings.map(b=>b.type==="secret_text"?{name:b.name,type:"inherit",version_id:SECRET_SOURCE}:b.type==="d1"?{name:b.name,type:"d1",id:DB}:{name:b.name,type:"plain_text",text:flags[b.name]??b.text});
 for(const [name,text] of Object.entries(flags))if(!bindings.some(x=>x.name===name))bindings.push({name,type:"plain_text",text});
 return Object.freeze({url:"https://api.cloudflare.com/client/v4/accounts/"+account+"/workers/workers/"+TARGET+"/versions?deploy=false",body:{annotations:{"workers/tag":"v2-"+sourceCommit.slice(0,12)+"-"+checksum.slice(0,12),"workers/message":"V2 restricted version only"},main_module:entry,compatibility_date:"2026-10-24",bindings,modules:[{name:entry,content_type:"application/javascript+module",content_base64:bundle.toString("base64")}]},checksum,restore:DISABLED_ACTIVE,uploadAuthorized:false,deployAuthorized:false});
}
export function verifyV2Receipt({version,plan,candidate}){
 if(!/^[a-f0-9-]{36}$/.test(candidate??"")||[DISABLED_ACTIVE,SECRET_SOURCE,"2bf8a5a4-256f-4a90-bfb7-ca287200f4ff"].includes(candidate)||version?.id!==candidate||version.main_module!==plan.body.main_module||version.modules?.length!==1||version.modules[0].name!==plan.body.main_module||sha(Buffer.from(version.modules[0].content_base64,"base64"))!==plan.checksum||version.annotations?.["workers/tag"]!==plan.body.annotations["workers/tag"])throw Error("v2_version_receipt_invalid");
 const expected=plan.body.bindings.map(x=>x.type==="inherit"?{name:x.name,type:"secret_text"}:x),actual=version.bindings;
 if(!Array.isArray(actual)||actual.length!==expected.length||new Set(actual.map(x=>x.name)).size!==actual.length||expected.some(x=>!actual.some(y=>Object.entries(x).every(([k,v])=>y[k]===v))))throw Error("v2_version_bindings_invalid");
 return Object.freeze({candidate,checksum:plan.checksum,deployed:false});
}
