import assert from "node:assert/strict";
import { mkdtemp, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { createIsolatedPrivacyRecovery } from "./isolated-privacy-recovery.mjs";
import { createIsolatedPrivacySettings } from "./isolated-privacy-settings.mjs";
import { TARGET } from "./nonblocking-upload-preflight.mjs";

const accountId = "b".repeat(32);
const baseline = {
  enabled: true, head_sampling_rate: 0.25,
  logs: { enabled: true, invocation_logs: true, destinations: [], persist: true },
  traces: { enabled: false, destinations: [] }
};
const disabled = { ...baseline, enabled: false, logs: { ...baseline.logs, enabled: false, invocation_logs: false } };
const prefix = "https://api.cloudflare.com/client/v4/accounts/" + accountId + "/workers/scripts/" + TARGET;

function fixture() {
  let current = structuredClone(baseline);
  let checkpoint;
  const calls = [];
  const state = { scriptTails: [], tails: [], activeTails: [], rejectRestore: false, loseApply: false, loseRestore: false };
  const request = async (url, options) => {
    assert.equal(options.redirect, "error");
    assert.ok(options.signal instanceof AbortSignal);
    assert.ok([prefix + "/script-settings", prefix + "/settings"].includes(url));
    calls.push([options.method, url.slice(prefix.length)]);
    if (options.method === "PATCH") {
      if (state.beforePatch) await state.beforePatch();
      else assert.ok(checkpoint);
      assert.equal(url, prefix + "/script-settings");
      assert.deepEqual(Object.keys(JSON.parse(options.body)), ["observability"]);
      const next = JSON.parse(options.body).observability;
      assert.deepEqual(next, next.enabled ? baseline : disabled);
      if (next.enabled && state.rejectRestore) throw Error("private transport error");
      current = next.enabled || !state.omitAfterApply ? next : state.omittedValue;
      if ((!next.enabled && state.loseApply) || (next.enabled && state.loseRestore)) {
        throw Error("private transport error");
      }
    } else {
      assert.equal(options.method, "GET");
      assert.equal(options.body, undefined);
    }
    const result = url.endsWith("/script-settings")
      ? { observability: current, tail_consumers: state.scriptTails, logpush: false }
      : { observability: Object.hasOwn(state, "versionObservability") ? state.versionObservability : current, logpush: false, tail_consumers: current?.enabled ? state.tails : state.activeTails, bindings: [{ text: "private binding" }] };
    if (result.observability === undefined) delete result.observability;
    return { ok: true, json: async () => ({ success: true, result: structuredClone(result) }) };
  };
  const client = (options = {}) => createIsolatedPrivacySettings({ accountId, request, ...options });
  return {
    ...client(), client, calls, state, checkpoint: () => checkpoint, current: () => current,
    saveCheckpoint: async value => { checkpoint = value; },
    change: value => { current = value; },
    patches: () => calls.filter(([method]) => method === "PATCH").length
  };
}

{
  const f = fixture();
  const result = await f.temporarilyDisable({
    saveCheckpoint: f.saveCheckpoint,
    operation: async evidence => {
      assert.equal(evidence, "explicit_disabled_flags");
      assert.deepEqual(f.current(), disabled);
      assert.deepEqual(f.calls.slice(-2), [["GET", "/script-settings"], ["GET", "/settings"]]);
      f.state.loseRestore = true;
      return "offline";
    }
  });
  assert.equal(result, "offline");
  assert.deepEqual(f.current(), baseline);
  assert.deepEqual(f.checkpoint().observability, baseline);
  assert.equal(f.patches(), 2);
}

for (const tails of [undefined, null, {}, [{ service: "test-tail" }]]) {
  const f = fixture();
  f.state.scriptTails = null;
  f.state.tails = tails;
  await assert.rejects(f.temporarilyDisable({
    saveCheckpoint: f.saveCheckpoint, operation: assert.fail
  }), /tail_unverified/);
  assert.equal(f.patches(), 0);
  assert.equal(f.checkpoint(), undefined);
}

{
  const f = fixture();
  f.state.scriptTails = null;
  await f.temporarilyDisable({
    saveCheckpoint: f.saveCheckpoint, operation: async () => assert.deepEqual(f.current(), disabled)
  });
  assert.deepEqual(f.current(), baseline);
  assert.equal(f.patches(), 2);
}

for (const scriptTails of [undefined, {}, [{ service: "test-tail" }]]) {
  const f = fixture();
  f.state.scriptTails = scriptTails;
  await assert.rejects(f.temporarilyDisable({
    saveCheckpoint: f.saveCheckpoint, operation: assert.fail
  }), /tail_unverified/);
  assert.equal(f.patches(), 0);
}

{
  const f = fixture();
  f.state.versionObservability = baseline;
  await assert.rejects(f.temporarilyDisable({
    saveCheckpoint: f.saveCheckpoint, operation: assert.fail
  }), /settings_changed/);
  assert.deepEqual(f.current(), baseline);
}

{
  const f = fixture();
  f.state.activeTails = [{ service: "test-tail" }];
  await assert.rejects(f.temporarilyDisable({
    saveCheckpoint: f.saveCheckpoint, operation: assert.fail
  }), /tail_unverified/);
  assert.deepEqual(f.current(), baseline);
  assert.equal(f.patches(), 2);
}

{
  const f = fixture();
  await assert.rejects(f.temporarilyDisable({
    saveCheckpoint: async () => { throw Error("checkpoint unavailable"); }, operation: assert.fail
  }), /checkpoint unavailable/);
  assert.equal(f.patches(), 0);
}

{
  const f = fixture();
  f.state.loseApply = true;
  await assert.rejects(f.temporarilyDisable({
    saveCheckpoint: f.saveCheckpoint, operation: assert.fail
  }), /settings_request_failed/);
  assert.deepEqual(f.current(), baseline);
  assert.equal(f.patches(), 2);
}

{
  const f = fixture();
  await assert.rejects(f.temporarilyDisable({
    saveCheckpoint: f.saveCheckpoint, operation: async () => { throw Error("operation failed"); }
  }), /operation failed/);
  assert.deepEqual(f.current(), baseline);
}

{
  const f = fixture();
  f.state.rejectRestore = true;
  await assert.rejects(f.temporarilyDisable({
    saveCheckpoint: f.saveCheckpoint, operation: async () => {}
  }), /independent_recovery_required/);
  assert.equal(f.patches(), 3);
  const checkpoint = JSON.parse(JSON.stringify(f.checkpoint()));
  await assert.rejects(f.client().restore({ ...checkpoint, accountId: "c".repeat(32) }), /checkpoint_invalid/);
  await assert.rejects(f.client().restore({ ...checkpoint, target: "another-worker" }), /checkpoint_invalid/);
  const concurrentEdit = { ...disabled, head_sampling_rate: 0.5 };
  f.change(concurrentEdit);
  await assert.rejects(f.client().restore(checkpoint), /recovery_conflict/);
  assert.equal(f.patches(), 3);
  f.change(disabled);
  f.state.rejectRestore = false;
  await f.client().restore(checkpoint);
  await f.client().restore(checkpoint);
  assert.deepEqual(f.current(), baseline);
  assert.equal(f.patches(), 4);
}


{
  const f = fixture();
  await assert.rejects(f.temporarilyDisable({
    saveCheckpoint: f.saveCheckpoint,
    operation: async () => { f.state.versionObservability = disabled; }
  }), /independent_recovery_required/);
  assert.deepEqual(f.current(), baseline);
  await assert.rejects(f.client().restore(f.checkpoint()), /restore_unverified/);
  f.state.versionObservability = baseline;
  await f.client().restore(f.checkpoint());
  assert.equal(f.patches(), 2);
}

{
  const directory = await mkdtemp(join(tmpdir(), "isolated-privacy-"));
  try {
    const f = fixture();
    f.state.scriptTails = null;
    const openRecovery = () => createIsolatedPrivacyRecovery({ directory, accountId, settings: f.client() });
    f.state.beforePatch = async () => {
      const entries = await readdir(directory);
      assert.equal(entries.length, 1);
      assert.ok(entries[0].endsWith(".json"));
    };

    f.state.rejectRestore = true;
    await assert.rejects(openRecovery().exercise("100"), /independent_recovery_required/);
    assert.deepEqual(f.current(), disabled);
    assert.equal((await readdir(directory)).length, 1);
    await assert.rejects(openRecovery().recover("101"), /checkpoint_run_mismatch/);
    await assert.rejects(openRecovery().exercise("101"), /checkpoint_pending/);
    assert.equal(f.patches(), 3);
    f.state.rejectRestore = false;
    assert.equal(await openRecovery().recover("100"), true);
    assert.deepEqual(f.current(), baseline);
    assert.deepEqual(await readdir(directory), []);
    assert.equal(await openRecovery().recover("100"), false);
    assert.deepEqual(await openRecovery().exercise("102"), { privacyVerified: true, privacyEvidence: "explicit_disabled_flags" });
    assert.deepEqual(await readdir(directory), []);
  } finally {
    await rm(directory, { recursive: true });
  }
}

{
  const f = fixture();
  const checkpoint = { schema: 1, accountId, target: TARGET, observability: baseline };
  await f.saveCheckpoint(checkpoint);
  const independent = f.client({ allowAbsentRecovery: true });
  f.change(undefined);
  await assert.rejects(f.restore(checkpoint), /recovery_conflict/);
  f.state.versionObservability = { enabled: false };
  await assert.rejects(independent.restore(checkpoint), /recovery_conflict/);
  delete f.state.versionObservability;
  f.state.activeTails = [{ service: "unexpected" }];
  await assert.rejects(independent.restore(checkpoint), /tail_unverified/);
  assert.equal(f.patches(), 0);

  f.state.activeTails = [];
  f.state.scriptTails = null;
  await independent.restore(checkpoint);
  assert.deepEqual(f.current(), baseline);
  assert.equal(f.patches(), 1);
}

for (const shape of [undefined, null, {}]) {
  const f = fixture();
  f.state.scriptTails = null;
  f.state.omitAfterApply = true;
  f.state.omittedValue = shape;
  const result = await f.temporarilyDisable({
    saveCheckpoint: f.saveCheckpoint,
    operation: async evidence => {
      assert.deepEqual(f.calls.slice(-2), [["GET", "/script-settings"], ["GET", "/settings"]]);
      assert.deepEqual(f.current(), shape);
      return evidence;
    }
  });
  assert.equal(result, "omitted_after_acknowledged_patch");
  assert.equal(f.checkpoint().schema, 2);
  assert.equal(f.patches(), 2);
  assert.deepEqual(f.current(), baseline);
}

{
  const f = fixture();
  f.change(undefined);
  await assert.rejects(f.temporarilyDisable({
    saveCheckpoint: f.saveCheckpoint, operation: assert.fail
  }), /baseline_unverified/);
  assert.equal(f.checkpoint(), undefined);
  assert.equal(f.patches(), 0);
}

{
  const f = fixture();
  f.state.omitAfterApply = true;
  f.state.loseApply = true;
  await assert.rejects(f.temporarilyDisable({
    saveCheckpoint: f.saveCheckpoint, operation: assert.fail
  }), /settings_request_failed/);
  assert.deepEqual(f.current(), baseline);
  assert.equal(f.patches(), 2);
}

{
  const f = fixture();
  f.state.omitAfterApply = true;
  f.state.versionObservability = baseline;
  await assert.rejects(f.temporarilyDisable({
    saveCheckpoint: f.saveCheckpoint, operation: assert.fail
  }), /independent_recovery_required/);
  assert.equal(f.patches(), 1);
  delete f.state.versionObservability;
  await f.client().restore(f.checkpoint());
  assert.deepEqual(f.current(), baseline);
  assert.equal(f.patches(), 2);
}

console.log("PASS: paired tail checks, privacy readback, durable checkpoint, automatic restoration and independent recovery");
