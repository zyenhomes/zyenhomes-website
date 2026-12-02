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
  if (!/^[a-f0-9]{40}$/.test(head ?? "") || env.GITHUB_SHA !== head ||
      env.GITHUB_REPOSITORY !== "zyenhomes/zyenhomes-website" ||
      env.GITHUB_REF !== "refs/heads/fast-track/nonblocking-inquiry" ||
      env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
      env.APPROVAL !== "INSPECT_ISOLATED_OAUTH_PROBE_BINDINGS " + head ||
      !/^[a-f0-9]{32}$/.test(account ?? "") || !token || typeof transport !== "function") {
    throw Error("oauth_probe_metadata_not_authorized");
  }
  const base = "https://api.cloudflare.com/client/v4/accounts/" + account + "/workers/scripts/" + TARGET + "/versions";
  async function read(suffix) {
    const response = await transport(base + suffix, {
      method: "GET", redirect: "error", signal: AbortSignal.timeout(10_000),
      headers: { Authorization: "Bearer " + token, Accept: "application/json" }
    });
    const body = await response.json().catch(() => null);
    if (!response.ok || body?.success !== true || !body.result) throw Error("oauth_probe_metadata_read_failed");
    return body;
  }
  async function inspect(id) {
    try {
      const { result } = await read("/" + id);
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
  const { result, result_info: pagination } = await read("?page=1&per_page=100");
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
