import assert from "node:assert/strict";
import {REVIEW_VERSION} from "./inspect-exact-production-worker-modules-readonly.mjs";

import {planProductionWorkerPreservation, PRESERVATION_BINDING_TYPES as bindingTypes,
  REVIEW_COMPATIBILITY_DATE} from "./plan-production-worker-preservation.mjs";

const runtimeEvidence = {version: REVIEW_VERSION, compatibilityDate: REVIEW_COMPATIBILITY_DATE, explicitFlags: []};
const rehearse = version => planProductionWorkerPreservation(version, runtimeEvidence);

const fixture = {
  id: REVIEW_VERSION,
  main_module: "entry.js",
  compatibility_date: REVIEW_COMPATIBILITY_DATE,
  modules: [
    {name: "entry.js", content_type: "application/javascript+module",
      content_base64: Buffer.from("export default {};\r\n").toString("base64")},
    {name: "data.bin", content_type: "application/octet-stream",
      content_base64: Buffer.from([0, 128, 255]).toString("base64")}
  ],
  bindings: [...bindingTypes].map(([name, type]) => type !== "plain_text" ?
    {name, type, get text() { throw Error("secret value was accessed"); }} :
    {name, type, text: "false"})
};

const plan = rehearse(fixture);
const wire = JSON.parse(JSON.stringify(plan));
assert.deepEqual(wire.modules, fixture.modules);
assert.equal(wire.main_module, fixture.main_module);
assert.equal(wire.compatibility_date, fixture.compatibility_date);
assert.deepEqual(wire.compatibility_flags, []);
assert.throws(() => planProductionWorkerPreservation(fixture, {...runtimeEvidence, version:"latest"}), /version mismatch/);
assert.throws(() => planProductionWorkerPreservation(fixture, {...runtimeEvidence, explicitFlags:["nodejs_compat"]}), /flags mismatch/);
assert.deepEqual(wire.bindings, [
  ...[...bindingTypes].filter(([, type]) => type !== "plain_text")
    .map(([name]) => ({name, type: "inherit", version_id: REVIEW_VERSION})),
  {name: "BOOKING_REQUESTS_ENABLED", type: "plain_text", text: "false"},
  {name: "GUESTY_WEBHOOKS_ENABLED", type: "plain_text", text: "true"}
]);
for (const [input, error] of [
  [{id: "latest"}, /exact source version/],
  [{compatibility_date: undefined}, /unexpected exact-version compatibility date/],
  [{compatibility_flags: ["nodejs_compat"]}, /flags disagree/],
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
