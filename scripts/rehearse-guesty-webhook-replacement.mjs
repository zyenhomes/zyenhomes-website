// Offline cutover workflow. Tests inject all operations. No provider client is
// imported and invoking this file directly cannot perform a cutover.
export const TARGET = Object.freeze({
  oldId: "ep_3LbQr13E2fKSxBugKJSxLq7Yb7p",
  url: "https://zyenhomes-booking-api.brendan-nguyen-90f.workers.dev/api/webhooks/guesty/messages",
  events: Object.freeze(["reservation.messageReceived", "reservation.messageSent"]),
  baseline: "e843554a-3d79-4298-8ddc-bbef21c31c53",
});

function exactSubscription(item) {
  return item?.url === TARGET.url && Array.isArray(item.events) &&
    item.events.length === TARGET.events.length && TARGET.events.every(event => item.events.includes(event));
}

export async function rehearseReplacement({ fixture, clock, start, end }) {
  let stage = "preflight";
  const stop = () => ({ completed: false, stage, reconcileReadOnly: true });
  const inWindow = () => Number.isFinite(start) && Number.isFinite(end) &&
    end > start && end - start <= 900_000 && clock() >= start && clock() < end;
  try {
    if (!inWindow()) return stop();
    const before = await fixture.preflight();
    if (!exactSubscription(before?.old) || before.old.id !== TARGET.oldId ||
        before.old.disabled !== true || before.pending !== 0 ||
        before.sameDestinationCount !== 1 || before.active !== TARGET.baseline ||
        before.latest !== TARGET.baseline || before.traffic !== 100 || before.receiverEnabled !== true ||
        before.bookingEnabled !== false || before.publicRouteVerified !== true ||
        before.secureHandoffReady !== true || typeof before.archiveId !== "string" || !before.archiveId)
      return stop();
    stage = "delete";
    if (!inWindow() || await fixture.remove(TARGET.oldId) !== 204) return stop();
    stage = "verify-absence";
    if (await fixture.verifyAbsent(TARGET.oldId, TARGET.url) !== true) return stop();
    stage = "create";
    if (!inWindow()) return stop();
    const replacement = await fixture.create({ url: TARGET.url, events: [...TARGET.events] });
    if (!exactSubscription(replacement) || typeof replacement.id !== "string" ||
        !replacement.id || replacement.id === TARGET.oldId) return stop();
    stage = "read-secret";
    if (!inWindow()) return stop();
    const secret = await fixture.readSecret(TARGET.url);
    if (typeof secret !== "string" || !/^whsec_[A-Za-z0-9+/]+={0,2}$/.test(secret)) return stop();
    stage = "stage-version";
    if (!inWindow() || await fixture.baselineStillActiveAndLatest(TARGET.baseline) !== true || !inWindow())
      return stop();
    const candidate = await fixture.stageSecret("GUESTY_WEBHOOK_SECRET", secret);
    if (typeof candidate !== "string" || !candidate || candidate === TARGET.baseline) return stop();
    stage = "verify-version";
    const evidence = await fixture.verifyVersion(candidate);
    if (evidence?.id !== candidate || evidence.codePreserved !== true ||
        evidence.otherBindingsPreserved !== true || evidence.signingBindingType !== "secret_text" ||
        evidence.archiveId !== before.archiveId || evidence.receiverEnabled !== true ||
        evidence.bookingEnabled !== false || evidence.undeployed !== true) return stop();
    stage = "activate";
    if (!inWindow() || await fixture.activate(candidate, 100) !== true) return stop();
    stage = "verify-final";
    const after = await fixture.verifyFinal(replacement.id, candidate);
    if (after !== true) return stop();
    return { completed: true, endpoint: replacement.id, version: candidate };
  } catch {
    return stop();
  }
}
