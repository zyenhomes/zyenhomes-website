import assert from "node:assert/strict";
import { createProtectedOAuthProbeAdapters, verifyOAuthProbeResponse, waitForOAuthProbeRoute } from "./isolated-oauth-probe-adapters.mjs";
import { planIsolatedOAuthProbe } from "./rehearse-isolated-oauth-probe.mjs";

const source = "1".repeat(40);
const dispatchHead = "a".repeat(40);
const candidate = "12345678-1234-1234-1234-123456789abc";
const oldPlan = planIsolatedOAuthProbe({ source, bundle: Buffer.from("synthetic probe") });
const plan = { ...oldPlan, claimRef: "refs/tags/isolated-oauth-probe-version-" + candidate + "-" + oldPlan.checksum };
const account = "2".repeat(32);
const start = "2026-12-02T15:00:00.000Z";
const cutoff = "2026-12-02T15:01:00.000Z";
const approval = ["PROBE_ISOLATED_OAUTH", source, plan.checksum, candidate, start, cutoff].join(" ");
const approvals = { account, candidate, plan, start, cutoff, approval, dispatchHead, githubToken: "fixture-github",
  cloudflareToken: "fixture-cloudflare", ingressToken: "x".repeat(64), clock: () => Date.parse(start) };
const blocked = () => assert.fail("unexpected transport");
assert.throws(() => createProtectedOAuthProbeAdapters({ ...approvals, approval: "wrong", transport: blocked }),
  /adapter_not_authorized/);
assert.throws(() => createProtectedOAuthProbeAdapters({
  ...approvals, plan: { ...plan, baselineVersion: "unexpected" }, transport: blocked
}), /adapter_not_authorized/);

assert.throws(() => createProtectedOAuthProbeAdapters({
  ...approvals, plan: oldPlan, transport: blocked
}), /adapter_not_authorized/);
const otherCandidate = "22345678-1234-1234-1234-123456789abc";
assert.throws(() => createProtectedOAuthProbeAdapters({
  ...approvals, candidate: otherCandidate,
  approval: ["PROBE_ISOLATED_OAUTH", source, plan.checksum, otherCandidate, start, cutoff].join(" "),
  transport: blocked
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
    assert.deepEqual(JSON.parse(options.body), { ref: plan.claimRef, sha: dispatchHead });
    return { status: 201, json: async () => ({ ref: plan.claimRef, object: { sha: dispatchHead, type: "commit" } }) };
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
assert.throws(() => createProtectedOAuthProbeAdapters({
  ...approvals, dispatchHead: undefined, transport: blocked
}), /adapter_not_authorized/);
for (const [response, error] of [
  [{ status: 201, json: async () => ({ ref: plan.claimRef, object: { sha: source, type: "commit" } }) }],
  [{ status: 201, json: async () => { throw SyntaxError("malformed"); } }],
  [{ status: 403, json: blocked }, /claim_forbidden/],
  [{ status: 422, json: blocked }, /claim_conflict_or_rejected/]
]) {
  let requests = 0;
  const rejected = createProtectedOAuthProbeAdapters({ ...approvals, transport: async (url, options) => {
    assert.equal(++requests, 1);
    assert.match(url, /api\.github\.com/);
    assert.deepEqual(JSON.parse(options.body), { ref: plan.claimRef, sha: dispatchHead });
    return response;
  } });
  if (error) await assert.rejects(rejected.claimOnce(plan.claimRef, source), error);
  else assert.equal(await rejected.claimOnce(plan.claimRef, source), false);
  assert.equal(await rejected.claimOnce(plan.claimRef, source), false);
  await assert.rejects(rejected.activate(plan), /activation_denied/);
}
assert.deepEqual(await verifyOAuthProbeResponse(Response.json({
  success: true, api: "guesty_open_api"
})), { success: true });
for (const [status, reason, expected] of [
  [400, "request_rejected", "worker_request_rejected"],
  [401, "unauthorized", "worker_ingress_rejected"],
  [403, "diagnostic_disabled", "worker_diagnostic_disabled"],
  [403, "outside_window", "worker_outside_window"],
  [502, "missing_open_api_credentials", "guesty_credentials_missing"],
  [502, "transport_error", "guesty_transport_error"],
  [502, "authentication_rejected", "guesty_authentication_rejected"],
  [502, "invalid_token_response", "guesty_token_response_invalid"],
  [502, "missing_access_token", "guesty_token_response_invalid"],
  [502, "invalid_token_lifetime", "guesty_token_response_invalid"],
  [403, "authentication_rejected", "response_unrecognized"],
  [502, "synthetic-sensitive-response", "response_unrecognized"]
]) {
  await assert.rejects(verifyOAuthProbeResponse(Response.json({
    success: false, reason, httpStatus: 401, access_token: "synthetic-sensitive-response"
  }, { status })), { message: expected === "response_unrecognized"
    ? "oauth_probe_response_unrecognized status=" + status + " type=json"
    : "oauth_probe_" + expected });
}
for (const [body, contentType, expected] of [
  ["<html>sensitive body", "text/html; charset=UTF-8", "html"],
  ["sensitive body", "text/plain", "text"],
  ["sensitive body", "application/x-sensitive-value", "other"],
  ["malformed-json", "application/json", "json"]
]) {
  await assert.rejects(verifyOAuthProbeResponse(new Response(body, {
    status: 522, headers: { "Content-Type": contentType }
  })), { message: "oauth_probe_response_unrecognized status=522 type=" + expected });
}
await assert.rejects(verifyOAuthProbeResponse(new Response(null, { status: 204 })), {
  message: "oauth_probe_response_unrecognized status=204 type=missing"
});
console.log("PASS: exact source and candidate approval, one claim, and fail-closed activation and rollback");

// Reproduce the historical disabled Worker's response without a Cloudflare request.
const disabledWorkerReply = () => Response.json({
  success: false, code: "ISOLATED_WRITES_DISABLED"
}, { status: 403 });
await assert.rejects(verifyOAuthProbeResponse(disabledWorkerReply()), {
  message: "oauth_probe_disabled_worker_response"
});
await assert.rejects(verifyOAuthProbeResponse(Response.json({
  success: false, code: "other"
}, { status: 403 })), {
  message: "oauth_probe_response_unrecognized status=403 type=json"
});

const edgeRequests = [];
let delays = 0;
const route = async (url, init) => {
  assert.match(url, /\/internal\/oauth-connectivity$/);
  assert.equal(init.method, "GET");
  assert.deepEqual(init.headers, { Accept: "application/json" });
  assert.equal(init.cache, "no-store");
  assert.equal(init.redirect, "error");
  edgeRequests.push(url);
  return edgeRequests.length === 1
    ? disabledWorkerReply()
    : Response.json({ success: false, reason: "request_rejected" }, { status: 400 });
};
await waitForOAuthProbeRoute({
  transport: route, requireWindow() {}, sleep: async ms => { assert.equal(ms, 5000); delays++; }
});
assert.equal(edgeRequests.length, 2);
assert.equal(delays, 1);
let rejectedReads = 0;
await assert.rejects(waitForOAuthProbeRoute({
  transport: async () => { rejectedReads++; return disabledWorkerReply(); },
  requireWindow() {}, sleep: async () => {}
}), /route_readiness_unverified/);
assert.equal(rejectedReads, 6);
await assert.rejects(waitForOAuthProbeRoute({
  transport: blocked, requireWindow() { throw Error("window_closed"); }, sleep: blocked
}), /window_closed/);
