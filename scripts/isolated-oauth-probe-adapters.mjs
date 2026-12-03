import { createHash } from "node:crypto";
import { ISOLATED_OAUTH_URL } from "../cloudflare/guesty-isolated-oauth-connectivity.js";
import { TARGET } from "./nonblocking-upload-preflight.mjs";
import { DISABLED_ACTIVE } from "./controlled-activation-release-plan.mjs";
import { verifyRecovery } from "./controlled-activation-deployment.mjs";
import { RESTORE_SHA } from "./v2-concrete-transports.mjs";
import { verifyV2Receipt } from "./v2-version-artifact.mjs";

const repository = "https://api.github.com/repos/zyenhomes/zyenhomes-website";
const entry = "guesty-isolated-oauth-probe-worker.js";
const isSha = value => typeof value === "string" && /^[a-f0-9]{64}$/.test(value);
const isVersion = value => typeof value === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value);
const sha = bytes => createHash("sha256").update(bytes).digest("hex");

const probeFailures = Object.freeze({
  "400:request_rejected": "worker_request_rejected",
  "401:unauthorized": "worker_ingress_rejected",
  "403:diagnostic_disabled": "worker_diagnostic_disabled",
  "403:outside_window": "worker_outside_window",
  "502:missing_open_api_credentials": "guesty_credentials_missing",
  "502:transport_error": "guesty_transport_error",
  "502:authentication_rejected": "guesty_authentication_rejected",
  "502:invalid_token_response": "guesty_token_response_invalid",
  "502:missing_access_token": "guesty_token_response_invalid",
  "502:invalid_token_lifetime": "guesty_token_response_invalid"
});

export async function verifyOAuthProbeResponse(response) {
  const result = await response.json().catch(() => null);
  if (response.status === 200 && result?.success === true && result.api === "guesty_open_api") {
    return { success: true };
  }
  if (response.status === 403 && result?.success === false &&
      result.code === "ISOLATED_WRITES_DISABLED" && Object.keys(result).length === 2) {
    throw Error("oauth_probe_disabled_worker_response");
  }
  const key = result?.success === false && typeof result.reason === "string"
    ? response.status + ":" + result.reason : "";
  const failure = Object.hasOwn(probeFailures, key) ? probeFailures[key] : "response_unrecognized";
  if (failure !== "response_unrecognized") throw Error("oauth_probe_" + failure);
  const mediaType = response.headers.get("content-type")?.split(";", 1)[0].trim().toLowerCase();
  const responseType = mediaType === "application/json" ? "json"
    : mediaType === "text/html" ? "html"
    : mediaType === "text/plain" ? "text"
    : mediaType ? "other" : "missing";
  const status = Number.isInteger(response.status) && response.status >= 100 && response.status <= 599
    ? response.status : "unknown";
  throw Error("oauth_probe_response_unrecognized status=" + status + " type=" + responseType);
}

// The version fixes the approved window. Reusing the version cannot mint a second claim.
export function oauthProbeVersionClaimRef(candidate, checksum) {
  return "refs/tags/isolated-oauth-probe-version-" + candidate + "-" + checksum;
}

// The probe rejects GET before reading credentials or calling Guesty.
export async function waitForOAuthProbeRoute({ transport, requireWindow, sleep }) {
  for (let attempt = 0; attempt < 6; attempt++) {
    requireWindow();
    const response = await transport(ISOLATED_OAUTH_URL, {
      method: "GET", headers: { Accept: "application/json" }, cache: "no-store",
      redirect: "error", signal: AbortSignal.timeout(3_000)
    }).catch(() => null);
    if (response?.status === 400) {
      const result = await response.json().catch(() => null);
      if (result?.success === false && result.reason === "request_rejected" &&
          Object.keys(result).length === 2) return;
    }
    if (attempt < 5) await sleep(5_000);
  }
  throw Error("oauth_probe_route_readiness_unverified");
}

