import { createHash } from "node:crypto";
import { SECRET_SOURCE } from "./controlled-activation-artifact.mjs";
import { TARGET } from "./nonblocking-upload-preflight.mjs";

export const PROBE_SOURCE = "734b46ba6d4389fed7f74b16406e27d0030d90c4";
export const PROBE_CHECKSUM = "4208a6c4ff0c35f36e0b7d33a7cd1f171b9631e0d7bfd57efcf8fdb12a997286";
const entry = "guesty-isolated-oauth-probe-worker.js";
const oauthBindings = ["GUESTY_OPEN_API_CLIENT_ID", "GUESTY_OPEN_API_CLIENT_SECRET"];
const ingress = "GUESTY_ISOLATED_OAUTH_PROBE_TOKEN";
const isVersion = value => typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const canonical = value => typeof value === "string" && Number.isFinite(Date.parse(value)) &&
  new Date(value).toISOString() === value;

function inheritSecret(evidence, name, version) {
  if (evidence?.worker !== TARGET || !isVersion(version) || evidence.version?.id !== version) {
    throw Error("oauth_probe_secret_source_unverified");
  }
  const bindings = evidence.version.resources?.bindings;
  const matches = Array.isArray(bindings) ? bindings.filter(binding => binding?.name === name) : [];
  if (matches.length !== 1 || matches[0].type !== "secret_text") {
    throw Error("oauth_probe_secret_source_unverified");
  }
  return { name, type: "inherit", version_id: version };
}

export function planIsolatedOAuthProbeUpload({ account, source, bundle, start, cutoff, now = Date.now(),
  oauthSource, ingressSource, approvedIngressVersion
}) {
  if (!/^[a-f0-9]{32}$/.test(account ?? "") || source !== PROBE_SOURCE ||
      !Buffer.isBuffer(bundle) || bundle.length !== 7215 ||
      createHash("sha256").update(bundle).digest("hex") !== PROBE_CHECKSUM) {
    throw Error("oauth_probe_upload_artifact_unverified");
  }
  if (!canonical(start) || !canonical(cutoff) || !Number.isFinite(now) || Date.parse(start) <= now ||
      Date.parse(cutoff) - Date.parse(start) < 30_000 || Date.parse(cutoff) - Date.parse(start) > 120_000) {
    throw Error("oauth_probe_upload_window_unverified");
  }
  const bindings = [
    ...oauthBindings.map(name => inheritSecret(oauthSource, name, SECRET_SOURCE)),
    inheritSecret(ingressSource, ingress, approvedIngressVersion),
    ...Object.entries({
      GUESTY_OPEN_API_AUTH_ENABLED: "true", GUESTY_OPEN_API_AUTH_DIAGNOSTIC_ENABLED: "true",
      GUESTY_ISOLATED_OAUTH_PROBE_START: start, GUESTY_ISOLATED_OAUTH_PROBE_CUTOFF: cutoff
    }).map(([name, text]) => ({ name, type: "plain_text", text }))
  ];
  return {
    url: "https://api.cloudflare.com/client/v4/accounts/" + account + "/workers/workers/" + TARGET + "/versions?deploy=false",
    checksum: PROBE_CHECKSUM,
    body: {
      annotations: { "workers/tag": "oauth-probe-" + source.slice(0, 12) + "-" + PROBE_CHECKSUM.slice(0, 12) },
      main_module: entry, compatibility_date: "2026-10-24", bindings,
      modules: [{ name: entry, content_type: "application/javascript+module", content_base64: bundle.toString("base64") }]
    },
    uploadAuthorized: false, deployAuthorized: false, invokeAuthorized: false
  };
}
