import assert from "node:assert/strict";
import { createGithubPrivacySmokeStore } from "./isolated-privacy-github-store.mjs";
import { createPrivacyRecovery } from "./isolated-privacy-recovery.mjs";
import { TARGET } from "./nonblocking-upload-preflight.mjs";

const { GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_TOKEN, SMOKE_BASE_SHA } = process.env;
if (GITHUB_REPOSITORY !== "zyenhomes/zyenhomes-website" || !GITHUB_TOKEN) {
  throw Error("isolated_privacy_smoke_context_invalid");
}
const mode = process.argv[2];
const checkpoint = {
  schema: 1,
  target: TARGET,
  accountId: "0".repeat(32),
  observability: { enabled: true, logs: { enabled: true, invocation_logs: true } }
};
const store = createGithubPrivacySmokeStore({
  baseSha: SMOKE_BASE_SHA,
  runId: GITHUB_RUN_ID,
  request: (url, options) => fetch(url, {
    ...options,
    headers: {
      ...options.headers, Authorization: "Bearer " + GITHUB_TOKEN,
      Accept: "application/vnd.github+json"
    }
  })
});

if (mode === "write") {
  await store.initialize();
  await store.save(GITHUB_RUN_ID, checkpoint);
  assert.deepEqual((await store.load()).checkpoint, checkpoint);
  console.log("Synthetic checkpoint published and read back");
} else if (mode === "recover") {
  const recovery = createPrivacyRecovery({
    store,
    settings: { async restore(candidate) { assert.deepEqual(candidate, checkpoint); } }
  });
  assert.equal(await recovery.recover(GITHUB_RUN_ID), true);
  assert.equal(await store.load(), null);
  console.log("Independent runner verified the synthetic checkpoint and cleared it");
} else {
  throw Error("isolated_privacy_smoke_mode_invalid");
}
