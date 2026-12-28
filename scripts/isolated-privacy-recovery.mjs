import { randomUUID } from "node:crypto";
import { link, open, readFile, unlink } from "node:fs/promises";
import { isAbsolute, join } from "node:path";
import { TARGET } from "./nonblocking-upload-preflight.mjs";

// Use a private durable directory shared by the apply and recovery runners.
// The caller must hold the isolated deployment lock for either operation.
export function createIsolatedPrivacyRecovery({ directory, accountId, settings }) {
  if (typeof directory !== "string" || !isAbsolute(directory) ||
      !/^[a-f0-9]{32}$/.test(accountId ?? "")) throw Error("isolated_privacy_store_invalid");
  const active = join(directory, TARGET + "-" + accountId + ".json");

  async function syncDirectory() {
    // Production recovery uses a POSIX durable volume. Windows supports local tests.
    if (process.platform === "win32") return;
    const handle = await open(directory, "r");
    try {
      await handle.sync();
    } finally {
      await handle.close();
    }
  }

  async function save(runId, checkpoint) {
    const pending = active + "." + randomUUID();
    const handle = await open(pending, "wx", 0o600);
    try {
      try {
        await handle.writeFile(JSON.stringify({ runId, checkpoint }));
        await handle.sync();
      } finally {
        await handle.close();
      }
      // Publish a complete record atomically without replacing an outstanding one.
      try {
        await link(pending, active);
      } catch (error) {
        if (error.code === "EEXIST") throw Error("isolated_privacy_checkpoint_pending");
        throw error;
      }
      await syncDirectory();
    } finally {
      await unlink(pending);
    }
  }

  async function load() {
    let record;
    try {
      record = JSON.parse(await readFile(active, "utf8"));
    } catch (error) {
      if (error.code === "ENOENT") return null;
      throw Error("isolated_privacy_checkpoint_unreadable");
    }
    return record;
  }

  async function clear() {
    await unlink(active);
    await syncDirectory();
  }

  return createPrivacyRecovery({ settings, store: { save, load, clear } });
}

export function createPrivacyRecovery({ settings, store }) {
  function validateRun(runId) {
    if (typeof runId !== "string" || !/^[1-9][0-9]{0,19}$/.test(runId)) {
      throw Error("isolated_privacy_run_invalid");
    }
  }

  async function recover(runId) {
    validateRun(runId);
    const record = await store.load();
    if (record === null) return false;
    if (record?.runId !== runId) throw Error("isolated_privacy_checkpoint_run_mismatch");
    await settings.restore(record.checkpoint);
    await store.clear(record);
    return true;
  }

  async function exercise(runId) {
    validateRun(runId);
    const report = await settings.temporarilyDisable({
      saveCheckpoint: checkpoint => store.save(runId, checkpoint),
      operation: async privacyEvidence => ({ privacyVerified: true, privacyEvidence })
    });
    if (!await recover(runId)) throw Error("isolated_privacy_checkpoint_missing");
    return report;
  }

  return { exercise, recover };
}
