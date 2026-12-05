import { isDeepStrictEqual } from "node:util";
import { TARGET } from "./nonblocking-upload-preflight.mjs";
import { SCRIPT_SETTINGS_SUFFIX, verifyHandoffPrivacy } from "./v2-handoff-privacy.mjs";

function requireEmptyTail(settings) {
  if (!Array.isArray(settings?.tail_consumers) || settings.tail_consumers.length !== 0) {
    throw Error("isolated_privacy_tail_unverified");
  }
}

export function verifyPairedInquiryPrivacy(script,version,transition) {
  requireEmptyTail(version);
  if(script?.tail_consumers!==null)requireEmptyTail(script);
  // Omission is corroboration of the acknowledged, checkpointed PATCH only.
  // An initial read or a mixed/contradictory pair cannot establish it.
  if(transition==="omitted_after_acknowledged_patch"&&hasPairedAbsentObservability(script,version))
    return true;
  verifyHandoffPrivacy({...script,tail_consumers:[]});
  return verifyHandoffPrivacy(version);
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

function hasSameLoggingFlags(actual, expected) {
  return actual?.enabled === expected.enabled &&
    actual.logs?.enabled === expected.logs.enabled &&
    actual.logs?.invocation_logs === expected.logs.invocation_logs;
}

function disabledObservability(baseline) {
  return {
    ...baseline,
    enabled: false,
    logs: { ...baseline.logs, enabled: false, invocation_logs: false }
  };
}

function hasAbsentObservability(settings) {
  const value = settings.observability;
  return value == null || (typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === 0);
}

function hasPairedAbsentObservability(script, version) {
  return hasAbsentObservability(script) && hasAbsentObservability(version) &&
    script.logpush === false && version.logpush === false;
}

export function createIsolatedPrivacySettings({ accountId, request, allowAbsentRecovery = false }) {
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

  const readBoth = () => Promise.all([read(), settings("/settings", "GET")]);

  function requirePairedTails(script, version) {
    requireEmptyTail(version);
    if (script.tail_consumers !== null) requireEmptyTail(script);
  }

  async function verify() {
    const [script, version] = await readBoth();
    requirePairedTails(script, version);
    // Both reads are scoped to the same isolated Worker. An explicit null on the
    // script endpoint is corroborated only by an explicit empty version list.
    return { script: { ...script, tail_consumers: [] }, version };
  }

  // Run recovery under the same exclusive lock as apply. Use the trusted checkpoint
  // for this account and run, after establishing that the original writer has stopped.
  async function restore(checkpoint) {
    if (![1, 2].includes(checkpoint?.schema) || checkpoint.accountId !== accountId ||
        checkpoint.target !== TARGET) throw Error("isolated_privacy_checkpoint_invalid");
    const baseline = requireRestorableBaseline({
      observability: checkpoint.observability, logpush: false, tail_consumers: []
    });
    const [currentScript, currentVersion] = await readBoth();
    const current = currentScript.observability;
    if (isDeepStrictEqual(current, baseline)) {
      if (!hasSameLoggingFlags(currentVersion.observability, baseline)) {
        throw Error("isolated_privacy_restore_unverified");
      }
      return;
    }
    if (!isDeepStrictEqual(current, disabledObservability(baseline))) {
      if (!(allowAbsentRecovery || checkpoint.schema === 2) ||
          !hasPairedAbsentObservability(currentScript, currentVersion) ||
          isDeepStrictEqual(baseline, disabledObservability(baseline))) {
        throw Error("isolated_privacy_recovery_conflict");
      }
      requirePairedTails(currentScript, currentVersion);
    }
    // The read after PATCH also covers a lost response after Cloudflare applied it.
    try {
      await patch(baseline);
    } catch {
      // Confirm the effect independently below.
    }
    const [restoredScript, restoredVersion] = await readBoth();
    if (!isDeepStrictEqual(restoredScript.observability, baseline) ||
        !hasSameLoggingFlags(restoredVersion.observability, baseline)) {
      throw Error("isolated_privacy_restore_unverified");
    }
  }

  async function temporarilyDisable({ saveCheckpoint, operation, beforeRestore }) {
    if (typeof saveCheckpoint !== "function" || typeof operation !== "function" ||
        (beforeRestore !== undefined && typeof beforeRestore !== "function")) {
      throw Error("isolated_privacy_callbacks_required");
    }
    const before = await verify();
    const baseline = requireRestorableBaseline(before.script);
    if (!hasSameLoggingFlags(before.version.observability, baseline) || before.version.logpush !== false) {
      throw Error("isolated_privacy_baseline_unverified");
    }
    const checkpoint = { schema: 2, accountId, target: TARGET, observability: structuredClone(baseline) };
    const disabled = disabledObservability(baseline);
    // The caller must durably persist the checkpoint outside the runner before returning.
    await saveCheckpoint(structuredClone(checkpoint));
    const recheck = await verify();
    if (!isDeepStrictEqual(recheck.script.observability, baseline) ||
        !hasSameLoggingFlags(recheck.version.observability, baseline) ||
        recheck.script.logpush !== false || recheck.version.logpush !== false) {
      throw Error("isolated_privacy_baseline_changed");
    }

    try {
      const changed = !isDeepStrictEqual(baseline, disabled);
      if (changed) await patch(disabled);
      const { script, version } = await verify();
      // Cloudflare may remove the observability object on both reads after an
      // acknowledged disable. A missing baseline or failed PATCH cannot prove this transition.
      if (changed && hasPairedAbsentObservability(script, version)) {
        return await operation("omitted_after_acknowledged_patch");
      }
      verifyHandoffPrivacy(script);
      if (!isDeepStrictEqual(script.observability, disabled) ||
          !hasSameLoggingFlags(version.observability, disabled) || version.logpush !== false) {
        throw Error("isolated_privacy_settings_changed");
      }
      return await operation("explicit_disabled_flags");
    } finally {
      if (beforeRestore) await beforeRestore();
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
