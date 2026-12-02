import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { createGithubPrivacySmokeStore, createGithubPrivacyStore } from "./isolated-privacy-github-store.mjs";
import { createPrivacyRecovery } from "./isolated-privacy-recovery.mjs";
import { TARGET } from "./nonblocking-upload-preflight.mjs";

const { GITHUB_REPOSITORY, GITHUB_RUN_ID, GITHUB_TOKEN, SMOKE_BASE_SHA } = process.env;
if (GITHUB_REPOSITORY !== "zyenhomes/zyenhomes-website" || !GITHUB_TOKEN) {
  throw Error("isolated_privacy_smoke_context_invalid");
}
const mode = process.argv[2];
const useProtectedStore = process.argv[3] === "--protected";
const accountId = useProtectedStore ? process.env.RECOVERY_ACCOUNT_ID : "0".repeat(32);
const key = process.env.ISOLATED_PRIVACY_RECOVERY_KEY?.trim().toLowerCase();
if (useProtectedStore && !/^[0-9a-f]{64}$/.test(key ?? "")) {
  throw Error("isolated_privacy_recovery_key_must_be_64_hex_characters");
}
const checkpoint = {
  schema: 1,
  target: TARGET,
  accountId,
  observability: { enabled: true, logs: { enabled: true, invocation_logs: true } }
};
const request = (url, options) => fetch(url, {
  ...options,
  headers: {
    ...options.headers, Authorization: "Bearer " + GITHUB_TOKEN,
    Accept: "application/vnd.github+json"
  }
});
const store = useProtectedStore
  ? createGithubPrivacyStore({
    request, baseSha: SMOKE_BASE_SHA, accountId, key
  })
  : createGithubPrivacySmokeStore({ request, baseSha: SMOKE_BASE_SHA, runId: GITHUB_RUN_ID });

if (mode === "write") {
  await store.initialize();
  await store.save(GITHUB_RUN_ID, checkpoint);
  if (!isDeepStrictEqual((await store.load()).checkpoint, checkpoint)) {
    throw Error("isolated_privacy_smoke_checkpoint_mismatch");
  }
  console.log("Synthetic checkpoint published and read back");
} else if (mode === "recover") {
  const recovery = createPrivacyRecovery({
    store,
    settings: { async restore(candidate) {
      if (!isDeepStrictEqual(candidate, checkpoint)) throw Error("isolated_privacy_smoke_checkpoint_mismatch");
    } }
  });
  assert.equal(await recovery.recover(GITHUB_RUN_ID), true);
  assert.equal(await store.load(), null);
  console.log("Independent runner verified the synthetic checkpoint and cleared it");
} else {
  throw Error("isolated_privacy_smoke_mode_invalid");
}
