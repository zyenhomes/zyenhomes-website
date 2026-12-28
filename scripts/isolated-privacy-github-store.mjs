import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { TARGET } from "./nonblocking-upload-preflight.mjs";

const api = "https://api.github.com/repos/zyenhomes/zyenhomes-website/git";
const productionBranch = "ops/isolated-privacy-recovery";
const prefix = "isolated-privacy-recovery-v1 ";
const isSha = value => typeof value === "string" && /^[a-f0-9]{40}$/.test(value);

export function createGithubPrivacyStore(options) {
  return createStore(options, productionBranch);
}

export function createGithubPrivacySmokeStore({ request, baseSha, runId }) {
  if (typeof runId !== "string" || !/^[1-9][0-9]{0,19}$/.test(runId)) {
    throw Error("isolated_privacy_run_invalid");
  }
  return createStore({
    request, baseSha, accountId: "0".repeat(32), key: "00".repeat(32)
  }, "ops/isolated-privacy-smoke/" + runId);
}

function createStore({ request, key, baseSha, accountId }, branch) {
  if (typeof request !== "function" || !/^[a-f0-9]{64}$/.test(key ?? "") ||
      !isSha(baseSha) || !/^[a-f0-9]{32}$/.test(accountId ?? "")) {
    throw Error("isolated_privacy_github_store_invalid");
  }
  const secret = Buffer.from(key, "hex");
  const aad = parent => Buffer.from([api, branch, TARGET, accountId, parent].join("\n"));

  function seal(record, parent) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", secret, nonce);
    cipher.setAAD(aad(parent));
    const body = Buffer.concat([cipher.update(JSON.stringify(record)), cipher.final()]);
    return prefix + Buffer.concat([nonce, cipher.getAuthTag(), body]).toString("base64url");
  }

  function unseal(message, parent) {
    try {
      if (!message.startsWith(prefix) || message.length > 16_384) throw Error();
      const bytes = Buffer.from(message.slice(prefix.length), "base64url");
      const cipher = createDecipheriv("aes-256-gcm", secret, bytes.subarray(0, 12));
      cipher.setAAD(aad(parent));
      cipher.setAuthTag(bytes.subarray(12, 28));
      return JSON.parse(Buffer.concat([cipher.update(bytes.subarray(28)), cipher.final()]));
    } catch {
      throw Error("isolated_privacy_checkpoint_unreadable");
    }
  }

  async function call(path, method = "GET", data, allowMissing = false) {
    try {
      const options = { method, redirect: "error", signal: AbortSignal.timeout(15_000) };
      if (data) {
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify(data);
      }
      const response = await request(api + path, options);
      if (allowMissing && response.status === 404) return null;
      if (!response.ok) throw Error();
      return await response.json();
    } catch {
      throw Error("isolated_privacy_github_request_failed");
    }
  }

  async function readState({ allowInitialize = false } = {}) {
    const ref = await call("/ref/heads/" + branch, "GET", undefined, true);
    if (ref === null && !allowInitialize) throw Error("isolated_privacy_github_ref_missing");
    const head = ref === null ? baseSha : ref.object?.sha;
    if (!isSha(head)) throw Error("isolated_privacy_github_ref_invalid");
    const commit = await call("/commits/" + head);
    if (commit.sha !== head || !isSha(commit.tree?.sha)) {
      throw Error("isolated_privacy_github_commit_invalid");
    }
    if (ref === null) return { head, tree: commit.tree.sha, missing: true, record: null };
    const parent = commit.parents?.length === 1 && commit.parents[0].sha;
    if (!isSha(parent) || typeof commit.message !== "string") {
      throw Error("isolated_privacy_github_commit_invalid");
    }
    const record = unseal(commit.message, parent);
    if (record !== null && (!/^[1-9][0-9]{0,19}$/.test(record?.runId ?? "") ||
        record.checkpoint?.accountId !== accountId || record.checkpoint?.target !== TARGET)) {
      throw Error("isolated_privacy_checkpoint_invalid");
    }
    return { head, tree: commit.tree.sha, missing: false, record };
  }

  async function publish(state, record) {
    const message = seal(record, state.head);
    if (message.length > 16_384) throw Error("isolated_privacy_checkpoint_too_large");
    const commit = await call("/commits", "POST", {
      message, tree: state.tree, parents: [state.head]
    });
    if (!isSha(commit.sha)) throw Error("isolated_privacy_github_commit_invalid");
    if (state.missing) {
      await call("/refs", "POST", { ref: "refs/heads/" + branch, sha: commit.sha });
    } else {
      await call("/refs/heads/" + branch, "PATCH", { sha: commit.sha, force: false });
    }
    // Confirm persistence through a fresh ref and decrypted commit read before apply.
    if ((await readState()).head !== commit.sha) throw Error("isolated_privacy_github_ref_changed");
  }

  return {
    async initialize() {
      const state = await readState({ allowInitialize: true });
      if (!state.missing) throw Error("isolated_privacy_github_ref_already_exists");
      await publish(state, null);
    },
    async save(runId, checkpoint) {
      const state = await readState();
      if (state.record !== null) throw Error("isolated_privacy_checkpoint_pending");
      await publish(state, { runId, checkpoint });
    },
    async load() {
      const state = await readState();
      return state.record === null ? null : { ...state.record, revision: state.head };
    },
    async clear(record) {
      const state = await readState();
      if (state.head !== record.revision) throw Error("isolated_privacy_github_ref_changed");
      await publish(state, null);
    }
  };
}
