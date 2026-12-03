import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { createProtectedOAuthProbeAdapters, oauthProbeVersionClaimRef } from "./isolated-oauth-probe-adapters.mjs";
import { deriveIsolatedOAuthIngress } from "./provision-isolated-oauth-ingress.mjs";
import { PROBE_SOURCE, PROBE_CHECKSUM } from "./plan-isolated-oauth-probe-upload.mjs";
import { TARGET } from "./nonblocking-upload-preflight.mjs";
import { DISABLED_ACTIVE } from "./controlled-activation-release-plan.mjs";
import { verifyRunnerPrivacy } from "./v2-handoff-privacy.mjs";

export const OAUTH_PROBE_CANDIDATE = "c3565320-9528-4369-b29c-887297b28607";
export const OAUTH_PROBE_START = "2026-12-03T15:00:00.000Z";
export const OAUTH_PROBE_CUTOFF = "2026-12-03T15:02:00.000Z";
const start = Date.parse(OAUTH_PROBE_START);
const plan = Object.freeze({
  worker: TARGET, baselineVersion: DISABLED_ACTIVE, source: PROBE_SOURCE, checksum: PROBE_CHECKSUM,
  claimRef: oauthProbeVersionClaimRef(OAUTH_PROBE_CANDIDATE, PROBE_CHECKSUM)
});

export function authorizeIsolatedOAuthProbe({ env, head }) {
  verifyRunnerPrivacy(env);
  const confirmation = ["RUN_ISOLATED_OAUTH_PROBE", head, OAUTH_PROBE_CANDIDATE,
    PROBE_CHECKSUM, OAUTH_PROBE_START, OAUTH_PROBE_CUTOFF].join(" ");
  if (env.GITHUB_REPOSITORY !== "zyenhomes/zyenhomes-website" ||
      env.GITHUB_REF !== "refs/heads/fast-track/nonblocking-inquiry" ||
      env.GITHUB_EVENT_NAME !== "workflow_dispatch" || env.GITHUB_RUN_ATTEMPT !== "1" ||
      !/^[a-f0-9]{40}$/.test(head ?? "") || env.GITHUB_SHA !== head || env.APPROVAL !== confirmation) {
    throw Error("oauth_probe_run_not_authorized");
  }
}

export async function runBoundOAuthProbe({ adapters, clock, sleep }) {
  const verifyBaseline = async () => {
    const traffic = await adapters.readDeployment(TARGET);
    if (traffic.version !== DISABLED_ACTIVE || traffic.percent !== 100 || traffic.probeEnabled !== false) {
      throw Error("oauth_probe_run_baseline_unverified");
    }
  };
  const now = clock();
  if (!Number.isFinite(now) || start - now > 600_000 || now + 20_000 >= Date.parse(OAUTH_PROBE_CUTOFF)) {
    throw Error("oauth_probe_run_outside_dispatch_window");
  }
  await verifyBaseline();
  const wait = start - clock();
  if (wait > 0) await sleep(wait);
  if (await adapters.claimOnce(plan.claimRef, plan.source) !== true) throw Error("oauth_probe_run_claim_unverified");
  try {
    await adapters.activate(plan);
    if ((await adapters.invokeOnce())?.success !== true) throw Error("oauth_probe_run_connectivity_unverified");
  } finally {
    try {
      await adapters.restore(TARGET, DISABLED_ACTIVE);
    } catch (error) {
      if (error.message !== "oauth_probe_cloudflare_request_failed") throw error;
    }
    await verifyBaseline();
  }
  return { connectivityVerified: true, restored: true, baselineVerified: true };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const env = process.env;
    const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    authorizeIsolatedOAuthProbe({ env, head });
    const approval = ["PROBE_ISOLATED_OAUTH", plan.source, plan.checksum,
      OAUTH_PROBE_CANDIDATE, OAUTH_PROBE_START, OAUTH_PROBE_CUTOFF].join(" ");
    const adapters = createProtectedOAuthProbeAdapters({
      account: env.CLOUDFLARE_ACCOUNT_ID, candidate: OAUTH_PROBE_CANDIDATE,
      start: OAUTH_PROBE_START, cutoff: OAUTH_PROBE_CUTOFF, plan, approval,
      dispatchHead: head, githubToken: env.GITHUB_TOKEN, cloudflareToken: env.CLOUDFLARE_ISOLATED_UPLOAD_TOKEN,
      ingressToken: deriveIsolatedOAuthIngress(env.ISOLATED_PRIVACY_RECOVERY_KEY), transport: fetch
    });
    console.log(JSON.stringify(await runBoundOAuthProbe({
      adapters, clock: Date.now, sleep: ms => new Promise(resolve => setTimeout(resolve, ms))
    })));
  } catch (error) {
    const code = error?.message;
    const safeCode = /^oauth_probe_[a-z_]+$/.test(code) ||
      /^oauth_probe_response_unrecognized status=(?:[1-5][0-9]{2}|unknown) type=(?:json|html|text|other|missing)$/.test(code);
    console.error(safeCode ? code : "oauth_probe_run_failed");
    process.exitCode = 1;
  }
}
