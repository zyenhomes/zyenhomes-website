// Exact-version production read. Never print or persist code, module digests, or binding values.
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {pathToFileURL} from "node:url";

export const REVIEW_VERSION="4a996889-13c9-4e63-bf73-c8a963534217";
const WORKER="zyenhomes-booking-api";
const SHA256=/^[0-9a-f]{64}$/;
const GIT_SHA=/^[0-9a-f]{40}$/;
const base64=/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/;
const name=value=>typeof value==="string"&&value.length>0&&value.length<=512&&!/[\x00-\x1f\x7f]/.test(value);

function moduleMap(modules,contentField,decode){
 if(!Array.isArray(modules)||!modules.length)throw Error("Version module evidence unavailable");
 const map=new Map();
 for(const module of modules){
  if(!name(module?.name)||map.has(module.name))throw Error("Invalid module identity");
  map.set(module.name,decode(module[contentField]));
 }
 return map;
}

function digestContent(value){
 if(typeof value!=="string"||!base64.test(value))throw Error("Invalid module content encoding");
 return createHash("sha256").update(Buffer.from(value,"base64")).digest("hex");
}

function readReference(reference){
 if(reference===undefined)return undefined;
 if(reference?.worker!==WORKER||reference.version!==REVIEW_VERSION||
    !GIT_SHA.test(reference.buildCommit??"")||!name(reference.mainModule))
  throw Error("Invalid pinned build reference");
 const modules=moduleMap(reference.modules,"sha256",value=>{
  if(typeof value!=="string"||!SHA256.test(value))throw Error("Invalid pinned module digest");
  return value;
 });
 if(!modules.has(reference.mainModule))throw Error("Pinned build entry module missing");
 return {mainModule:reference.mainModule,modules,buildCommit:reference.buildCommit};
}

const preservationBindings = new Map([
  ["BOOKING_DB", "d1"],
  ["GUESTY_TOKEN_KV", "kv_namespace"],
  ["BOOKING_RATE_LIMITER", "ratelimit"],
  ["BOOKING_REQUESTS_ENABLED", "plain_text"],
  ["GUESTY_WEBHOOKS_ENABLED", "plain_text"],
  ...["GUESTY_CLIENT_ID", "GUESTY_CLIENT_SECRET", "GUESTY_OPEN_API_CLIENT_ID",
    "GUESTY_OPEN_API_CLIENT_SECRET", "GUESTY_WEBHOOK_SECRET", "ZYEN_QUOTE_TEST_KEY"]
    .map(key => [key, "secret_text"])
]);

export function preservationPreflight(version) {
  const missing = [];
  const modules = Array.isArray(version.modules) ? version.modules : [];
  const moduleNames = modules.map(module => module?.name);
  if (!modules.length || !moduleNames.every(name) || new Set(moduleNames).size !== modules.length)
    missing.push("module_inventory");
  if (!name(version.main_module) || !moduleNames.includes(version.main_module))
    missing.push("entry_module");
  if (!modules.length || modules.some(module => {
    const bytes = module?.content_base64;
    return typeof bytes !== "string" || !base64.test(bytes) || Buffer.from(bytes, "base64").toString("base64") !== bytes;
  })) missing.push("module_bytes");
  if (!modules.length || modules.some(module => !name(module?.content_type)))
    missing.push("module_content_types");

  if (!/^\d{4}-\d{2}-\d{2}$/.test(version.compatibility_date ?? ""))
    missing.push("compatibility_date");
  if (!Array.isArray(version.compatibility_flags) || !version.compatibility_flags.every(name))
    missing.push("compatibility_flags");

  const bindings = new Map();
  for (const binding of Array.isArray(version.bindings) ? version.bindings : []) {
    if (!name(binding?.name) || !name(binding?.type) || bindings.has(binding.name)) {
      if (!missing.includes("binding_inventory")) missing.push("binding_inventory");
      continue;
    }
    bindings.set(binding.name, binding);
  }
  for (const [key, type] of preservationBindings) {
    if (bindings.get(key)?.type !== type) missing.push("binding:" + key);
  }

  const d1 = bindings.get("BOOKING_DB");
  const kv = bindings.get("GUESTY_TOKEN_KV");
  const rate = bindings.get("BOOKING_RATE_LIMITER");
  if (!name(d1?.database_id) && !name(d1?.id)) missing.push("binding_target:BOOKING_DB");
  if (!name(kv?.namespace_id) && !name(kv?.id)) missing.push("binding_target:GUESTY_TOKEN_KV");
  const rateNamespace = rate?.namespace_id ?? rate?.id;
  const integer = value => (typeof value === "number" || typeof value === "string") &&
    /^[1-9]\d*$/.test(String(value)) && Number.isSafeInteger(Number(value));
  if (!(name(rateNamespace) || integer(rateNamespace)) ||
      !integer(rate?.simple?.limit ?? rate?.limit) || !integer(rate?.simple?.period ?? rate?.period))
    missing.push("binding_target:BOOKING_RATE_LIMITER");

  return {complete: missing.length === 0, missing};
}