export function createProtectedOAuthProbeAdapters({
  account, candidate, start, cutoff, plan, approval, dispatchHead, githubToken, cloudflareToken, ingressToken,
  transport, clock = Date.now
}) {
  const from = Date.parse(start), until = Date.parse(cutoff);
  const fields = [plan?.source, plan?.checksum, candidate, start, cutoff].join(" ");
  const recoveryOnly = approval === "RECOVER_ISOLATED_OAUTH_PROBE " + fields;
  if (!/^[a-f0-9]{32}$/.test(account ?? "") || !isVersion(candidate) || candidate === DISABLED_ACTIVE ||
      !/^[a-f0-9]{40}$/.test(plan?.source ?? "") || !isSha(plan?.checksum) ||
      plan.worker !== TARGET || plan.baselineVersion !== DISABLED_ACTIVE ||
      plan.claimRef !== oauthProbeVersionClaimRef(candidate, plan.checksum) ||
      !Number.isFinite(from) || !Number.isFinite(until) || new Date(from).toISOString() !== start ||
      new Date(until).toISOString() !== cutoff || until <= from || until - from > 120_000 ||
      typeof transport !== "function" || !cloudflareToken ||
      (!recoveryOnly && (approval !== "PROBE_ISOLATED_OAUTH " + fields || !githubToken ||
        !/^[a-f0-9]{40}$/.test(dispatchHead ?? "") ||
        !/^[A-Za-z0-9_-]{48,256}$/.test(ingressToken ?? "")))) {
    throw Error("oauth_probe_adapter_not_authorized");
  }

  const base = "https://api.cloudflare.com/client/v4/accounts/" + account + "/workers";
  const deployments = base + "/scripts/" + TARGET + "/deployments";
  const versions = base + "/workers/" + TARGET + "/versions/";
  const auth = value => ({ Authorization: "Bearer " + value, Accept: "application/json" });
  const candidatePlan = {
    checksum: plan.checksum,
    body: {
      main_module: entry,
      annotations: { "workers/tag": "oauth-probe-" + plan.source.slice(0, 12) + "-" + plan.checksum.slice(0, 12) },
      bindings: [
        ...["GUESTY_OPEN_API_CLIENT_ID", "GUESTY_OPEN_API_CLIENT_SECRET", "GUESTY_ISOLATED_OAUTH_PROBE_TOKEN"]
          .map(name => ({ name, type: "inherit" })),
        ...Object.entries({
          GUESTY_OPEN_API_AUTH_ENABLED: "true", GUESTY_OPEN_API_AUTH_DIAGNOSTIC_ENABLED: "true",
          GUESTY_ISOLATED_OAUTH_PROBE_START: start, GUESTY_ISOLATED_OAUTH_PROBE_CUTOFF: cutoff
        }).map(([name, text]) => ({ name, type: "plain_text", text }))
      ]
    }
  };

  async function cf(url, method = "GET", body) {
    const headers = auth(cloudflareToken);
    if (body) headers["Content-Type"] = "application/json";
    try {
      const result = await transport(url, {
        method, headers, body: body ? JSON.stringify(body) : undefined, redirect: "error",
        signal: AbortSignal.timeout(15_000)
      });
      const value = await result.json();
      if (!result.ok || value.success !== true || !value.result) throw Error();
      return value.result;
    } catch {
      throw Error("oauth_probe_cloudflare_request_failed");
    }
  }

  async function traffic() {
    const listing = await cf(deployments);
    const rows = Array.isArray(listing) ? listing : listing.deployments;
    if (!Array.isArray(rows) || !rows.length ||
        rows.some(row => !row?.id || !Number.isFinite(Date.parse(row.created_on)))) {
      throw Error("oauth_probe_traffic_unverified");
    }
    const [latest, previous] = [...rows].sort((a, b) => Date.parse(b.created_on) - Date.parse(a.created_on));
    const versions = latest.versions;
    if (Date.parse(latest.created_on) === Date.parse(previous?.created_on) ||
        versions?.length !== 1 || versions[0]?.percentage !== 100 ||
        !isVersion(versions[0]?.version_id)) throw Error("oauth_probe_traffic_unverified");
    return versions[0].version_id;
  }

  async function verifyBaseline() {
    const metadata = await cf(base + "/scripts/" + TARGET + "/versions/" + DISABLED_ACTIVE);
    verifyRecovery(metadata, DISABLED_ACTIVE);
    const version = await cf(versions + DISABLED_ACTIVE + "?include=modules");
    if (version.id !== DISABLED_ACTIVE || version.modules?.length !== 1 ||
        typeof version.modules[0]?.content_base64 !== "string" ||
        sha(Buffer.from(version.modules[0].content_base64, "base64")) !== RESTORE_SHA) {
      throw Error("oauth_probe_baseline_code_unverified");
    }
  }

  const verifyCandidate = async () => {
    verifyV2Receipt({ version: await cf(versions + candidate + "?include=modules"), plan: candidatePlan, candidate });
  };
  const setTraffic = version => cf(deployments, "POST", {
    strategy: "percentage", versions: [{ version_id: version, percentage: 100 }]
  });
  function requireWindow() {
    const now = clock();
    if (!(from <= now && now + 20_000 < until)) throw Error("oauth_probe_window_closed");
  }

  async function restore(worker, version) {
    if (worker !== TARGET || version !== DISABLED_ACTIVE) throw Error("oauth_probe_restore_denied");
    const active = await traffic();
    if (active === DISABLED_ACTIVE) return;
    if (active !== candidate) throw Error("oauth_probe_restore_conflict");
    await verifyCandidate();
    await verifyBaseline();
    if (await traffic() !== candidate) throw Error("oauth_probe_restore_conflict");
    await setTraffic(DISABLED_ACTIVE);
  }

  async function readDeployment(worker) {
    if (worker !== TARGET) throw Error("oauth_probe_wrong_target");
    const version = await traffic();
    if (version === DISABLED_ACTIVE) await verifyBaseline();
    return { version, percent: 100, probeEnabled: version !== DISABLED_ACTIVE };
  }
  if (recoveryOnly) return { readDeployment, restore };

  let claimAttempted = false;
  let claimed = false;
  let activationAttempted = false;
  let activated = false;
  let invoked = false;
  return {
    readDeployment,
    async claimOnce(ref, source) {
      if (claimAttempted || ref !== plan.claimRef || source !== plan.source) return false;
      requireWindow();
      claimAttempted = true;
      const response = await transport(repository + "/git/refs", {
        method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000),
        headers: { ...auth(githubToken), "Content-Type": "application/json" },
        // Keep the tag name tied to the Worker version across dispatch commits.
        body: JSON.stringify({ ref, sha: dispatchHead })
      });
      if (response.status === 403) throw Error("oauth_probe_run_claim_forbidden");
      if (response.status === 422) throw Error("oauth_probe_run_claim_conflict_or_rejected");
      if (response.status !== 201) return false;
      const result = await response.json().catch(() => null);
      claimed = result?.ref === ref && result.object?.sha === dispatchHead && result.object?.type === "commit";
      return claimed;
    },
    async activate(input) {
      if (!claimed || activationAttempted || input?.checksum !== plan.checksum ||
          input?.source !== plan.source) throw Error("oauth_probe_activation_denied");
      activationAttempted = true;
      await verifyBaseline();
      await verifyCandidate();
      if (await traffic() !== DISABLED_ACTIVE) throw Error("oauth_probe_traffic_changed");
      requireWindow();
      await setTraffic(candidate);
      activated = true;
    },
    async invokeOnce() {
      if (!activated || invoked) throw Error("oauth_probe_invocation_denied");
      invoked = true;
      await waitForOAuthProbeRoute({
        transport, requireWindow, sleep: ms => new Promise(resolve => setTimeout(resolve, ms))
      });
      if (await traffic() !== candidate) throw Error("oauth_probe_candidate_inactive");
      requireWindow();
      let response;
      try {
        response = await transport(ISOLATED_OAUTH_URL, {
          method: "POST", headers: auth(ingressToken), redirect: "error",
          signal: AbortSignal.timeout(15_000)
        });
      } catch {
        throw Error("oauth_probe_invocation_uncertain");
      }
      return verifyOAuthProbeResponse(response);
    },
    restore
  };
}
