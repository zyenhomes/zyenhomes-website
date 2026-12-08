import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {compatibilityFlagsReport, preservationPreflight, REVIEW_VERSION} from "./inspect-exact-production-worker-modules-readonly.mjs";
import {activeDeployment, prepareProductionPreservation, productionPreservationReader} from "./dry-run-production-worker-preservation.mjs";

const UUID = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/;

function assertComparableBindings(version) {
  const comparableTypes=new Set(["plain_text","json","secret_text","d1","kv_namespace","ratelimit"]);
  assert.ok(version.bindings.every(binding=>comparableTypes.has(binding.type)),"unsupported binding metadata");
}

function resourceTarget({type, id, database_id, namespace_id, simple, limit, period}) {
  if(type==="d1")return database_id??id;
  if(type==="kv_namespace")return namespace_id??id;
  if(type==="ratelimit")return [
    String(namespace_id??id), Number(simple?.limit??limit), Number(simple?.period??period)
  ];
}

export async function verifyPreservationCandidate({read,script,versionPath,candidateId,version,plan}) {
  assertComparableBindings(version);
  const runtime=await read(script+"/versions/"+candidateId);
  assert.equal(runtime.id,candidateId);
  const evidence=compatibilityFlagsReport(runtime);
  assert.ok(evidence.verified);
  assert.equal(evidence.compatibilityDate,plan.compatibility_date);
  assert.deepEqual(evidence.explicitFlags,plan.compatibility_flags);

  const candidate=await read(versionPath+"/"+candidateId+"?include=modules");
  assert.equal(candidate.id,candidateId);
  assert.ok(preservationPreflight({...candidate,compatibility_flags:evidence.explicitFlags}).complete);
  assert.equal(candidate.main_module,plan.main_module);
  assert.equal(candidate.compatibility_date,plan.compatibility_date);
  if(Object.hasOwn(candidate,"compatibility_flags"))
    assert.deepEqual(candidate.compatibility_flags,plan.compatibility_flags);
  const moduleOrder=(a,b)=>a.name.localeCompare(b.name);
  assert.deepEqual(candidate.modules.map(({name,content_type,content_base64})=>
    ({name,content_type,content_base64})).sort(moduleOrder),[...plan.modules].sort(moduleOrder));

  const baseline=new Map(version.bindings.map(binding=>[binding.name,binding]));
  assert.equal(candidate.bindings.length,baseline.size);
  for(const binding of candidate.bindings){
    const original=baseline.get(binding.name);
    assert.equal(binding.type,original?.type);
    if(binding.type==="plain_text"||binding.type==="json"){
      if(binding.name==="GUESTY_WEBHOOKS_ENABLED")assert.equal(binding.text,"true");
      else if(binding.type==="plain_text")assert.equal(binding.text,original.text);
      else assert.deepEqual(binding.json,original.json);
    }
    assert.deepEqual(resourceTarget(binding),resourceTarget(original));
  }
}

export async function uploadProductionPreservation({account,token,transport,approval,sha}) {
  assert.ok(/^[a-f0-9]{40}$/.test(sha??"")&&approval==="UPLOAD_ONE_UNDEPLOYED_WORKER "+sha+" "+REVIEW_VERSION,
    "exact upload approval required");

  const options={account,token,transport};
  const {read,base,script}=productionPreservationReader(options);
  const {deployed,version,plan}=await prepareProductionPreservation(options);
  assertComparableBindings(version);
  const deployments=script+"/deployments";
  assert.equal(activeDeployment(await read(deployments)),deployed,"active deployment changed before upload");

  const versionPath="/workers/zyenhomes-booking-api/versions";
  let candidateId;
  try {
    const response=await transport(base+versionPath,{method:"POST",redirect:"error",signal:AbortSignal.timeout(30000),
      headers:{Authorization:"Bearer "+token,Accept:"application/json","Content-Type":"application/json"},
      body:JSON.stringify({...plan,annotations:{"workers/message":"Preservation candidate "+sha}})});
    assert.ok(response?.ok);
    const payload=await response.json();
    assert.ok(payload?.success===true&&UUID.test(payload.result?.id??"")&&payload.result.id!==REVIEW_VERSION);
    candidateId=payload.result.id;
  }catch{
    throw Error("candidate_upload_unconfirmed");
  }

  try {
    await verifyPreservationCandidate({read,script,versionPath,candidateId,version,plan});
    assert.equal(activeDeployment(await read(deployments)),deployed);
    return {candidateId,activeTrafficUnchanged:true,moduleBytesMatch:true,runtimeSettingsMatch:true,
      visibleBindingsMatch:true,webhookFlagOnly:true,secretValuesCompared:false};
  }catch{
    throw Error("candidate_verification_incomplete "+candidateId);
  }
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try {
  if(process.env.GITHUB_REPOSITORY!=="zyenhomes/zyenhomes-website"||
     process.env.GITHUB_REF!=="refs/heads/main"||process.env.GITHUB_EVENT_NAME!=="workflow_dispatch"||
     process.env.GITHUB_RUN_ATTEMPT!=="1"||process.env.GITHUB_SHA!==process.env.REVIEWED_COMMIT)
    throw Error("exact upload approval required");
  const result=await uploadProductionPreservation({account:process.env.CLOUDFLARE_ACCOUNT_ID?.trim(),
    token:process.env.CLOUDFLARE_API_TOKEN,transport:fetch,approval:process.env.UPLOAD_APPROVAL,sha:process.env.GITHUB_SHA});
  console.log(JSON.stringify(result));
 }catch(error){
  const message=error?.message??"";
  console.error(message==="candidate_upload_unconfirmed"||
    /^candidate_verification_incomplete [a-f0-9-]{36}$/.test(message)?message:"candidate_upload_blocked");
  process.exitCode=1;
 }
}
