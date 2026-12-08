import assert from "node:assert/strict";
import {REVIEW_VERSION} from "./inspect-exact-production-worker-modules-readonly.mjs";

export const REVIEW_COMPATIBILITY_DATE = "2026-10-24";

export const PRESERVATION_BINDING_TYPES = new Map([
  ["BOOKING_DB", "d1"],
  ["GUESTY_TOKEN_KV", "kv_namespace"],
  ["BOOKING_RATE_LIMITER", "ratelimit"],
  ["GUESTY_CLIENT_ID", "secret_text"],
  ["GUESTY_CLIENT_SECRET", "secret_text"],
  ["GUESTY_OPEN_API_CLIENT_ID", "secret_text"],
  ["GUESTY_OPEN_API_CLIENT_SECRET", "secret_text"],
  ["GUESTY_WEBHOOK_SECRET", "secret_text"],
  ["ZYEN_QUOTE_TEST_KEY", "secret_text"],
  ["BOOKING_REQUESTS_ENABLED", "plain_text"],
  ["GUESTY_WEBHOOKS_ENABLED", "plain_text"]
]);

// Build the request in memory from independently verified version responses.
export function planProductionWorkerPreservation(version, runtimeEvidence) {
  assert.equal(version.id, REVIEW_VERSION, "exact source version required");
  const {main_module, compatibility_date, compatibility_flags} = version;
  assert.equal(compatibility_date, REVIEW_COMPATIBILITY_DATE, "unexpected exact-version compatibility date");
  assert.equal(runtimeEvidence?.version, REVIEW_VERSION, "runtime evidence version mismatch");
  assert.equal(runtimeEvidence.compatibilityDate, compatibility_date, "runtime evidence date mismatch");
  assert.deepEqual(runtimeEvidence.explicitFlags, [], "runtime evidence flags mismatch");
  if (compatibility_flags !== undefined)
    assert.deepEqual(compatibility_flags, runtimeEvidence.explicitFlags, "module response flags disagree");

  const moduleNames = new Set();
  const modules = version.modules.map(({name, content_type, content_base64}) => {
    assert.ok(typeof name === "string" && name.length && !moduleNames.has(name), "invalid module name");
    assert.ok(typeof content_type === "string" && content_type.length, "missing module content type");
    assert.ok(typeof content_base64 === "string" &&
      Buffer.from(content_base64, "base64").toString("base64") === content_base64, "invalid module bytes");
    moduleNames.add(name);
    return {name, content_type, content_base64};
  });
  assert.ok(moduleNames.has(main_module), "missing entry module");

  const bindingsByName = new Map();
  for (const binding of version.bindings) {
    const {name, type} = binding;
    assert.ok(typeof name === "string" && name.length && typeof type === "string" && type.length &&
      !bindingsByName.has(name), "invalid binding metadata");
    bindingsByName.set(name, binding);
  }
  for (const [name, type] of PRESERVATION_BINDING_TYPES) {
    assert.equal(bindingsByName.get(name)?.type, type, "unresolved required binding");
  }

  const bindings = [...bindingsByName.values()].map(binding => {
    const {name} = binding;
    if (name === "BOOKING_REQUESTS_ENABLED" || name === "GUESTY_WEBHOOKS_ENABLED") {
      assert.equal(binding.text, "false", "unexpected baseline flag");
      return {name, type: "plain_text", text: name === "BOOKING_REQUESTS_ENABLED" ? "false" : "true"};
    }
    return {name, type: "inherit", version_id: REVIEW_VERSION};
  });
  return {main_module, compatibility_date, compatibility_flags: [...runtimeEvidence.explicitFlags], modules, bindings};
}

