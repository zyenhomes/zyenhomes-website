import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { createProtectedOAuthProbeAdapters, oauthProbeVersionClaimRef } from "./isolated-oauth-probe-adapters.mjs";
import { PROBE_SOURCE, PROBE_CHECKSUM } from "./plan-isolated-oauth-probe-upload.mjs";
import { TARGET } from "./nonblocking-upload-preflight.mjs";
import { DISABLED_ACTIVE } from "./controlled-activation-release-plan.mjs";
import { verifyRunnerPrivacy } from "./v2-handoff-privacy.mjs";
import { authorizeIsolatedOAuthProbe } from "./run-isolated-oauth-probe.mjs";

export async function recoverIsolatedOAuthProbe({ env, head, transport }) {
  verifyRunnerPrivacy(env);
  const [command, authorizedHead, candidate, fourth, fifth, sixth] = (env.APPROVAL ?? "").split(" ");
  const automatic = command === "RUN_ISOLATED_OAUTH_PROBE";
  const [start, cutoff] = automatic ? [fifth, sixth] : [fourth, fifth];
  if (automatic) authorizeIsolatedOAuthProbe({ env, head });
  else if (env.GITHUB_REPOSITORY !== "zyenhomes/zyenhomes-website" ||
      env.GITHUB_REF !== "refs/heads/fast-track/nonblocking-inquiry" ||
      env.GITHUB_EVENT_NAME !== "workflow_dispatch" || env.GITHUB_SHA !== head ||
      !/^[a-f0-9]{40}$/.test(head ?? "") || authorizedHead !== head ||
      command !== "RECOVER_ISOLATED_OAUTH_PROBE" ||
      env.APPROVAL !== [command, head, candidate, start, cutoff].join(" ")) {
    throw Error("oauth_probe_recovery_not_authorized");
  }
  const plan = {
    worker: TARGET, baselineVersion: DISABLED_ACTIVE, source: PROBE_SOURCE, checksum: PROBE_CHECKSUM,
    claimRef: oauthProbeVersionClaimRef(candidate, PROBE_CHECKSUM)
  };
  const adapters = createProtectedOAuthProbeAdapters({
    account: env.CLOUDFLARE_ACCOUNT_ID, cloudflareToken: env.CLOUDFLARE_ISOLATED_UPLOAD_TOKEN,
    plan, candidate, start, cutoff, transport,
    approval: ["RECOVER_ISOLATED_OAUTH_PROBE", plan.source, plan.checksum, candidate, start, cutoff].join(" ")
  });
  try {
    await adapters.restore(TARGET, DISABLED_ACTIVE);
  } catch (error) {
    // Only reconcile an ambiguous provider response. Never ignore state conflicts.
    if (error.message !== "oauth_probe_cloudflare_request_failed") throw error;
  }
  const state = await adapters.readDeployment(TARGET);
  if (state.version !== DISABLED_ACTIVE || state.percent !== 100 || state.probeEnabled !== false) {
    throw Error("oauth_probe_recovery_unverified");
  }
  return { restored: true, baselineVerified: true };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    console.log(JSON.stringify(await recoverIsolatedOAuthProbe({ env: process.env, head, transport: fetch })));
  } catch {
    console.error("oauth_probe_recovery_failed");
    process.exitCode = 1;
  }
}
