import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { planIsolatedOAuthProbeUpload, PROBE_SOURCE, PROBE_CHECKSUM } from "./plan-isolated-oauth-probe-upload.mjs";
import { recoverIsolatedOAuthProbe } from "./recover-isolated-oauth-probe.mjs";
import { uploadIsolatedOAuthProbe, INGRESS_VERSION } from "./upload-isolated-oauth-probe.mjs";
import { DISABLED_ACTIVE } from "./controlled-activation-release-plan.mjs";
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
const jobs = workflow.replace(/\r\n/g, "\n").split(/(?=\n  [a-z_]+:\n)/);
const job = jobs.find(block => block.startsWith("\n  recover_isolated_oauth_probe:\n"));
const uploadJob = jobs.find(block => block.startsWith("\n  upload_isolated_oauth_probe_version:\n"));
assert.match(uploadJob, /if: \$\{\{ false && github\.event_name == 'workflow_dispatch'/);
assert.match(uploadJob, /github\.run_attempt == '1'/);
assert.match(uploadJob, /startsWith\(inputs\.confirmation, format\('UPLOAD_ISOLATED_OAUTH_PROBE/);
assert.doesNotMatch(uploadJob, /ISOLATED_PRIVACY_RECOVERY_KEY|GUESTY_OPEN_API_CLIENT|PROBE_TOKEN:/);
assert.match(job, /if: \$\{\{ always\(\) && false && github\.event_name/);
assert.match(job, /needs: run_isolated_oauth_probe/);
assert.doesNotMatch(job, /GITHUB_TOKEN:|PROBE_TOKEN:|GUESTY_OPEN_API_CLIENT/);

const uploadEnv = { ...env, GITHUB_RUN_ATTEMPT: "1", GITHUB_TOKEN: "fixture-github",
  APPROVAL: ["UPLOAD_ISOLATED_OAUTH_PROBE", head, PROBE_CHECKSUM, start, cutoff].join(" ") };
await assert.rejects(uploadIsolatedOAuthProbe({
  env: { ...uploadEnv, GITHUB_RUN_ATTEMPT: "2" }, head,
  bundle: Buffer.from("wrong"), transport: () => assert.fail("retry must be blocked before network access")
}), /not_authorized/);
if (process.env.OAUTH_PROBE_OFFLINE_BUNDLE) {
  let posted = 0;
  let trafficReads = 0;
  let uploadedBody;
  const bundle = readFileSync(process.env.OAUTH_PROBE_OFFLINE_BUNDLE);
  const refs = new Set();
  const runUpload = (from, until) => uploadIsolatedOAuthProbe({
    env: { ...uploadEnv, APPROVAL: ["UPLOAD_ISOLATED_OAUTH_PROBE", head, PROBE_CHECKSUM, from, until].join(" ") },
    head, bundle, clock: () => Date.parse(start) - 1,
    transport: async (url, options) => {
      assert.equal(options.redirect, "error");
      const reply = result => ({ ok: true, json: async () => ({ success: true, result }) });
      if (url.startsWith("https://api.github.com/")) {
        const tag = JSON.parse(options.body);
        assert.equal(options.method, "POST");
        assert.equal(tag.sha, head);
        const windowId = createHash("sha256").update(JSON.stringify([from, until])).digest("hex");
        assert.equal(tag.ref, "refs/tags/isolated-oauth-probe-upload-" + PROBE_CHECKSUM + "-" + windowId);
        if (refs.has(tag.ref)) return { ok: false, status: 422, json: async () => ({}) };
        refs.add(tag.ref);
        return { ok: true, status: 201, json: async () => ({
          ref: tag.ref, object: { sha: head, type: "commit" }
        }) };
      }
      if (url.endsWith("/versions?deploy=false")) {
        posted++;
        assert.equal(options.method, "POST");
        uploadedBody = JSON.parse(options.body);
        assert.equal(uploadedBody.bindings.find(binding => binding.name === ingress).version_id, INGRESS_VERSION);
        return reply({ id: candidate });
      }
      assert.equal(options.method, "GET");
      if (url.endsWith("/deployments")) {
        trafficReads++;
        return reply([{ id: "test", created_on: start, versions: [{ version_id: DISABLED_ACTIVE, percentage: 100 }] }]);
      }
      if (url.endsWith(SECRET_SOURCE)) return reply(evidence(SECRET_SOURCE,
        ["GUESTY_OPEN_API_CLIENT_ID", "GUESTY_OPEN_API_CLIENT_SECRET"]).version);
      if (url.endsWith(INGRESS_VERSION)) return reply(evidence(INGRESS_VERSION, [ingress]).version);
      assert.ok(url.endsWith(candidate + "?include=modules"));
      return reply({ ...uploadedBody, id: candidate, bindings: uploadedBody.bindings.map(binding =>
        binding.type === "inherit" ? { name: binding.name, type: "secret_text" } : binding) });
    }
  });
  const report = await runUpload(start, cutoff);
  assert.equal(posted, 1);
  assert.equal(trafficReads, 3);
  assert.equal(report.deployed, false);
  assert.equal(report.trafficUnchanged, true);
  assert.equal(report.candidate, candidate);
  await assert.rejects(runUpload(start, cutoff), /upload_request_failed/);
  assert.equal(posted, 1);
  const later = value => new Date(Date.parse(value) + 180_000).toISOString();
  await runUpload(later(start), later(cutoff));
  assert.equal(posted, 2);
  assert.equal(refs.size, 2);
}
console.log("PASS: pinned version-only upload plan and independently gated Cloudflare-only recovery");
