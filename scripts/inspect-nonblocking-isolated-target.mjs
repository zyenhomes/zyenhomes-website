// GET only; report statuses and version IDs, never binding values or credentials.
import {pathToFileURL} from "node:url";
import {TARGET,DB,FLAGS,BASELINE_VERSION,PREVIOUS_VERSION,planUpload} from "./nonblocking-upload-preflight.mjs";
export async function diagnose({account,token,transport=fetch,report=console.log}={}){
 if(!/^[a-f0-9]{32}$/i.test(account??"")||!token)throw Error("missing_configuration");
 const worker="/workers/scripts/"+TARGET;
 async function get(label,path){
  const r=await transport("https://api.cloudflare.com/client/v4/accounts/"+account+path,{method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),headers:{Authorization:"Bearer "+token,Accept:"application/json"}});
  let j;try{j=await r.json()}catch{}
  const codes=Array.isArray(j?.errors)?j.errors.map(e=>e.code).filter(Number.isSafeInteger):[];
  const ok=r.ok&&j?.success===true&&!!j.result;
  report(label+": HTTP "+r.status+"; API codes "+(codes.join(",")||"none")+"; "+(ok?"OK":"FAILED"));
  if(!ok)throw Error("inspection_failed");
  return j.result;
 }
 try{
  const db=await get("D1 metadata","/d1/database/"+DB);
  if(db.uuid!==DB||db.name!=="zyenhomes-booking-test")throw Error("database_mismatch");
  const d=await get("Worker deployments",worker+"/deployments");
  const deployments=Array.isArray(d)?d:d.deployments;
  if(!Array.isArray(deployments)||!deployments.length)throw Error("missing_deployment");
  const traffic=[...deployments].sort((a,b)=>Date.parse(b.created_on)-Date.parse(a.created_on))[0].versions;
  if(traffic?.length!==1||traffic[0].percentage!==100||traffic[0].version_id!==BASELINE_VERSION)throw Error("active_baseline_mismatch");
  const v=await get("Worker versions",worker+"/versions");
  const versions=Array.isArray(v)?v:v.items;
  if(!Array.isArray(versions)||!versions.length)throw Error("missing_versions");
  const newest=[...versions].sort((a,b)=>Date.parse(b.metadata?.created_on??b.created_on)-Date.parse(a.metadata?.created_on??a.created_on))[0];
  if(newest.id!==BASELINE_VERSION)throw Error("latest_baseline_mismatch");
  const baseline=await get("Active and recovery version",worker+"/versions/"+BASELINE_VERSION);
  if(baseline.id!==BASELINE_VERSION)throw Error("version_mismatch");
  const bindings=baseline.resources?.bindings;
  planUpload({worker:TARGET,bindings,activeVersion:BASELINE_VERSION,latestVersion:newest.id});
  const dbs=bindings.filter(b=>b.type==="d1");
  if(dbs.length!==1||dbs[0].name!=="ISOLATED_BOOKING_DB"||dbs[0].id!==DB)throw Error("database_mismatch");
  for(const [name,value] of Object.entries(FLAGS)){
   const binding=bindings.find(b=>b.name===name);
   if(binding?.type!=="plain_text"||binding.text!==value)throw Error("unsafe_recovery_flags");
  }
  const previous=await get("Previous historical version",worker+"/versions/"+PREVIOUS_VERSION);
  if(previous.id!==PREVIOUS_VERSION)throw Error("previous_version_mismatch");
  report("PASS: active and latest version "+BASELINE_VERSION+" at 100%; recovery bindings and disabled flags verified");
  report("PASS: previous version exists (not approved as recovery): "+PREVIOUS_VERSION);
  return true;
 }catch(e){report("FAILED: "+(e instanceof Error&&/^[a-z_]+$/.test(e.message)?e.message:"inspection_failed"));return false;}
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 if(!await diagnose({account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN}))process.exitCode=1;
}
