import assert from "node:assert/strict";
import {pathToFileURL} from "node:url";
import {compatibilityFlagsReport, preservationPreflight, REVIEW_VERSION} from "./inspect-exact-production-worker-modules-readonly.mjs";
import {planProductionWorkerPreservation} from "./plan-production-worker-preservation.mjs";

const WORKER = "zyenhomes-booking-api";

export function activeDeployment(result, expectedVersion=REVIEW_VERSION) {
  const rows = Array.isArray(result) ? result : result?.deployments;
  assert.ok(Array.isArray(rows) && rows.length &&
    rows.every(row => Number.isFinite(Date.parse(row?.created_on))), "deployment history unavailable");
  const [active, prior] = [...rows].sort((a, b) => Date.parse(b.created_on) - Date.parse(a.created_on));
  assert.ok(typeof active.id === "string" && active.id &&
    (!prior || Date.parse(active.created_on) > Date.parse(prior.created_on)), "active deployment ambiguous");
  assert.ok(Array.isArray(active.versions) && active.versions.length === 1 &&
    active.versions[0]?.version_id === expectedVersion && active.versions[0]?.percentage === 100,
  "active version or traffic changed");
  return active.id;
}

export function productionPreservationReader({account, token, transport}) {
  assert.ok(/^[a-f0-9]{32}$/i.test(account ?? "") && typeof token === "string" && token.trim() &&
    typeof transport === "function", "read-only credentials unavailable");
  const base = "https://api.cloudflare.com/client/v4/accounts/" + account + "/workers";
  const script = "/scripts/" + WORKER;
  const suffix = "/versions/" + REVIEW_VERSION;
  async function read(path) {
    const response = await transport(base + path, {method:"GET", redirect:"error",
      signal:AbortSignal.timeout(15000), headers:{Authorization:"Bearer " + token, Accept:"application/json"}});
    assert.ok(response?.ok, "metadata GET failed");
    const payload = await response.json();
    assert.ok(payload?.success === true && payload.result, "metadata response invalid");
    return payload.result;
  }

  return {read, base, script, suffix};
}

export async function prepareProductionPreservation(options, expectedActive=REVIEW_VERSION) {
  const {read, script, suffix} = productionPreservationReader(options);
  const deployed = activeDeployment(await read(script + "/deployments"), expectedActive);
  const runtime = await read(script + suffix);
  assert.equal(runtime.id, REVIEW_VERSION, "runtime version changed");
  const evidence = compatibilityFlagsReport(runtime);
  assert.ok(evidence.verified, "runtime metadata unavailable");
  const version = await read("/workers/" + WORKER + suffix + "?include=modules");
  assert.equal(version.id, REVIEW_VERSION, "module version changed");
  assert.ok(preservationPreflight({...version, compatibility_flags: evidence.explicitFlags}).complete,
    "preservation inputs incomplete");
  const plan = planProductionWorkerPreservation(version, {...evidence, version:runtime.id});
  assert.deepEqual(plan.modules, version.modules.map(({name,content_type,content_base64})=>
    ({name,content_type,content_base64})));
  assert.equal(plan.main_module, version.main_module);
  assert.equal(plan.compatibility_date, evidence.compatibilityDate);
  assert.deepEqual(plan.compatibility_flags, evidence.explicitFlags);
  assert.deepEqual(plan.bindings, version.bindings.map(({name})=>{
    if(name==="GUESTY_WEBHOOKS_ENABLED")return {name,type:"plain_text",text:"true"};
    if(name==="BOOKING_REQUESTS_ENABLED")return {name,type:"plain_text",text:"false"};
    return {name,type:"inherit",version_id:REVIEW_VERSION};
  }));
  return {deployed, version, plan};
}

export async function dryRunProductionWorkerPreservation(options) {
  const {read, script} = productionPreservationReader(options);
  const {deployed} = await prepareProductionPreservation(options);
  assert.equal(activeDeployment(await read(script + "/deployments")), deployed, "active deployment changed during dry run");
  return {activeVersionVerified:true, moduleBytesPreserved:true, runtimeSettingsPreserved:true,
    bindingReferencesPinned:true, webhookFlagOnly:true};
}

if(process.argv[1]&&import.meta.url===pathToFileURL(process.argv[1]).href){
 try {
  const report=await dryRunProductionWorkerPreservation({account:process.env.CLOUDFLARE_ACCOUNT_ID?.trim(),
   token:process.env.CLOUDFLARE_API_TOKEN,transport:fetch});
  console.log(JSON.stringify(report));
 } catch {
  console.error("Preservation dry run blocked by metadata or baseline verification.");
  process.exitCode=1;
 }
}