export function compatibilityFlagsReport(version) {
 const runtime=version.resources?.script_runtime;
 const date=runtime?.compatibility_date;
 if(typeof date!=="string"||!/^\d{4}-\d{2}-\d{2}$/.test(date))
  return {verified:false,reason:"runtime_date_unavailable"};
 const parsed=new Date(date);
 if(!Number.isFinite(parsed.getTime())||parsed.toISOString().slice(0,10)!==date)
  return {verified:false,reason:"runtime_date_invalid"};
 // The Get Worker Script Version contract omits this field when there are no explicit flags.
 const flags=Object.hasOwn(runtime,"compatibility_flags")?runtime.compatibility_flags:[];
 if(!Array.isArray(flags)||!flags.every(flag=>typeof flag==="string"&&/^[a-z][a-z0-9_]*$/.test(flag))||
    new Set(flags).size!==flags.length)
  return {verified:false,reason:"compatibility_flags_invalid"};
 return {verified:true,compatibilityDate:date,explicitFlags:[...flags]};
}

export async function inspectExactProductionArtifact({account,token,transport,reference,preservationOnly=false,compatibilityFlagsOnly=false}={}){
 if(!/^[0-9a-f]{32}$/i.test(account??"")||typeof token!=="string"||!token.trim()||typeof transport!=="function")
  throw Error("Missing credentials for exact-version read");
 const pinned=readReference(reference);
 const versionPath=(compatibilityFlagsOnly?"/workers/scripts/":"/workers/workers/")+WORKER+
  "/versions/"+REVIEW_VERSION;
 const url="https://api.cloudflare.com/client/v4/accounts/"+account+versionPath+
  (compatibilityFlagsOnly?"":"?include=modules");
 let response;
 try{
  response=await transport(url,{method:"GET",redirect:"error",headers:{Authorization:"Bearer "+token,Accept:"application/json"},
   signal:AbortSignal.timeout(30000)});
 }catch{throw Error("Exact-version metadata GET failed");}
 if(!response?.ok)throw Error("Exact-version metadata GET rejected");
 let payload;
 try{payload=await response.json();}catch{throw Error("Invalid exact-version response");}
 const version=payload?.result;
 if(payload?.success!==true||version?.id!==REVIEW_VERSION)
  throw Error("Exact production version identity could not be verified");
 if(compatibilityFlagsOnly)return compatibilityFlagsReport(version);
 if(preservationOnly)return preservationPreflight(version);
 const modules=moduleMap(version.modules,"content_base64",digestContent);
 if(!modules.has(version.main_module))throw Error("Deployed entry module missing");

 if(!Array.isArray(version.bindings))throw Error("Version binding metadata unavailable");
 const bindings=new Map();
 for(const binding of version.bindings){
  if(!name(binding?.name)||bindings.has(binding.name))throw Error("Invalid binding identity");
  bindings.set(binding.name,binding.type);
 }
 const secretBindings=[...bindings].filter(([,type])=>type==="secret_text")
  .map(([bindingName,type])=>({name:bindingName,type})).sort((a,b)=>a.name.localeCompare(b.name));
 const expectedSecrets=["GUESTY_WEBHOOK_SECRET","GUESTY_OPEN_API_CLIENT_ID","GUESTY_OPEN_API_CLIENT_SECRET"];
 const missingExpectedSecretBindings=expectedSecrets.filter(key=>bindings.get(key)!=="secret_text");
 const parity=pinned===undefined?"unverified_no_pinned_build":
  pinned.mainModule===version.main_module&&pinned.modules.size===modules.size&&
  [...pinned.modules].every(([key,digest])=>modules.get(key)===digest)?"match":"mismatch";
 return {
  worker:WORKER,version:REVIEW_VERSION,moduleCount:modules.size,parity,
  ...(pinned?{referenceBuildCommit:pinned.buildCommit}:{}),secretBindings,missingExpectedSecretBindings,
  documentedInheritanceSourceVersion:REVIEW_VERSION,secretPreservationVerified:false
 };
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const preservationOnly=process.argv[2]==="--preservation-preflight";
  const compatibilityFlagsOnly=process.argv[2]==="--compatibility-flags";
  const referencePath=preservationOnly||compatibilityFlagsOnly?undefined:process.argv[2];
  const reference=referencePath===undefined?undefined:JSON.parse(readFileSync(referencePath,"utf8"));
  const result=await inspectExactProductionArtifact({account:process.env.CLOUDFLARE_ACCOUNT_ID?.trim(),
   token:process.env.CLOUDFLARE_API_TOKEN,transport:fetch,reference,preservationOnly,compatibilityFlagsOnly});
  console.log(JSON.stringify(result));
  if(compatibilityFlagsOnly){
   if(!result.verified)process.exitCode=1;
  }else if(preservationOnly?!result.complete:result.parity==="mismatch"||result.missingExpectedSecretBindings.length){
   process.exitCode=1;
  }
 }catch(error){
  // Parsing errors can include file contents. Emit a fixed message for unexpected input failures.
  console.error(error instanceof SyntaxError?"Invalid pinned build JSON":error.code?"Pinned build reference could not be read":error.message);
  process.exitCode=1;
 }
}
