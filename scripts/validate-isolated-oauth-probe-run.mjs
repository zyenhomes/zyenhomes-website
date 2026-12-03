import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { authorizeIsolatedOAuthProbe, runBoundOAuthProbe, OAUTH_PROBE_CANDIDATE, OAUTH_PROBE_START,
  OAUTH_PROBE_CUTOFF } from "./run-isolated-oauth-probe.mjs";
import { PROBE_CHECKSUM } from "./plan-isolated-oauth-probe-upload.mjs";
import { DISABLED_ACTIVE } from "./controlled-activation-release-plan.mjs";

const head = "a".repeat(40);
const start = Date.parse(OAUTH_PROBE_START);
const approval = ["RUN_ISOLATED_OAUTH_PROBE", head, OAUTH_PROBE_CANDIDATE, PROBE_CHECKSUM,
  OAUTH_PROBE_START, OAUTH_PROBE_CUTOFF].join(" ");
const env = { GITHUB_REPOSITORY: "zyenhomes/zyenhomes-website", GITHUB_SHA: head,
  GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_RUN_ATTEMPT: "1",
  GITHUB_REF: "refs/heads/fast-track/nonblocking-inquiry", APPROVAL: approval };
assert.doesNotThrow(() => authorizeIsolatedOAuthProbe({ env, head }));
for (const changed of [{ APPROVAL: approval + " " }, { GITHUB_RUN_ATTEMPT: "2" }, { GITHUB_SHA: "b".repeat(40) }]) {
  assert.throws(() => authorizeIsolatedOAuthProbe({ head, env: { ...env, ...changed } }), /not_authorized/);
}

function fixture(failure, now = start - 30_000) {
  const events = [];
  let active = DISABLED_ACTIVE;
  const adapters = {
    async readDeployment() {
      events.push("verify");
      return { version: active, percent: 100, probeEnabled: active !== DISABLED_ACTIVE };
    },
    async claimOnce() { events.push("claim"); return failure !== "claim"; },
    async activate() {
      events.push("activate");
      active = OAUTH_PROBE_CANDIDATE;
      if (failure === "activate") throw Error("activation response lost");
    },
    async invokeOnce() { events.push("invoke"); return { success: failure !== "invoke" }; },
    async restore() {
      events.push("restore");
      if (failure !== "restore") active = DISABLED_ACTIVE;
      if (failure === "lost-restore") throw Error("oauth_probe_cloudflare_request_failed");
    }
  };
  return { events, run: () => runBoundOAuthProbe({ adapters, clock: () => now, sleep: async ms => {
    events.push("wait");
    now += ms;
  } }) };
}
const success = fixture("lost-restore");
assert.deepEqual(await success.run(), { connectivityVerified: true, restored: true, baselineVerified: true });
assert.deepEqual(success.events, ["verify", "wait", "claim", "activate", "invoke", "restore", "verify"]);
const denied = fixture("claim");
await assert.rejects(denied.run(), /claim_unverified/);
assert.deepEqual(denied.events, ["verify", "wait", "claim"]);
const ambiguous = fixture("activate");
await assert.rejects(ambiguous.run(), /activation response lost/);
assert.deepEqual(ambiguous.events, ["verify", "wait", "claim", "activate", "restore", "verify"]);
await assert.rejects(fixture("invoke").run(), /connectivity_unverified/);
await assert.rejects(fixture("restore").run(), /baseline_unverified/);
await assert.rejects(fixture(null, start - 600_001).run(), /outside_dispatch_window/);

const workflow = readFileSync(".github/workflows/create-isolated-flag-version.yml", "utf8");
assert.match(workflow, /run_isolated_oauth_probe:[\s\S]*?if: \$\{\{ false && github\.event_name/);
assert.match(workflow, /recover_isolated_oauth_probe:[\s\S]*?if: \$\{\{ always\(\) && false && github\.event_name/);
console.log("PASS: exact candidate approval, short execution window, one invocation, verified rollback and manual gates");
