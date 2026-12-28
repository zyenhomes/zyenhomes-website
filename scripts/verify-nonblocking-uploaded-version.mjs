// Read-only reconciliation of the one already uploaded candidate. No deployment or upload.
import {pathToFileURL} from "node:url";
import {verifyCandidate,planUpload,FLAGS,DB,TARGET,BASELINE_VERSION} from "./nonblocking-upload-preflight.mjs";
export const EXISTING_CANDIDATE="673b1e7d-f603-4c4f-9564-c9901cc03717";
export async function verifyExisting({account,token,candidate,expectDeployed=false,transport=fetch,report=console.log}={}){
 if(candidate!==EXISTING_CANDIDATE||candidate===BASELINE_VERSION)throw Error("invalid_candidate_version");
 if(!/^[a-f0-9]{32}$/i.test(account??"")||!token)throw Error("missing_configuration");
 if(typeof expectDeployed!=="boolean")throw Error("invalid_deployment_expectation");
 const expectedActive=expectDeployed?candidate:BASELINE_VERSION;
 const root="https://api.cloudflare.com/client/v4/accounts/"+account;
 const worker="/workers/scripts/"+TARGET;
 async function get(label,path){
  const r=await transport(root+path,{method:"GET",redirect:"error",signal:AbortSignal.timeout(15000),headers:{Authorization:"Bearer "+token,Accept:"application/json"}});
  if(!r.ok)throw Error(label+" HTTP "+r.status);
  const j=await r.json();if(j.success!==true||!j.result)throw Error(label+" invalid response");return j.result;
 }
 async function traffic(){
  const d=await get("Deployments",worker+"/deployments");
  const rows=Array.isArray(d)?d:d.deployments;
  if(!Array.isArray(rows)||!rows.length)throw Error("missing_deployment");
  const latest=[...rows].sort((a,b)=>Date.parse(b.created_on)-Date.parse(a.created_on))[0];
  if(latest.versions?.length!==1||latest.versions[0].version_id!==expectedActive||latest.versions[0].percentage!==100)throw Error("active_traffic_mismatch");
  return JSON.stringify({id:latest.id,versions:latest.versions});
 }
 async function latestVersion(){
  const versions=await get("Versions",worker+"/versions");
  const list=Array.isArray(versions)?versions:versions.items;
  if(!Array.isArray(list)||!list.length)throw Error("missing_versions");
  const newest=[...list].sort((a,b)=>Date.parse(b.metadata?.created_on??b.created_on)-Date.parse(a.metadata?.created_on??a.created_on))[0];
  if(newest.id!==candidate)throw Error("candidate_not_latest");
 }
 async function bindings(id){
  const v=await get("Version "+id.slice(0,8),worker+"/versions/"+id);
  if(v.id!==id||!Array.isArray(v.resources?.bindings))throw Error("version_metadata_mismatch");
  return v.resources.bindings;
 }
 const db=await get("D1","/d1/database/"+DB);
 if(db.uuid!==DB||db.name!=="zyenhomes-booking-test")throw Error("database_mismatch");
 const before=await traffic();
 if(!expectDeployed)await latestVersion();
 // An active deployment is verified by traffic and exact version IDs.
 // Retrieve relevant versions directly; the version list can be a bounded page.
 const baseline=await bindings(BASELINE_VERSION),uploaded=await bindings(candidate);
 for(const b of [baseline,uploaded]){
  planUpload({worker:TARGET,bindings:b,activeVersion:BASELINE_VERSION,latestVersion:candidate,approvedLatestVersion:candidate});
  const databases=b.filter(x=>x.type==="d1");
  if(databases.length!==1||databases[0].name!=="ISOLATED_BOOKING_DB"||databases[0].id!==DB)throw Error("database_mismatch");
  for(const [name,value] of Object.entries(FLAGS)){
   const flag=b.find(x=>x.name===name);
   if(flag?.type!=="plain_text"||flag.text!==value)throw Error("unsafe_flag");
  }
 }
 verifyCandidate(baseline,uploaded);
 if(!expectDeployed)await latestVersion();
 if(await traffic()!==before)throw Error("deployment_changed");
 report("PASS: exact "+(expectDeployed?"deployed":"inactive")+" candidate "+candidate+" verified");
 report("PASS: active version "+expectedActive+" at 100%; recovery "+BASELINE_VERSION+" verified");
 report("PASS: isolated D1, Guesty account ID, disabled flags and baseline binding names/types verified");
 report("Secret values and uploaded code provenance are not verified by binding metadata.");
 return {candidate,active:expectedActive,deployed:expectDeployed};
}
if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 await verifyExisting({account:process.env.CLOUDFLARE_ACCOUNT_ID,token:process.env.CLOUDFLARE_API_TOKEN,candidate:process.env.APPROVED_CANDIDATE_VERSION,expectDeployed:process.env.EXPECTED_ACTIVE_CANDIDATE==="true"});
}
