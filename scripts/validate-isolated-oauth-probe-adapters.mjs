import assert from "node:assert/strict";
import { createProtectedOAuthProbeAdapters } from "./isolated-oauth-probe-adapters.mjs";
import { planIsolatedOAuthProbe } from "./rehearse-isolated-oauth-probe.mjs";

const source = "1".repeat(40);
const plan = planIsolatedOAuthProbe({ source, bundle: Buffer.from("synthetic probe") });
const candidate = "12345678-1234-1234-1234-123456789abc";
const account = "2".repeat(32);
const start = "2026-12-02T15:00:00.000Z";
const cutoff = "2026-12-02T15:01:00.000Z";
const approval = ["PROBE_ISOLATED_OAUTH", source, plan.checksum, candidate, start, cutoff].join(" ");
const approvals = { account, candidate, plan, start, cutoff, approval, githubToken: "fixture-github",
  cloudflareToken: "fixture-cloudflare", ingressToken: "x".repeat(64), clock: () => Date.parse(start) };
const blocked = () => assert.fail("unexpected transport");
assert.throws(() => createProtectedOAuthProbeAdapters({ ...approvals, approval: "wrong", transport: blocked }),
  /adapter_not_authorized/);
assert.throws(() => createProtectedOAuthProbeAdapters({
  ...approvals, plan: { ...plan, baselineVersion: "unexpected" }, transport: blocked
}), /adapter_not_authorized/);

let writes = 0;
let active = "aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa";
const adapters = createProtectedOAuthProbeAdapters({ ...approvals, transport: async (url, options) => {
  assert.equal(options.redirect, "error");
  if (url.startsWith("https://api.github.com/")) {
    writes++;
    assert.equal(url, "https://api.github.com/repos/zyenhomes/zyenhomes-website/git/refs");
    assert.equal(options.method, "POST");
    assert.equal(options.headers.Authorization, "Bearer fixture-github");
    assert.deepEqual(JSON.parse(options.body), { ref: plan.claimRef, sha: source });
    return { status: 201, json: async () => ({ ref: plan.claimRef, object: { sha: source, type: "commit" } }) };
  }
  assert.equal(options.headers.Authorization, "Bearer fixture-cloudflare");
  assert.equal(options.method, "GET");
  if (url.endsWith("/deployments")) return { ok: true, json: async () => ({
    success: true, result: [{ id: "fixture", created_on: start, versions: [{ version_id: active, percentage: 100 }] }]
  }) };
  assert.ok(url.endsWith("/versions/" + plan.baselineVersion));
  return { ok: true, json: async () => ({ success: true, result: { id: plan.baselineVersion, resources: { bindings: [] } } }) };
} });
await assert.rejects(adapters.activate(plan), /activation_denied/);
await assert.rejects(adapters.invokeOnce(), /invocation_denied/);
assert.equal(await adapters.claimOnce("refs/tags/wrong", source), false);
assert.equal(await adapters.claimOnce(plan.claimRef, source), true);
assert.equal(await adapters.claimOnce(plan.claimRef, source), false);
assert.equal(writes, 1);
await assert.rejects(adapters.restore(plan.worker, plan.baselineVersion), /restore_conflict/);
active = plan.baselineVersion;
await assert.rejects(adapters.readDeployment(plan.worker), /unsafe_recovery/);
await assert.rejects(adapters.activate(plan), /unsafe_recovery/);
assert.equal(writes, 1);
const expired = createProtectedOAuthProbeAdapters({ ...approvals, clock: () => Date.parse(cutoff), transport: blocked });
await assert.rejects(expired.claimOnce(plan.claimRef, source), /window_closed/);
console.log("PASS: exact source and candidate approval, one claim, and fail-closed activation and rollback");
