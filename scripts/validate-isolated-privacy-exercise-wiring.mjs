import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { runPrivacyExercise } from "./run-isolated-privacy-exercise.mjs";

const head = "a".repeat(40);
const env = {
  GITHUB_SHA: head, GITHUB_REPOSITORY: "zyenhomes/zyenhomes-website",
  GITHUB_REF: "refs/heads/fast-track/nonblocking-inquiry", GITHUB_EVENT_NAME: "workflow_dispatch",
  GITHUB_RUN_ID: "100", GITHUB_RUN_ATTEMPT: "1", APPROVAL: "EXERCISE_ISOLATED_PRIVACY " + head,
  CLOUDFLARE_ACCOUNT_ID: "b".repeat(32), CLOUDFLARE_ISOLATED_UPLOAD_TOKEN: "fake-cloudflare-token",
  GITHUB_TOKEN: "fake-github-token", ISOLATED_PRIVACY_RECOVERY_KEY: "c".repeat(64)
};
const blockedTransport = () => assert.fail("unexpected network access");
const options = { env, head, mode: "exercise", githubTransport: blockedTransport, cloudflareTransport: blockedTransport };
for (const overrides of [
  { APPROVAL: "wrong" }, { GITHUB_SHA: "wrong" }, { GITHUB_REF: "refs/heads/main" },
  { GITHUB_EVENT_NAME: "pull_request" }, { GITHUB_RUN_ATTEMPT: "2" }
]) {
  await assert.rejects(runPrivacyExercise({ ...options, env: { ...env, ...overrides } }), /not_authorized/);
}
await assert.rejects(runPrivacyExercise({
  ...options, mode: "recover", env: { ...env, APPROVAL: "RECOVER_ISOLATED_PRIVACY " + head + "  99" }
}), /not_authorized/);

for (const [mode, approval] of [
  ["exercise", env.APPROVAL], ["recover", env.APPROVAL],
  ["recover", "RECOVER_ISOLATED_PRIVACY " + head + " 99"]
]) {
  let githubReads = 0;
  const githubTransport = async (url, request) => {
    githubReads++;
    assert.equal(url, "https://api.github.com/repos/zyenhomes/zyenhomes-website/git/ref/heads/ops/isolated-privacy-recovery");
    assert.equal(request.method, "GET");
    assert.equal(request.headers.Authorization, "Bearer fake-github-token");
    return { status: 404 };
  };
  await assert.rejects(runPrivacyExercise({
    ...options, mode, env: { ...env, APPROVAL: approval }, githubTransport
  }), /ref_missing/);
  assert.equal(githubReads, 1);
}

const workflow = await readFile(new URL("../.github/workflows/create-isolated-flag-version.yml", import.meta.url), "utf8");
const jobBlocks = workflow.replace(/\r\n/g, "\n").split(/(?=\n  [a-z_]+:\n)/);
const jobs = jobBlocks.filter(block => /^\n  (exercise|recover)_isolated_privacy:\n/.test(block)).join("");
assert.match(jobs, /\n  recover_isolated_privacy:\n/);
assert.match(jobs, /exercise_isolated_privacy:[\s\S]*?\$\{\{ false && github\.event_name/);
assert.equal(jobs.match(/github\.event_name == 'workflow_dispatch'/g)?.length, 2);
assert.equal(jobs.match(/github\.ref == 'refs\/heads\/fast-track\/nonblocking-inquiry'/g)?.length, 2);
assert.match(jobs, /github\.run_attempt == '1'/);
assert.equal(jobs.match(/inputs\.confirmation == format\('EXERCISE_ISOLATED_PRIVACY \{0\}', github\.sha\)/g)?.length, 2);
assert.match(jobs, /needs\.exercise_isolated_privacy\.result == 'failure'/);
assert.match(jobs, /startsWith\(inputs\.confirmation, format\('RECOVER_ISOLATED_PRIVACY/);
assert.equal(jobs.match(/group: zyenhomes-nonblocking-isolated-deployment/g)?.length, 2);
assert.match(jobs, /needs: exercise_isolated_privacy/);
assert.doesNotMatch(jobs, /GUESTY_|wrangler|deploy WORKER/i);
console.log("PASS: exact-head authorization, missing-store block before Cloudflare, and exact-head manual workflow gates");
