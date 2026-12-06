import { createHash } from "node:crypto";
import { TARGET } from "./nonblocking-upload-preflight.mjs";
import { DISABLED_ACTIVE } from "./controlled-activation-release-plan.mjs";

export function planIsolatedOAuthProbe({ source, bundle }) {
  if (typeof source !== "string" || !/^[a-f0-9]{40}$/.test(source) ||
      !Buffer.isBuffer(bundle) || bundle.length === 0) throw Error("oauth_probe_artifact_invalid");
  const checksum = createHash("sha256").update(bundle).digest("hex");
  return Object.freeze({
    source, checksum, byteLength: bundle.length, worker: TARGET, baselineVersion: DISABLED_ACTIVE,
    claimRef: "refs/tags/isolated-oauth-probe-" + source + "-" + checksum,
    executionAuthorized: false
  });
}

export async function rehearseIsolatedOAuthProbe({ source, bundle, adapters }) {
  const plan = planIsolatedOAuthProbe({ source, bundle });
  const readBaseline = async () => {
    const state = await adapters.readDeployment(plan.worker);
    if (state?.version !== plan.baselineVersion || state.percent !== 100 || state.probeEnabled !== false) {
      throw Error("oauth_probe_baseline_unverified");
    }
  };
  await readBaseline();
  // A real claim must be durable and atomic. Rehearsal adapters simulate it.
  if (await adapters.claimOnce(plan.claimRef, plan.source) !== true) {
    throw Error("oauth_probe_claim_unverified");
  }
  try {
    await adapters.activate(plan);
    const result = await adapters.invokeOnce(plan);
    if (result?.success !== true) throw Error("oauth_probe_connectivity_unverified");
  } finally {
    // Activation may have taken effect even if its response was lost.
    // The authoritative readback decides whether rollback succeeded.
    try {
      await adapters.restore(plan.worker, plan.baselineVersion);
    } catch {
      // A successful restoration may also have an ambiguous response.
    }
    await readBaseline();
  }
  return { connectivityRehearsed: true, baselineVerified: true, executionAuthorized: false };
}
