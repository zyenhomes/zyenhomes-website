import assert from "node:assert/strict";
import { rehearseReplacement, TARGET } from "./rehearse-guesty-webhook-replacement.mjs";

const subscription = { url: TARGET.url, events: TARGET.events };
const order = ["preflight", "remove", "verifyAbsent", "create", "readSecret",
  "baselineStillActiveAndLatest", "stageSecret", "verifyVersion", "activate", "verifyFinal"];
const secret = "whsec_Zml4dHVyZQ==";
for (const fault of [undefined, ...order, "expired-after-create", "wrong-archive", "booking-enabled"]) {
  const calls = [];
  let now = 10;
  const results = {
    preflight: { old: { ...subscription, id: TARGET.oldId, disabled: true }, pending: 0,
      sameDestinationCount: 1, active: TARGET.baseline, latest: TARGET.baseline, traffic: 100,
      receiverEnabled: true, bookingEnabled: fault === "booking-enabled", publicRouteVerified: true,
      secureHandoffReady: true, archiveId: "fixture-d1" },
    remove: 204, verifyAbsent: true, create: { ...subscription, id: "fixture-replacement" },
    readSecret: secret, baselineStillActiveAndLatest: true, stageSecret: "fixture-version",
    verifyVersion: { id: "fixture-version", codePreserved: true, otherBindingsPreserved: true,
      signingBindingType: "secret_text", archiveId: fault === "wrong-archive" ? "wrong" : "fixture-d1",
      receiverEnabled: true, bookingEnabled: false, undeployed: true },
    activate: true, verifyFinal: true,
  };
  const fixture = Object.fromEntries(order.map(name => [name, async (...args) => {
    calls.push(name);
    if (name === "stageSecret") assert.deepEqual(args, ["GUESTY_WEBHOOK_SECRET", secret]);
    if (name === "remove") assert.deepEqual(args, [TARGET.oldId]);
    if (name === "create") assert.deepEqual(args, [subscription]);
    if (name === "activate") assert.deepEqual(args, ["fixture-version", 100]);
    if (fault === name) throw Error("Provider response unavailable: " + secret);
    if (fault === "expired-after-create" && name === "create") now = 100;
    return results[name];
  }]));
  const result = await rehearseReplacement({ fixture, clock: () => now, start: 0, end: 100 });
  assert.equal(result.completed, fault === undefined);
  assert.ok(!JSON.stringify(result).includes(secret));
  const last = { "expired-after-create": "create", "wrong-archive": "verifyVersion", "booking-enabled": "preflight" }[fault] ?? fault;
  assert.deepEqual(calls, last ? order.slice(0, order.indexOf(last) + 1) : order);
  if (fault) assert.equal(result.reconcileReadOnly, true);
}
console.log("PASS: workflow order, one mutation each, deadline, preserved archive and booking flag, private secret handoff, fail-closed reconciliation");
