import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { DatabaseSync } from "node:sqlite";
import { receiveGuestyMessageWebhook } from "../cloudflare/guesty-webhooks.js";

const oldKey = Buffer.alloc(32, 1);
const newKey = Buffer.alloc(32, 2);
const unknownKey = Buffer.alloc(32, 3);
const archive = new DatabaseSync(":memory:");
archive.exec(readFileSync(new URL("../cloudflare/migrations/0002_guesty_message_events.sql", import.meta.url), "utf8"));
let storageUnavailable = false;
const db = {
  prepare(sql) {
    return { bind: (...args) => ({ run: async () => {
      if (storageUnavailable) throw Error("fixture storage failure");
      return archive.prepare(sql).run(...args);
    } }) };
  },
};
const count = () => archive.prepare("SELECT count(*) AS n FROM guesty_message_events").get().n;
const env = key => ({
  GUESTY_WEBHOOKS_ENABLED: "true",
  GUESTY_WEBHOOK_SECRET: "whsec_" + key.toString("base64"),
  BOOKING_DB: db,
});
function event(key, deliveryId, eventId, eventType = "reservation.messageSent") {
  const body = JSON.stringify({ event: eventType, reservationId: "fixture-reservation", meta: { eventId } });
  const timestamp = String(Math.floor(Date.now() / 1000));
  const signature = createHmac("sha256", key).update([deliveryId, timestamp, body].join(".")).digest("base64");
  return new Request("https://fixture.invalid/api/webhooks/guesty/messages", {
    method: "POST", body,
    headers: { "svix-id": deliveryId, "svix-timestamp": timestamp, "svix-signature": "v1," + signature },
  });
}
async function expect(request, config, status, rows) {
  assert.equal((await receiveGuestyMessageWebhook(request, config)).status, status);
  assert.equal(count(), rows);
}

await expect(event(newKey, "delivery-new-0", "event-new-0"), env(oldKey), 401, 0);
await expect(event(oldKey, "delivery-old-1", "event-old-1"), env(oldKey), 200, 1);
await expect(event(oldKey, "delivery-old-2", "event-old-2"), env(newKey), 401, 1);
await expect(event(unknownKey, "delivery-invalid", "event-invalid"), env(newKey), 401, 1);
await expect(event(newKey, "delivery-new-1", "event-new-1", "reservation.messageReceived"), env(newKey), 200, 2);
await expect(event(newKey, "delivery-new-1", "event-new-1"), env(newKey), 200, 2);
await expect(event(newKey, "delivery-new-2", "event-old-1"), env(newKey), 200, 2);
await expect(event(newKey, "delivery-unsupported", "event-unsupported", "reservation.updated"), env(newKey), 400, 2);
storageUnavailable = true;
await expect(event(newKey, "delivery-db-error", "event-db-error"), env(newKey), 503, 2);
storageUnavailable = false;
await expect(event(newKey, "delivery-after-rollback", "event-after-rollback"), env(oldKey), 401, 2);
await expect(event(oldKey, "delivery-old-rollback", "event-old-rollback"), env(oldKey), 200, 3);
await expect(event(oldKey, "delivery-old-repeat", "event-new-1"), env(oldKey), 200, 3);
await expect(event(oldKey, "delivery-disabled", "event-disabled"),
  { ...env(oldKey), GUESTY_WEBHOOKS_ENABLED: "false" }, 503, 3);
archive.close();
console.log("PASS: signing-secret handoff, archive uniqueness, storage failure, rollback, and disabled receiver");
