// Production metadata review only. The current active version is the proposed rollback target.
import {createHash} from "node:crypto";
import {pathToFileURL} from "node:url";

const uuid=/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const worker="zyenhomes-booking-api";
const flags=["BOOKING_REQUESTS_ENABLED","GUESTY_WEBHOOKS_ENABLED"];
const requiredTypes={
 GUESTY_WEBHOOK_SECRET:"secret_text",BOOKING_DB:"d1",GUESTY_TOKEN_KV:"kv_namespace",BOOKING_RATE_LIMITER:"ratelimit",
 BOOKING_REQUESTS_ENABLED:"plain_text",GUESTY_WEBHOOKS_ENABLED:"plain_text"
};
const d1="6669a8ef-2b3b-41d0-ad24-4e881873bd2e";
const kv="f8be7cfd423f45ef90f9dccc1f4d232a";

function activeDeployment(history,expected){
 const rows=Array.isArray(history)?history:history?.deployments;
 if(!Array.isArray(rows)||!rows.length||rows.some(row=>!Number.isFinite(Date.parse(row?.created_on))))
  throw Error("Production deployment history unavailable");
 const [current,next]=[...rows].sort((a,b)=>Date.parse(b.created_on)-Date.parse(a.created_on));
 if(!uuid.test(current.id??"")||Date.parse(current.created_on)===Date.parse(next?.created_on)||
    current.versions?.length!==1||current.versions[0]?.version_id!==expected||
    ![100,"100"].includes(current.versions[0]?.percentage))
  throw Error("Active production version or 100% traffic differs from expected");
 return current.id;
}

function verifyTarget(name,expected,values){
 const present=values.filter(value=>value!==undefined&&value!==null);
 if(present.some(value=>String(value)!==expected))throw Error("Production binding target mismatch: "+name);
 return present.length?"match":"unavailable";
}

export async function inspectProductionBaseline({account,token,expected,transport}={}){
 if(!/^[0-9a-f]{32}$/i.test(account??"")||!token||!uuid.test(expected??"")||typeof transport!=="function")
  throw Error("Invalid read-only baseline inputs");
 const base="https://api.cloudflare.com/client/v4/accounts/"+account+"/workers/scripts/"+worker;
 async function read(path){
  let response;
  try{
   response=await transport(base+path,{method:"GET",redirect:"error",
    headers:{Authorization:"Bearer "+token,Accept:"application/json"},signal:AbortSignal.timeout(15000)});
  }catch{throw Error("Cloudflare metadata GET failed");}
  if(!response?.ok)throw Error("Cloudflare metadata GET rejected");
  let body;
  try{body=await response.json();}catch{throw Error("Unexpected Cloudflare metadata response");}
  if(body?.success!==true||!body.result)throw Error("Unexpected Cloudflare metadata response");
  return body.result;
 }
 const deployment=activeDeployment(await read("/deployments"),expected);
 const version=await read("/versions/"+encodeURIComponent(expected));
 if(version.id!==expected)throw Error("Exact production rollback version metadata unavailable");
 const {bindings,script,script_runtime:runtime}=version.resources??{};
 if(!Array.isArray(bindings)||bindings.some(binding=>typeof binding?.name!=="string"))
  throw Error("Production binding metadata unavailable");
 const byName=new Map(bindings.map(binding=>[binding.name,binding]));
 if(byName.size!==bindings.length)throw Error("Duplicate production binding names");
 for(const [name,type] of Object.entries(requiredTypes))
  if(byName.get(name)?.type!==type)throw Error("Missing or unexpected production binding type: "+name);
 for(const name of flags)
  if(byName.get(name).text!=="false")throw Error("Production flag is not disabled: "+name);
 const database=byName.get("BOOKING_DB"),namespace=byName.get("GUESTY_TOKEN_KV"),rate=byName.get("BOOKING_RATE_LIMITER");
 const targets={
  d1:verifyTarget("BOOKING_DB",d1,[database.id,database.database_id]),
  kv:verifyTarget("GUESTY_TOKEN_KV",kv,[namespace.id,namespace.namespace_id]),
  rateNamespace:verifyTarget("BOOKING_RATE_LIMITER namespace","1001",[rate.id,rate.namespace_id]),
  rateLimit:verifyTarget("BOOKING_RATE_LIMITER limit","10",[rate.limit,rate.simple?.limit]),
  ratePeriod:verifyTarget("BOOKING_RATE_LIMITER period","60",[rate.period,rate.simple?.period])
 };
 if(activeDeployment(await read("/deployments"),expected)!==deployment)
  throw Error("Production deployment changed during baseline review");
 return Object.freeze({
  worker,activeVersion:expected,proposedRollbackVersion:expected,trafficPercent:100,
  bookingRequestsEnabled:false,guestyWebhooksEnabled:false,requiredBindingTypesVerified:true,targets,
  scriptEtagDigest:typeof script?.etag==="string"&&script.etag.trim()?createHash("sha256").update(script.etag).digest("hex"):null,
  compatibilityDateAvailable:/^\d{4}-\d{2}-\d{2}$/.test(runtime?.compatibility_date??""),
  compatibilityFlagsAvailable:Array.isArray(runtime?.compatibility_flags)&&runtime.compatibility_flags.every(flag=>typeof flag==="string"),
  secretValuesVerified:false,rollbackExecuted:false
 });
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  const evidence=await inspectProductionBaseline({account:process.env.CLOUDFLARE_ACCOUNT_ID?.trim(),
   token:process.env.CLOUDFLARE_API_TOKEN,expected:process.env.EXPECTED_ACTIVE_VERSION_ID,transport:fetch});
  console.log(JSON.stringify(evidence));
 }catch(error){
  console.error(error.message);
  process.exitCode=1;
 }
}
