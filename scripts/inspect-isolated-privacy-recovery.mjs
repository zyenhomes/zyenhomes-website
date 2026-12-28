import { isDeepStrictEqual } from "node:util";
import { createGithubPrivacyStore } from "./isolated-privacy-github-store.mjs";
import { TARGET } from "./nonblocking-upload-preflight.mjs";
import { verifyRunnerPrivacy } from "./v2-handoff-privacy.mjs";

const { GITHUB_REPOSITORY, GITHUB_SHA, GITHUB_TOKEN, RECOVERY_ACCOUNT_ID,
  CLOUDFLARE_ISOLATED_UPLOAD_TOKEN, ISOLATED_PRIVACY_RECOVERY_KEY } = process.env;
verifyRunnerPrivacy(process.env);
if (GITHUB_REPOSITORY !== "zyenhomes/zyenhomes-website" || !GITHUB_TOKEN ||
    !CLOUDFLARE_ISOLATED_UPLOAD_TOKEN || !/^[a-f0-9]{32}$/.test(RECOVERY_ACCOUNT_ID ?? "")) {
  throw Error("isolated_privacy_inspection_context_invalid");
}
const authenticate = token => (url, options) => fetch(url, {
  ...options,
  headers: { ...options.headers, Authorization: "Bearer " + token, Accept: "application/json" }
});
const store = createGithubPrivacyStore({
  request: authenticate(GITHUB_TOKEN), baseSha: GITHUB_SHA, accountId: RECOVERY_ACCOUNT_ID,
  key: ISOLATED_PRIVACY_RECOVERY_KEY?.trim().toLowerCase()
});
const record = await store.load();
if (record?.runId !== "46907823171") throw Error("isolated_privacy_inspection_checkpoint_mismatch");
const baseline = record.checkpoint.observability;
const temporary = {
  ...baseline, enabled: false, logs: { ...baseline.logs, enabled: false, invocation_logs: false }
};
const base = "https://api.cloudflare.com/client/v4/accounts/" + RECOVERY_ACCOUNT_ID +
  "/workers/scripts/" + TARGET;

const known = [
  "enabled", "head_sampling_rate", "redact_query_string",
  "logs.enabled", "logs.invocation_logs", "logs.persist", "logs.head_sampling_rate", "logs.destinations",
  "traces.enabled", "traces.persist", "traces.head_sampling_rate", "traces.destinations",
  "traces.propagation_policy", "agents", "issues"
];
const field = (object, path) => path.split(".").reduce((value, part) => value?.[part], object);
const shape = value => value === undefined ? "omitted" : value === null ? "null"
  : typeof value === "boolean" ? value : Array.isArray(value) ? (value.length ? "nonempty" : "empty")
  : typeof value;
const strip = obs => {
  const { enabled, logs = {}, ...unmanaged } = obs ?? {};
  const { enabled: logging, invocation_logs, ...unmanagedLogs } = logs ?? {};
  return { ...unmanaged, logs: unmanagedLogs };
};
const request = authenticate(CLOUDFLARE_ISOLATED_UPLOAD_TOKEN);
for (const endpoint of ["/script-settings", "/settings"]) {
  const response = await request(base + endpoint, {
    method: "GET", redirect: "error", signal: AbortSignal.timeout(15_000)
  });
  const json = await response.json().catch(() => null);
  if (!response.ok || json?.success !== true || !json.result) {
    throw Error("isolated_privacy_inspection_read_failed");
  }
  const current = json.result.observability;
  const differences = {};
  for (const path of known) {
    const original = field(baseline, path);
    const actual = field(current, path);
    if (!isDeepStrictEqual(original, actual)) differences[path] = [shape(original), shape(actual)];
  }
  console.log(JSON.stringify({
    endpoint, status: response.status, tailConsumers: shape(json.result.tail_consumers),
    matchesBaseline: isDeepStrictEqual(current, baseline),
    matchesTemporary: isDeepStrictEqual(current, temporary),
    unmanagedMatches: isDeepStrictEqual(strip(current), strip(baseline)),
    differences
  }));
}
