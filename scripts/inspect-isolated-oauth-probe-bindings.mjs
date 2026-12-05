import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { TARGET } from "./nonblocking-upload-preflight.mjs";
import { SECRET_SOURCE } from "./controlled-activation-artifact.mjs";
import { verifyRunnerPrivacy } from "./v2-handoff-privacy.mjs";

const names = ["GUESTY_OPEN_API_CLIENT_ID", "GUESTY_OPEN_API_CLIENT_SECRET", "GUESTY_ISOLATED_OAUTH_PROBE_TOKEN"];
const isVersion = id => typeof id === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(id);

export async function inspectOAuthProbeBindings({ env, head, transport }) {
  verifyRunnerPrivacy(env);
  const { CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_ISOLATED_UPLOAD_TOKEN: token } = env;
  const exactProbe = env.GITHUB_RUN_ATTEMPT === "1" &&
    env.APPROVAL === "INSPECT_ISOLATED_OAUTH_PROBE_METADATA " + head + " ba9f4b6d-aa3e-4aa2-8f68-c983377c372e";
  if (!/^[a-f0-9]{40}$/.test(head ?? "") || env.GITHUB_SHA !== head ||
      env.GITHUB_REPOSITORY !== "zyenhomes/zyenhomes-website" ||
      env.GITHUB_REF !== "refs/heads/fast-track/nonblocking-inquiry" ||
      env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
      (!exactProbe && env.APPROVAL !== "INSPECT_ISOLATED_OAUTH_PROBE_BINDINGS " + head) ||
      !/^[a-f0-9]{32}$/.test(account ?? "") || !token || typeof transport !== "function") {
    throw Error("oauth_probe_metadata_not_authorized");
  }
  const base = "https://api.cloudflare.com/client/v4/accounts/" + account + "/workers/scripts/" + TARGET;
  async function read(suffix) {
    const response = await transport(base + suffix, {
      method: "GET", redirect: "error", signal: AbortSignal.timeout(10_000),
      headers: { Authorization: "Bearer " + token, Accept: "application/json" }
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || body?.success !== true || !body.result) throw Error("oauth_probe_metadata_read_failed");
    return body;
  }
  if (exactProbe) {
    const id = "ba9f4b6d-aa3e-4aa2-8f68-c983377c372e";
    const [route, deployments, version] = await Promise.all([
      read("/subdomain"), read("/deployments"), read("/versions/" + id)
    ]);
    const rows = Array.isArray(deployments.result) ? deployments.result : deployments.result.deployments;
    if (typeof route.result.enabled !== "boolean" || !Array.isArray(rows) || !rows.length ||
        rows.some(row => !Number.isFinite(Date.parse(row?.created_on)))) {
      throw Error("oauth_probe_metadata_invalid");
    }
    const [latest, previous] = rows.slice().sort((a, b) => Date.parse(b.created_on) - Date.parse(a.created_on));
    const active = latest.versions;
    const bindings = version.result.resources?.bindings;
    if (Date.parse(latest.created_on) === Date.parse(previous?.created_on) ||
        !Array.isArray(active) || !active.length ||
        active.some(row => !isVersion(row?.version_id) || !Number.isFinite(row.percentage) || row.percentage <= 0) ||
        active.reduce((total, row) => total + row.percentage, 0) !== 100 ||
        version.result.id !== id || !Array.isArray(bindings) ||
        bindings.some(binding => typeof binding?.name !== "string" || typeof binding.type !== "string" ||
          !/^[A-Za-z_][A-Za-z0-9_]*$/.test(binding.name) || !/^[a-z_]+$/.test(binding.type))) {
      throw Error("oauth_probe_metadata_invalid");
    }
    return {
      worker: TARGET, readOnly: true, workersDevEnabled: route.result.enabled,
      active: active.map(({ version_id, percentage }) => ({ versionId: version_id, percentage })),
      probeVersion: id, bindings: bindings.map(({ name, type }) => ({ name, type }))
    };
  }

  async function inspect(id) {
    try {
      const { result } = await read("/versions/" + id);
      const bindings = result.resources?.bindings;
      if (result.id !== id || !Array.isArray(bindings)) throw Error();
      return { id, required: Object.fromEntries(names.map(name => {
        const found = bindings.filter(binding => binding?.name === name);
        return [name, !found.length ? "absent" : found.length !== 1 ? "duplicate"
          : found[0].type === "secret_text" ? "secret_text" : "unexpected_type"];
      })) };
    } catch {
      return { id, unverified: true };
    }
  }
  const { result, result_info: pagination } = await read("/versions?page=1&per_page=100");
  const items = result.items;
  if (!Array.isArray(items) || items.length > 100 || items.some(item => !isVersion(item?.id))) {
    throw Error("oauth_probe_metadata_list_invalid");
  }
  const ids = [...new Set([SECRET_SOURCE, ...items.map(item => item.id)])];
  const rows = [];
  for (let offset = 0; offset < ids.length; offset += 8) {
    rows.push(...await Promise.all(ids.slice(offset, offset + 8).map(inspect)));
  }
  const failed = rows.filter(row => row.unverified).map(row => row.id);
  return {
    worker: TARGET, readOnly: true, listedVersions: items.length, inspectedVersions: rows.length - failed.length,
    additionalPages: Number.isInteger(pagination?.total_pages) ? pagination.total_pages > 1
      : Number.isInteger(pagination?.total_count) ? pagination.total_count > items.length : "unverified",
    unverifiedVersionIds: failed,
    pinnedOAuthSource: rows[0],
    ingressBindingMatches: rows.filter(row => row.required && row.required[names[2]] !== "absent")
  };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    const head = execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim();
    console.log(JSON.stringify(await inspectOAuthProbeBindings({ env: process.env, head, transport: fetch })));
  } catch {
    console.error("oauth_probe_metadata_check_failed");
    process.exitCode = 1;
  }
}
