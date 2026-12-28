import { hkdfSync } from "node:crypto";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { inspectOAuthProbeBindings } from "./inspect-isolated-oauth-probe-bindings.mjs";
import { TARGET } from "./nonblocking-upload-preflight.mjs";
import { DISABLED_ACTIVE } from "./controlled-activation-release-plan.mjs";
import { verifyRunnerPrivacy } from "./v2-handoff-privacy.mjs";

const repo = "zyenhomes/zyenhomes-website";
const binding = "GUESTY_ISOLATED_OAUTH_PROBE_TOKEN";
const claim = "refs/tags/isolated-oauth-ingress-v1-consumed";
const entry = "disabled-oauth-ingress-carrier.js";
const carrier = "export default { fetch() { return new Response(null, { status: 404 }); } };\n";
const isVersion = value => typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);

export function deriveIsolatedOAuthIngress(recoveryKey) {
  const key = recoveryKey?.trim().toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(key ?? "")) throw Error("oauth_ingress_root_key_invalid");
  return Buffer.from(hkdfSync("sha256", Buffer.from(key, "hex"), Buffer.from(TARGET),
    Buffer.from("zyenhomes/isolated-oauth-ingress/v1"), 32)).toString("hex");
}

export async function provisionIsolatedOAuthIngress({ env, head, transport }) {
  verifyRunnerPrivacy(env);
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_ISOLATED_UPLOAD_TOKEN: token, GITHUB_TOKEN } = env;
  if (!/^[a-f0-9]{40}$/.test(head ?? "") || env.GITHUB_SHA !== head ||
      env.GITHUB_REPOSITORY !== repo || env.GITHUB_REF !== "refs/heads/fast-track/nonblocking-inquiry" ||
      env.GITHUB_EVENT_NAME !== "workflow_dispatch" || env.GITHUB_RUN_ATTEMPT !== "1" ||
      env.APPROVAL !== "PROVISION_ISOLATED_OAUTH_INGRESS " + head || !/^[a-f0-9]{32}$/.test(account ?? "") ||
      !token || !GITHUB_TOKEN || typeof transport !== "function") throw Error("oauth_ingress_not_authorized");
  const ingress = deriveIsolatedOAuthIngress(env.ISOLATED_PRIVACY_RECOVERY_KEY);
  const root = "https://api.cloudflare.com/client/v4/accounts/" + account + "/workers";
  const script = root + "/scripts/" + TARGET;
  const versions = root + "/workers/" + TARGET + "/versions";
  async function request(url, key, method = "GET", body) {
    try {
      const headers = { Authorization: "Bearer " + key, Accept: "application/json" };
      if (body) headers["Content-Type"] = "application/json";
      const response = await transport(url, {
        method, headers, body: body ? JSON.stringify(body) : undefined,
        redirect: "error", signal: AbortSignal.timeout(20_000)
      });
      const data = await response.json();
      if (!response.ok) throw Error();
      return { status: response.status, data };
    } catch {
      throw Error("oauth_ingress_request_failed");
    }
  }

  async function cloudflare(url, method, body) {
    const { data } = await request(url, token, method, body);
    if (data?.success !== true || !data.result) throw Error("oauth_ingress_request_unverified");
    return data.result;
  }

  async function traffic() {
    const result = await cloudflare(script + "/deployments");
    const rows = Array.isArray(result) ? result : result.deployments;
    if (!Array.isArray(rows) || !rows.length ||
        rows.some(row => typeof row?.id !== "string" || !Number.isFinite(Date.parse(row.created_on)))) {
      throw Error("oauth_ingress_traffic_unverified");
    }
    const [latest, previous] = [...rows].sort((left, right) => Date.parse(right.created_on) - Date.parse(left.created_on));
    if (Date.parse(latest.created_on) === Date.parse(previous?.created_on) ||
        latest.versions?.length !== 1 || latest.versions[0]?.version_id !== DISABLED_ACTIVE ||
        latest.versions[0]?.percentage !== 100) throw Error("oauth_ingress_traffic_unverified");
    return latest.id;
  }

  const report = await inspectOAuthProbeBindings({
    env: { ...env, APPROVAL: "INSPECT_ISOLATED_OAUTH_PROBE_BINDINGS " + head }, head, transport
  });
  if (report.additionalPages !== false || report.unverifiedVersionIds.length || report.ingressBindingMatches.length) {
    throw Error("oauth_ingress_existing_binding_unverified");
  }
  const activeDeployment = await traffic();
  const tag = await request("https://api.github.com/repos/" + repo + "/git/refs", GITHUB_TOKEN, "POST", {
    ref: claim, sha: head
  });
  if (tag.status !== 201 || tag.data?.ref !== claim || tag.data.object?.sha !== head ||
      tag.data.object?.type !== "commit") throw Error("oauth_ingress_claim_unverified");
  if (await traffic() !== activeDeployment) throw Error("oauth_ingress_traffic_changed");

  let versionId;
  try {
    const created = await cloudflare(versions + "?deploy=false", "POST", {
      annotations: { "workers/tag": "isolated-oauth-ingress-v1", "workers/message": "Disabled ingress binding carrier" },
      main_module: entry,
      compatibility_date: "2026-10-24",
      bindings: [{ name: binding, type: "secret_text", text: ingress }],
      modules: [{ name: entry, content_type: "application/javascript+module",
        content_base64: Buffer.from(carrier).toString("base64") }]
    });
    if (!isVersion(created.id) || created.id === DISABLED_ACTIVE) throw Error("oauth_ingress_version_unverified");
    versionId = created.id;
    const metadata = await cloudflare(script + "/versions/" + versionId);
    const bindings = metadata.resources?.bindings;
    if (metadata.id !== versionId || !Array.isArray(bindings) || bindings.length !== 1 ||
        bindings[0]?.name !== binding || bindings[0]?.type !== "secret_text") {
      throw Error("oauth_ingress_binding_unverified");
    }
  } finally {
    if (await traffic() !== activeDeployment) throw Error("oauth_ingress_traffic_changed");
  }
  return { worker: TARGET, versionId, binding, type: "secret_text", activeVersion: DISABLED_ACTIVE,
    activeTrafficPercent: 100, trafficUnchanged: true, deployed: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    console.log(JSON.stringify(await provisionIsolatedOAuthIngress({ env: process.env, head, transport: fetch })));
  } catch (error) {
    console.error(/^oauth_(?:ingress|probe_metadata)_[a-z_]+$/.test(error?.message)
      ? error.message : "oauth_ingress_provisioning_failed");
    process.exitCode = 1;
  }
}
