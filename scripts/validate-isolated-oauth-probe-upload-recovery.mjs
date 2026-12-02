import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planIsolatedOAuthProbeUpload, PROBE_SOURCE, PROBE_CHECKSUM } from "./plan-isolated-oauth-probe-upload.mjs";
import { recoverIsolatedOAuthProbe } from "./recover-isolated-oauth-probe.mjs";
import { SECRET_SOURCE } from "./controlled-activation-artifact.mjs";

const head = "a".repeat(40);
const worker = "zyenhomes-guesty-auth-test-isolated2";
const account = "b".repeat(32);
const candidate = "b1234567-1234-1234-1234-123456789abc";
const start = "2026-12-02T15:00:00.000Z";
const cutoff = "2026-12-02T15:01:00.000Z";
const ingress = "GUESTY_ISOLATED_OAUTH_PROBE_TOKEN";
const evidence = (id, names, type = "secret_text") => ({
  worker, version: { id, resources: { bindings: names.map(name => ({ name, type })) } }
});
const upload = {
  account, source: PROBE_SOURCE, start, cutoff, now: Date.parse(start) - 1, approvedIngressVersion: candidate,
  oauthSource: evidence(SECRET_SOURCE, ["GUESTY_OPEN_API_CLIENT_ID", "GUESTY_OPEN_API_CLIENT_SECRET"]),
  ingressSource: evidence(candidate, [ingress])
};
assert.throws(() => planIsolatedOAuthProbeUpload({ ...upload, bundle: Buffer.from("wrong") }), /artifact_unverified/);
if (process.env.OAUTH_PROBE_OFFLINE_BUNDLE) {
  const bundle = readFileSync(process.env.OAUTH_PROBE_OFFLINE_BUNDLE);
  const result = planIsolatedOAuthProbeUpload({ ...upload, bundle });
  assert.equal(result.checksum, PROBE_CHECKSUM);
  assert.equal(result.uploadAuthorized, false);
  assert.equal(result.deployAuthorized, false);
  assert.equal(result.invokeAuthorized, false);
  assert.equal(new URL(result.url).searchParams.get("deploy"), "false");
  assert.equal(result.body.bindings.length, 7);
  assert.deepEqual(result.body.bindings.find(binding => binding.name === ingress),
    { name: ingress, type: "inherit", version_id: candidate });
  assert.throws(() => planIsolatedOAuthProbeUpload({ ...upload, bundle, ingressSource: evidence(candidate, []) }),
    /secret_source_unverified/);
  assert.throws(() => planIsolatedOAuthProbeUpload({ ...upload, bundle, ingressSource: evidence(candidate, [ingress], "plain_text") }),
    /secret_source_unverified/);
  assert.throws(() => planIsolatedOAuthProbeUpload({ ...upload, bundle, ingressSource: evidence(candidate, [ingress, ingress]) }),
    /secret_source_unverified/);
}
const env = {
  GITHUB_REPOSITORY: "zyenhomes/zyenhomes-website", GITHUB_SHA: head,
  GITHUB_REF: "refs/heads/fast-track/nonblocking-inquiry", GITHUB_EVENT_NAME: "workflow_dispatch",
  APPROVAL: ["RECOVER_ISOLATED_OAUTH_PROBE", head, candidate, start, cutoff].join(" "),
  CLOUDFLARE_ACCOUNT_ID: account, CLOUDFLARE_ISOLATED_UPLOAD_TOKEN: "test-cloudflare"
};
await assert.rejects(recoverIsolatedOAuthProbe({ env: { ...env, GITHUB_SHA: "wrong" }, head,
  transport: () => assert.fail("approval must be verified before network access") }), /not_authorized/);
let calls = 0;
await assert.rejects(recoverIsolatedOAuthProbe({ env, head, transport: async (url, options) => {
  calls++;
  assert.equal(options.method, "GET");
  assert.equal(options.headers.Authorization, "Bearer test-cloudflare");
  assert.equal(url, "https://api.cloudflare.com/client/v4/accounts/" + account + "/workers/scripts/" + worker + "/deployments");
  return { ok: true, json: async () => ({ success: true, result: [{
    id: "test", created_on: start, versions: [{ version_id: "cccccccc-cccc-cccc-cccc-cccccccccccc", percentage: 100 }]
  }] }) };
} }), /restore_conflict/);
assert.equal(calls, 1);
const workflow = readFileSync(".github/workflows/create-isolated-flag-version.yml", "utf8");
const job = workflow.slice(workflow.indexOf("\n  recover_isolated_oauth_probe:"));
assert.match(job, /if: \$\{\{ false \}\}/);
assert.doesNotMatch(job, /GITHUB_TOKEN:|PROBE_TOKEN:|GUESTY_OPEN_API_CLIENT/);
console.log("PASS: pinned version-only upload plan and independently gated Cloudflare-only recovery");
