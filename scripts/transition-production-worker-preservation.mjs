import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {REVIEW_VERSION} from "./inspect-exact-production-worker-modules-readonly.mjs";
import {activeDeployment,prepareProductionPreservation,productionPreservationReader} from "./dry-run-production-worker-preservation.mjs";
import {verifyPreservationCandidate} from "./upload-production-worker-preservation.mjs";

export const CANDIDATE_VERSION="e843554a-3d79-4298-8ddc-bbef21c31c53";
const ACTIONS={promote:"PROMOTE_REVIEWED_WORKER",rollback:"ROLL_BACK_REVIEWED_WORKER"};

export async function transitionProductionWorker({action,approval,sha,...options}){
 assert.ok(Object.hasOwn(ACTIONS,action)&&/^[a-f0-9]{40}$/.test(sha??"")&&
  approval===[ACTIONS[action],sha,CANDIDATE_VERSION,REVIEW_VERSION].join(" "),
 "exact transition approval required");
 const from=action==="promote"?REVIEW_VERSION:CANDIDATE_VERSION;
 const to=action==="promote"?CANDIDATE_VERSION:REVIEW_VERSION;
 const {read,base,script}=productionPreservationReader(options);
 const {deployed,version,plan}=await prepareProductionPreservation(options,from);
 const deployments=script+"/deployments";
 const versionPath="/workers/zyenhomes-booking-api/versions";
 await verifyPreservationCandidate({read,script,versionPath,candidateId:CANDIDATE_VERSION,version,plan});
 assert.equal(activeDeployment(await read(deployments),from),deployed,"baseline changed before transition");

 try {
  const response=await options.transport(base+deployments,{method:"POST",redirect:"error",
   signal:AbortSignal.timeout(30000),headers:{Authorization:"Bearer "+options.token,
    Accept:"application/json","Content-Type":"application/json"},
   body:JSON.stringify({strategy:"percentage",versions:[{version_id:to,percentage:100}]})});
  assert.ok(response?.ok);
  const payload=await response.json();
  assert.ok(payload?.success===true&&typeof payload.result?.id==="string"&&payload.result.id&&payload.result.id!==deployed);
  assert.equal(activeDeployment(await read(deployments),to),payload.result.id);

  if(action==="promote")
   await verifyPreservationCandidate({read,script,versionPath,candidateId:CANDIDATE_VERSION,version,plan});
  else{
   const current=await prepareProductionPreservation(options);
   assert.equal(current.deployed,payload.result.id);
   assert.deepEqual(current.plan,plan);
  }
  assert.equal(activeDeployment(await read(deployments),to),payload.result.id);
  return {action,activeVersion:to,trafficPercentage:100,bookingRequestsEnabled:false,
   webhookEnabled:action==="promote"};
 }catch{
  throw Error("transition_unconfirmed_reconcile_read_only");
 }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try{
  if(process.env.GITHUB_REPOSITORY!=="zyenhomes/zyenhomes-website"||
     process.env.GITHUB_REF!=="refs/heads/main"||process.env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
     process.env.GITHUB_RUN_ATTEMPT!=="1"||process.env.GITHUB_SHA!==process.env.REVIEWED_COMMIT)
   throw Error("exact transition approval required");
  const report=await transitionProductionWorker({action:process.env.TRANSITION_ACTION,
   approval:process.env.TRANSITION_APPROVAL,sha:process.env.GITHUB_SHA,
   account:process.env.CLOUDFLARE_ACCOUNT_ID?.trim(),token:process.env.CLOUDFLARE_API_TOKEN,transport:fetch});
  console.log(JSON.stringify(report));
 }catch(error){
  console.error(error?.message==="transition_unconfirmed_reconcile_read_only"?error.message:"transition_blocked_before_write");
  process.exitCode=1;
 }
}
