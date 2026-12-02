import { isDeepStrictEqual } from "node:util";
import { TARGET } from "./nonblocking-upload-preflight.mjs";
import { SCRIPT_SETTINGS_SUFFIX, verifyHandoffPrivacy } from "./v2-handoff-privacy.mjs";

function requireEmptyTail(settings) {
  if (!Array.isArray(settings?.tail_consumers) || settings.tail_consumers.length !== 0) {
    throw Error("isolated_privacy_tail_unverified");
  }
}

function requireRestorableBaseline(settings) {
  const obs = settings?.observability;
  if ([obs?.enabled, obs?.logs?.enabled, obs?.logs?.invocation_logs]
    .some(value => typeof value !== "boolean")) {
    throw Error("isolated_privacy_baseline_unverified");
  }
  const disabled = disabledObservability(obs);
  verifyHandoffPrivacy({ ...settings, observability: disabled });
  return obs;
}

function disabledObservability(baseline) {
  return {
    ...baseline,
    enabled: false,
    logs: { ...baseline.logs, enabled: false, invocation_logs: false }
  };
}

export function createIsolatedPrivacySettings({ accountId, request }) {
  if (!/^[a-f0-9]{32}$/.test(accountId ?? "") || typeof request !== "function") {
    throw Error("isolated_privacy_transport_invalid");
  }
  const base = "https://api.cloudflare.com/client/v4/accounts/" + accountId + "/workers/scripts/" + TARGET;
  async function settings(suffix, method, body) {
    let result;
    try {
      const options = { method, redirect: "error", signal: AbortSignal.timeout(15_000) };
      if (body) {
        options.headers = { "Content-Type": "application/json" };
        options.body = JSON.stringify(body);
      }
      const response = await request(base + suffix, options);
      if (!response?.ok) throw Error();
      const json = await response.json();
      if (json?.success !== true || !json.result || typeof json.result !== "object" ||
          Array.isArray(json.result)) throw Error();
      result = json.result;
    } catch {
      throw Error("isolated_privacy_settings_request_failed");
    }
    return result;
  }
  const read = () => settings(SCRIPT_SETTINGS_SUFFIX, "GET");
  const patch = observability => settings(SCRIPT_SETTINGS_SUFFIX, "PATCH", { observability });

  async function verify() {
    const [script, version] = await Promise.all([read(), settings("/settings", "GET")]);
    requireEmptyTail(script);
    requireEmptyTail(version);
    return script;
  }

  // Run recovery under the same exclusive lock as apply. Use the trusted checkpoint
  // for this account and run, after establishing that the original writer has stopped.
  async function restore(checkpoint) {
    if (checkpoint?.schema !== 1 || checkpoint.accountId !== accountId ||
        checkpoint.target !== TARGET) throw Error("isolated_privacy_checkpoint_invalid");
    const baseline = requireRestorableBaseline({
      observability: checkpoint.observability, logpush: false, tail_consumers: []
    });
    const current = (await read()).observability;
    if (isDeepStrictEqual(current, baseline)) return;
    if (!isDeepStrictEqual(current, disabledObservability(baseline))) {
      throw Error("isolated_privacy_recovery_conflict");
    }
    // The read after PATCH also covers a lost response after Cloudflare applied it.
    try {
      await patch(baseline);
    } catch {
      // Confirm the effect independently below.
    }
    if (!isDeepStrictEqual((await read()).observability, baseline)) {
      throw Error("isolated_privacy_restore_unverified");
    }
  }

  async function temporarilyDisable({ saveCheckpoint, operation }) {
    if (typeof saveCheckpoint !== "function" || typeof operation !== "function") {
      throw Error("isolated_privacy_callbacks_required");
    }
    const baseline = requireRestorableBaseline(await verify());
    const checkpoint = { schema: 1, accountId, target: TARGET, observability: structuredClone(baseline) };
    const disabled = disabledObservability(baseline);
    // The caller must durably persist the checkpoint outside the runner before returning.
    await saveCheckpoint(structuredClone(checkpoint));
    if (!isDeepStrictEqual((await verify()).observability, baseline)) {
      throw Error("isolated_privacy_baseline_changed");
    }

    try {
      if (!isDeepStrictEqual(baseline, disabled)) await patch(disabled);
      const active = await verify();
      verifyHandoffPrivacy(active);
      if (!isDeepStrictEqual(active.observability, disabled)) {
        throw Error("isolated_privacy_settings_changed");
      }
      return await operation();
    } finally {
      try {
        await restore(checkpoint);
      } catch {
        try {
          await restore(checkpoint);
        } catch {
          throw Error("isolated_privacy_independent_recovery_required");
        }
      }
    }
  }

  return { temporarilyDisable, restore };
}
