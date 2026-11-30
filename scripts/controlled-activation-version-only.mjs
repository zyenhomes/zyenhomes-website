// Preparation only: no default network and no executable upload CLI.
import {createHash} from "node:crypto";
import {SECRET_SOURCE,verifySecretSource} from "./controlled-activation-artifact.mjs";
import {DISABLED_ACTIVE} from "./controlled-activation-release-plan.mjs";
import {TARGET,DB,FLAGS,ACCOUNT_ID,BASELINE_VERSION} from "./nonblocking-upload-preflight.mjs";
export const BUILD_SHA="6bbade9949376e8a7f887abd396a013fb0bdec0b381b2ff9566887714691bd4f";
export const SOURCE_COMMIT="c2b8810f474396f3477dab256bb463070343256c";
export const START="2026-11-30T23:00:00.000Z",CUTOFF="2026-11-30T23:15:00.000Z";
export const ENTRY="guesty-nonblocking-isolated-worker-candidate.js";
export const TAG="controlled-inquiry-window-20261130-2300";
export const LIVE_FLAGS=Object.freeze({...FLAGS,GUESTY_ISOLATED_INQUIRY_TEST_ENABLED:"true",GUESTY_TEST_MODE:"controlled_live",GUESTY_OPEN_API_AUTH_ENABLED:"true",GUESTY_EXPECTED_ACCOUNT_ID:ACCOUNT_ID,GUESTY_CONTROLLED_EXECUTION_START:START,GUESTY_CONTROLLED_EXECUTION_DEADLINE:CUTOFF});
const sha=b=>createHash("sha256").update(b).digest("hex");
const uuid=/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
export function planVersionOnly({account,bundle,secretSource,now=Date.now()}={}){
 if(!/^[a-f0-9]{32}$/i.test(account??"")||!Buffer.isBuffer(bundle)||sha(bundle)!==BUILD_SHA||!Number.isFinite(now)||now>=Date.parse(START))throw Error("approved_bundle_or_window_mismatch");
 verifySecretSource(secretSource);
 const bindings=secretSource.bindings.map(b=>b.type==="secret_text"?{name:b.name,type:"inherit",version_id:SECRET_SOURCE}:b.type==="d1"?{name:b.name,type:"d1",id:DB}:{name:b.name,type:"plain_text",text:LIVE_FLAGS[b.name]??b.text});
 for(const [name,text] of Object.entries(LIVE_FLAGS))if(!bindings.some(b=>b.name===name))bindings.push({name,type:"plain_text",text});
 return {url:"https://api.cloudflare.com/client/v4/accounts/"+account+"/workers/workers/"+TARGET+"/versions?deploy=false",body:{annotations:{"workers/tag":TAG,"workers/message":"Restricted isolated build 46484687210; "+BUILD_SHA},main_module:ENTRY,compatibility_date:"2026-10-24",bindings,modules:[{name:ENTRY,content_type:"application/javascript+module",content_base64:bundle.toString("base64")}]},authorized:false};
}
export function verifyUploadedVersion({version,candidate,secretSource,activeVersion,traffic}={}){
 if(!uuid.test(candidate??"")||[SECRET_SOURCE,DISABLED_ACTIVE,BASELINE_VERSION].includes(candidate)||version?.id!==candidate||activeVersion!==DISABLED_ACTIVE||traffic!==100)throw Error("uploaded_identity_or_traffic_mismatch");
 verifySecretSource(secretSource);
 const modules=version.modules;
 if(version.main_module!==ENTRY||!Array.isArray(modules)||modules.length!==1||modules[0].name!==ENTRY||modules[0].content_type!=="application/javascript+module"||typeof modules[0].content_base64!=="string")throw Error("uploaded_module_mismatch");
 const bytes=Buffer.from(modules[0].content_base64,"base64");
 if(bytes.toString("base64")!==modules[0].content_base64||sha(bytes)!==BUILD_SHA)throw Error("uploaded_checksum_mismatch");
 const expected=new Map(secretSource.bindings.map(b=>[b.name,b.type==="plain_text"?{name:b.name,type:b.type,text:LIVE_FLAGS[b.name]??b.text}:b.type==="d1"?{name:b.name,type:b.type,id:DB}:{name:b.name,type:b.type}]));
 for(const [name,text] of Object.entries(LIVE_FLAGS))expected.set(name,{name,type:"plain_text",text});
 const actual=version.bindings;
 if(!Array.isArray(actual)||actual.length!==expected.size||new Set(actual.map(b=>b.name)).size!==actual.length||actual.some(b=>{const e=expected.get(b.name);return !e||Object.entries(e).some(([k,val])=>b[k]!==val)}))throw Error("uploaded_bindings_mismatch");
 if(version.annotations?.["workers/tag"]!==TAG)throw Error("uploaded_tag_mismatch");
 return Object.freeze({candidate,sha256:BUILD_SHA,deployed:false,verifiedBindingNames:true});
}
