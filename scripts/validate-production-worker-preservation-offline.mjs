import assert from "node:assert/strict";
import {REVIEW_VERSION} from "./inspect-exact-production-worker-modules-readonly.mjs";

const bindingTypes = new Map([
  ["GUESTY_CLIENT_ID", "secret_text"],
  ["GUESTY_CLIENT_SECRET", "secret_text"],
  ["GUESTY_OPEN_API_CLIENT_ID", "secret_text"],
  ["GUESTY_OPEN_API_CLIENT_SECRET", "secret_text"],
  ["GUESTY_WEBHOOK_SECRET", "secret_text"],
  ["ZYEN_QUOTE_TEST_KEY", "secret_text"],
  ["BOOKING_REQUESTS_ENABLED", "plain_text"],
  ["GUESTY_WEBHOOKS_ENABLED", "plain_text"]
]);

// Model the version request using synthetic data only. No client or transport.
function rehearse(version) {
  assert.equal(version.id, REVIEW_VERSION, "exact source version required");
  const {main_module, compatibility_date, compatibility_flags} = version;
  assert.ok(/^\d{4}-\d{2}-\d{2}$/.test(compatibility_date), "missing compatibility date");
  assert.ok(Array.isArray(compatibility_flags) &&
    compatibility_flags.every(flag => typeof flag === "string" && flag.length > 0),
  "missing or invalid compatibility flags");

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
  for (const [name, type] of bindingTypes) {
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
  return {main_module, compatibility_date, compatibility_flags: [...compatibility_flags], modules, bindings};
}

const fixture = {
  id: REVIEW_VERSION,
  main_module: "entry.js",
  compatibility_date: "2026-01-01",
  compatibility_flags: ["nodejs_compat"],
  modules: [
    {name: "entry.js", content_type: "application/javascript+module",
      content_base64: Buffer.from("export default {};\r\n").toString("base64")},
    {name: "data.bin", content_type: "application/octet-stream",
      content_base64: Buffer.from([0, 128, 255]).toString("base64")}
  ],
  bindings: [...bindingTypes].map(([name, type]) => type === "secret_text" ?
    {name, type, get text() { throw Error("secret value was accessed"); }} :
    {name, type, text: "false"})
};

const plan = rehearse(fixture);
const wire = JSON.parse(JSON.stringify(plan));
assert.deepEqual(wire.modules, fixture.modules);
assert.equal(wire.main_module, fixture.main_module);
assert.equal(wire.compatibility_date, fixture.compatibility_date);
assert.deepEqual(wire.compatibility_flags, fixture.compatibility_flags);
assert.deepEqual(wire.bindings, [
  ...[...bindingTypes].filter(([, type]) => type === "secret_text")
    .map(([name]) => ({name, type: "inherit", version_id: REVIEW_VERSION})),
  {name: "BOOKING_REQUESTS_ENABLED", type: "plain_text", text: "false"},
  {name: "GUESTY_WEBHOOKS_ENABLED", type: "plain_text", text: "true"}
]);
for (const [input, error] of [
  [{id: "latest"}, /exact source version/],
  [{compatibility_date: undefined}, /missing compatibility date/],
  [{compatibility_flags: undefined}, /compatibility flags/],
  [{main_module: "absent.js"}, /missing entry module/],
  [{modules: [...fixture.modules, fixture.modules[0]]}, /invalid module name/],
  [{modules: [{...fixture.modules[0], content_base64: "AB=="}]}, /invalid module bytes/],
  [{bindings: fixture.bindings.slice(1)}, /unresolved required binding/],
  [{bindings: fixture.bindings.map(binding => binding.name === "GUESTY_WEBHOOK_SECRET" ?
    {name: binding.name, type: "plain_text"} : binding)}, /unresolved required binding/],
  [{bindings: [...fixture.bindings, fixture.bindings[0]]}, /invalid binding metadata/],
  [{bindings: fixture.bindings.map(binding => binding.name === "BOOKING_REQUESTS_ENABLED" ?
    {...binding, text: "true"} : binding)}, /unexpected baseline flag/]
]) {
  assert.throws(() => rehearse({...fixture, ...input}), error);
}
console.log("PASS: fixture-only Worker module and pinned secret inheritance rehearsal");
