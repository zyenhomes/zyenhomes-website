import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { TARGET } from "./nonblocking-upload-preflight.mjs";
import { DISABLED_ACTIVE } from "./controlled-activation-release-plan.mjs";
import { SECRET_SOURCE } from "./controlled-activation-artifact.mjs";
import { verifyV2Receipt } from "./v2-version-artifact.mjs";
import { verifyRunnerPrivacy } from "./v2-handoff-privacy.mjs";
import { planIsolatedOAuthProbeUpload, PROBE_SOURCE, PROBE_CHECKSUM } from "./plan-isolated-oauth-probe-upload.mjs";

export const INGRESS_VERSION = "71f1b61b-f748-4942-86dc-20aa8a9e3099";
const repository = "zyenhomes/zyenhomes-website";
const isVersion = value => typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);

export async function uploadIsolatedOAuthProbe({ env, head, bundle, transport, clock = Date.now }) {
  verifyRunnerPrivacy(env);
  const [command, pinnedHead, checksum, start, cutoff] = (env.APPROVAL ?? "").split(" ");
  const account = env.CLOUDFLARE_ACCOUNT_ID;
  const cloudflareToken = env.CLOUDFLARE_ISOLATED_UPLOAD_TOKEN;
  const githubToken = env.GITHUB_TOKEN;
  if (command !== "UPLOAD_ISOLATED_OAUTH_PROBE" || pinnedHead !== head || checksum !== PROBE_CHECKSUM ||
      env.APPROVAL !== [command, head, checksum, start, cutoff].join(" ") ||
      !/^[a-f0-9]{40}$/.test(head ?? "") || env.GITHUB_SHA !== head || env.GITHUB_REPOSITORY !== repository ||
      env.GITHUB_REF !== "refs/heads/fast-track/nonblocking-inquiry" || env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
      env.GITHUB_RUN_ATTEMPT !== "1" || !/^[a-f0-9]{32}$/.test(account ?? "") ||
      !cloudflareToken || !githubToken || typeof transport !== "function") {
    throw Error("oauth_probe_upload_not_authorized");
  }

  const root = "https://api.cloudflare.com/client/v4/accounts/" + account + "/workers";
  const script = root + "/scripts/" + TARGET;
  async function request(url, token, method = "GET", body) {
    try {
      const headers = { Authorization: "Bearer " + token, Accept: "application/json" };
      if (body) headers["Content-Type"] = "application/json";
      const response = await transport(url, {
        method, headers, body: body ? JSON.stringify(body) : undefined,
        redirect: "error", signal: AbortSignal.timeout(20_000)
      });
      const result = await response.json();
      if (!response.ok) throw Error();
      return { status: response.status, result };
    } catch {
      throw Error("oauth_probe_upload_request_failed");
    }
  }
  async function cf(url, method, body) {
    const { result } = await request(url, cloudflareToken, method, body);
    if (result?.success !== true || !result.result) throw Error("oauth_probe_upload_request_unverified");
    return result.result;
  }

  async function activeDeployment() {
    const result = await cf(script + "/deployments");
    const rows = Array.isArray(result) ? result : result.deployments;
    if (!Array.isArray(rows) || rows.some(row => !row?.id || !Number.isFinite(Date.parse(row.created_on)))) {
      throw Error("oauth_probe_upload_traffic_unverified");
    }
    const [latest, previous] = [...rows].sort((left, right) => Date.parse(right.created_on) - Date.parse(left.created_on));
    if (!latest || Date.parse(latest.created_on) === Date.parse(previous?.created_on) ||
        latest.versions?.length !== 1 || latest.versions[0]?.version_id !== DISABLED_ACTIVE ||
        latest.versions[0]?.percentage !== 100) throw Error("oauth_probe_upload_traffic_unverified");
    return latest.id;
  }

  const before = await activeDeployment();
  const [oauthSource, ingressSource] = await Promise.all([SECRET_SOURCE, INGRESS_VERSION].map(async id => ({
    worker: TARGET, version: await cf(script + "/versions/" + id)
  })));
  const plan = planIsolatedOAuthProbeUpload({
    account, source: PROBE_SOURCE, bundle, start, cutoff, now: clock(), oauthSource, ingressSource,
    approvedIngressVersion: INGRESS_VERSION
  });
  const windowId = createHash("sha256").update(JSON.stringify([start, cutoff])).digest("hex");
  const claim = "refs/tags/isolated-oauth-probe-upload-" + PROBE_CHECKSUM + "-" + windowId;
  const tag = await request("https://api.github.com/repos/" + repository + "/git/refs", githubToken, "POST", {
    ref: claim, sha: head
  });
  if (tag.status !== 201 || tag.result.ref !== claim || tag.result.object?.sha !== head ||
      tag.result.object?.type !== "commit") throw Error("oauth_probe_upload_claim_unverified");
  if (await activeDeployment() !== before) throw Error("oauth_probe_upload_traffic_changed");
  if (clock() >= Date.parse(start)) throw Error("oauth_probe_upload_window_changed");
  let candidate;
  try {
    const created = await cf(plan.url, "POST", plan.body);
    candidate = created.id;
    if (!isVersion(candidate) || [DISABLED_ACTIVE, SECRET_SOURCE, INGRESS_VERSION].includes(candidate)) {
      throw Error("oauth_probe_uploaded_id_unverified");
    }
    const metadata = await cf(root + "/workers/" + TARGET + "/versions/" + candidate + "?include=modules");
    verifyV2Receipt({ version: metadata, plan, candidate });
  } finally {
    if (await activeDeployment() !== before) throw Error("oauth_probe_upload_traffic_changed");
  }
  return { worker: TARGET, candidate, checksum, start, cutoff, deployed: false,
    activeVersion: DISABLED_ACTIVE, trafficUnchanged: true };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    const report = await uploadIsolatedOAuthProbe({
      env: process.env, head, bundle: readFileSync(process.argv[2]), transport: fetch
    });
    console.log(JSON.stringify(report));
  } catch (error) {
    console.error(/^oauth_probe_[a-z_]+$/.test(error?.message) ? error.message : "oauth_probe_upload_failed");
    process.exitCode = 1;
  }
}
