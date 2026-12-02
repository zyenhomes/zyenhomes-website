import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";
import { createGithubPrivacyStore } from "./isolated-privacy-github-store.mjs";
import { createPrivacyRecovery } from "./isolated-privacy-recovery.mjs";
import { createIsolatedPrivacySettings } from "./isolated-privacy-settings.mjs";
import { verifyRunnerPrivacy } from "./v2-handoff-privacy.mjs";

const repository = "zyenhomes/zyenhomes-website";
const github = "https://api.github.com/repos/" + repository + "/git";
const validRun = value => typeof value === "string" && /^[1-9][0-9]{0,19}$/.test(value);

function authenticate(transport, token) {
  return (url, options) => transport(url, {
    ...options,
    headers: { ...options.headers, Authorization: "Bearer " + token, Accept: "application/json" }
  });
}

export async function runPrivacyExercise({ env, head, mode, githubTransport, cloudflareTransport }) {
  verifyRunnerPrivacy(env);
  const { GITHUB_SHA, GITHUB_REPOSITORY, GITHUB_REF, GITHUB_EVENT_NAME, GITHUB_RUN_ID,
    GITHUB_RUN_ATTEMPT, APPROVAL, CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_ISOLATED_UPLOAD_TOKEN,
    GITHUB_TOKEN, ISOLATED_PRIVACY_RECOVERY_KEY } = env;
  const applyApproval = "EXERCISE_ISOLATED_PRIVACY " + head;
  const autoRecovery = mode === "recover" && APPROVAL === applyApproval;
  const manualRecovery = mode === "recover" &&
    typeof APPROVAL === "string" && APPROVAL.startsWith("RECOVER_ISOLATED_PRIVACY " + head + " ");
  const runId = manualRecovery ? APPROVAL.split(" ").at(-1) : GITHUB_RUN_ID;
  if (!/^[a-f0-9]{40}$/.test(head ?? "") || GITHUB_SHA !== head || GITHUB_REPOSITORY !== repository ||
      GITHUB_REF !== "refs/heads/fast-track/nonblocking-inquiry" || GITHUB_EVENT_NAME !== "workflow_dispatch" ||
      !validRun(runId) || !validRun(GITHUB_RUN_ID) || !GITHUB_TOKEN || !CLOUDFLARE_ISOLATED_UPLOAD_TOKEN ||
      !(autoRecovery || (manualRecovery && APPROVAL === "RECOVER_ISOLATED_PRIVACY " + head + " " + runId) ||
        (mode === "exercise" && APPROVAL === applyApproval && GITHUB_RUN_ATTEMPT === "1"))) {
    throw Error("isolated_privacy_workflow_not_authorized");
  }

  const gitRequest = authenticate(githubTransport, GITHUB_TOKEN);
  const store = createGithubPrivacyStore({
    request: gitRequest, baseSha: head, accountId: CLOUDFLARE_ACCOUNT_ID,
    key: ISOLATED_PRIVACY_RECOVERY_KEY?.trim().toLowerCase()
  });
  const settings = createIsolatedPrivacySettings({
    accountId: CLOUDFLARE_ACCOUNT_ID,
    request: authenticate(cloudflareTransport, CLOUDFLARE_ISOLATED_UPLOAD_TOKEN),
    // Run 46907823171: both GETs omitted the complete observability object after apply.
    // This exception applies only to independent recovery of that saved checkpoint.
    allowAbsentRecovery: manualRecovery && runId === "46907823171"
  });
  const recovery = createPrivacyRecovery({ settings, store });
  if (mode === "recover") return { recovered: await recovery.recover(runId) };

  if (await store.load() !== null) throw Error("isolated_privacy_checkpoint_pending");
  // GitHub creates this exact-head authorization marker atomically. An ambiguous
  // response consumes the authorization and blocks Cloudflare access.
  try {
    const ref = "refs/tags/isolated-privacy-exercise-" + head;
    const response = await gitRequest(github + "/refs", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15_000),
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ ref, sha: head })
    });
    if (response?.status !== 201) throw Error();
    const created = await response.json();
    if (created.ref !== ref || created.object?.sha !== head) throw Error();
  } catch {
    throw Error("isolated_privacy_exercise_claim_unverified");
  }
  return recovery.exercise(runId);
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const transport = fetch;
  try {
    const report = await runPrivacyExercise({
      env: process.env, mode: process.argv[2],
      head: execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
      githubTransport: transport, cloudflareTransport: transport
    });
    console.log(JSON.stringify(report));
  } catch (error) {
    console.error(/^isolated_privacy_[a-z_]+$/.test(error?.message)
      ? error.message : "isolated_privacy_workflow_failed");
    process.exitCode = 1;
  }
}
