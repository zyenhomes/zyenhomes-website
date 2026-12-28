import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import worker, { PROBE_EXECUTION_ENABLED } from "../cloudflare/guesty-isolated-oauth-probe-worker.js";
import { ISOLATED_OAUTH_URL } from "../cloudflare/guesty-isolated-oauth-connectivity.js";
import { planIsolatedOAuthProbe, rehearseIsolatedOAuthProbe } from "./rehearse-isolated-oauth-probe.mjs";

const source = "a".repeat(40);
const bundle = Buffer.from("test fixture only");
const plan = planIsolatedOAuthProbe({ source, bundle });
assert.match(plan.checksum, /^[a-f0-9]{64}$/);
assert.equal(plan.executionAuthorized, false);
assert.equal(plan.worker, "zyenhomes-guesty-auth-test-isolated2");
assert.equal(plan.claimRef, "refs/tags/isolated-oauth-probe-" + source + "-" + plan.checksum);
assert.notEqual(plan.checksum, planIsolatedOAuthProbe({ source, bundle: Buffer.from("changed") }).checksum);
assert.throws(() => planIsolatedOAuthProbe({ source, bundle: Buffer.alloc(0) }), /artifact_invalid/);

assert.equal(PROBE_EXECUTION_ENABLED, false);
assert.equal((await worker.fetch(new Request(ISOLATED_OAUTH_URL, { method: "POST" }), {
  GUESTY_OPEN_API_AUTH_ENABLED: "true", GUESTY_OPEN_API_AUTH_DIAGNOSTIC_ENABLED: "true"
})).status, 403);
const config = readFileSync("cloudflare/wrangler.isolated-oauth-probe.toml", "utf8");
assert.match(config, /workers_dev = false/);
assert.match(config, /preview_urls = false/);
assert.doesNotMatch(config, /\[\[d1_databases\]\]|CLIENT_SECRET|PROBE_TOKEN/);

function fixture() {
  let baseline = true;
  let claimed = false;
  const events = [];
  const controls = {};
  const adapters = {
    async readDeployment(worker) {
      assert.equal(worker, plan.worker);
      events.push("read");
      return baseline ? { version: plan.baselineVersion, percent: 100, probeEnabled: false } : null;
    },
    async claimOnce(ref, head) {
      events.push("claim");
      assert.equal(ref, plan.claimRef);
      assert.equal(head, source);
      if (claimed) return false;
      claimed = true;
      return true;
    },
    async activate(input) {
      events.push("activate");
      assert.deepEqual(input, plan);
      baseline = false;
      if (controls.loseActivate) throw Error("activation response lost");
    },
    async invokeOnce() {
      events.push("invoke");
      return { success: !controls.failProbe };
    },
    async restore(worker, version) {
      events.push("restore");
      assert.equal(worker, plan.worker);
      assert.equal(version, plan.baselineVersion);
      if (!controls.failRollback) baseline = true;
      if (controls.loseRestore) throw Error("restoration response lost");
    }
  };
  return { run: () => rehearseIsolatedOAuthProbe({ source, bundle, adapters }), events, controls };
}

const good = fixture();
good.controls.loseRestore = true;
assert.deepEqual(await good.run(), { connectivityRehearsed: true, baselineVerified: true, executionAuthorized: false });
await assert.rejects(good.run(), /claim_unverified/);
assert.deepEqual(good.events, ["read", "claim", "activate", "invoke", "restore", "read", "read", "claim"]);
for (const [fault, expected, events] of [
  ["loseActivate", /activation response lost/, ["read", "claim", "activate", "restore", "read"]],
  ["failProbe", /connectivity_unverified/, ["read", "claim", "activate", "invoke", "restore", "read"]],
  ["failRollback", /baseline_unverified/, ["read", "claim", "activate", "invoke", "restore", "read"]]
]) {
  const scenario = fixture();
  scenario.controls[fault] = true;
  await assert.rejects(scenario.run(), expected);
  assert.deepEqual(scenario.events, events);
}
console.log("PASS: disabled standalone artifact, single-claim rehearsal, failure recovery and verified baseline");
