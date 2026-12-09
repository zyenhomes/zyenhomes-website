import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";

const entry = process.argv[2] ? pathToFileURL(resolve(process.argv[2])) :
  new URL("../cloudflare/guesty-website-delivery-worker-candidate.js", import.meta.url);
const { default: worker, rehearseWebsiteDelivery } = await import(entry);
const endpoint = "https://fixture.invalid";
assert.equal((await worker.fetch(new Request(endpoint + "/"))).status, 200);
assert.equal((await worker.fetch(new Request(endpoint + "/test", { method: "POST" }))).status, 403);
const booking = {
  requestId: "fixture-website-request-0001", propertyId: "109-plater",
  checkIn: "2027-01-13", checkOut: "2027-01-15", guests: 6, quoteId: "a".repeat(24),
  ratePlanId: "default-rateplan-id", contactEmail: "test@example.invalid", contactPhone: "+12025550101",
};
const marker = "fixture-controlled-plater-001";
const migration = readFileSync(new URL("../cloudflare/migrations/0007_booking_request_deliveries.sql", import.meta.url), "utf8");
const inquiryReference = "b".repeat(24);
for (const mode of ["success", "wrong-scope", "inquiry-timeout", "inbox-missing", "mail-timeout", "mail-accepted"]) {
  const dir = mkdtempSync(join(tmpdir(), "plater-delivery-"));
  const file = join(dir, "claims.sqlite");
  const a = new DatabaseSync(file);
  const b = new DatabaseSync(file);
  try {
    a.exec("CREATE TABLE booking_requests (request_id TEXT PRIMARY KEY); " + migration);
    a.prepare("INSERT INTO booking_requests VALUES (?)").run(booking.requestId);
    const insert = a.prepare("INSERT INTO booking_request_deliveries(request_id,channel,status) VALUES (?,?,?)");
    insert.run(booking.requestId, "guesty_inquiry", "pending");
    insert.run(booking.requestId, "staff_email", "waiting_for_inquiry");
    const adapter = db => ({ prepare: sql => ({ bind: (...args) => ({
      first: async () => db.prepare(sql).get(...args),
    }) }) });
    const calls = [];
    const options = {
      booking: mode === "wrong-scope" ? { ...booking, guests: 7 } : booking,
      marker, guestyToken: "fixture-guesty", mailToken: "fixture-mail",
      inquiryBody: { quoteId: booking.quoteId, ratePlanId: booking.ratePlanId, status: "inquiry",
        guest: { firstName: "Zyen", lastName: "Test", email: booking.contactEmail, phones: [booking.contactPhone] },
        ignoreCalendar: false, ignoreTerms: false, ignoreBlocks: false },
      transport: async (url, options) => {
        calls.push(url);
        assert.equal(options.redirect, "error");
        const body = JSON.parse(options.body);
        if (url === "https://open-api.guesty.com/v1/reservations-v3/quote") {
          assert.equal(options.headers.Authorization, "Bearer fixture-guesty");
          assert.equal(body.status, "inquiry");
          if (mode === "inquiry-timeout") throw Error("fixture timeout");
          return Response.json({ reservationId: inquiryReference }, { status: 201 });
        }
        assert.equal(url, "https://api.resend.com/emails");
        assert.equal(options.headers.Authorization, "Bearer fixture-mail");
        assert.equal(options.headers["Idempotency-Key"], "website-inquiry/" + booking.requestId);
        assert.deepEqual(body.to, ["info@zyenhomes.com"]);
        assert.equal(body.from, "Zyen Homes <notifications@zyenhomes.com>");
        assert.ok(body.text.includes(inquiryReference));
        assert.ok(!body.text.includes(booking.contactEmail));
        if (mode === "mail-timeout") throw Error("fixture timeout");
        return Response.json({ id: "fixture-provider-id-001" });
      },
      verifyInbox: async evidence => evidence.reference === inquiryReference && mode !== "inbox-missing",
      verifyMailbox: async evidence => evidence.marker === marker && mode !== "mail-accepted",
    };
    const [result, duplicate] = await Promise.all([
      rehearseWebsiteDelivery({ ...options, db: adapter(a) }),
      rehearseWebsiteDelivery({ ...options, db: adapter(b) }),
    ]);
    if (mode === "wrong-scope") {
      assert.equal(result.inquiry, "invalid_scope");
      assert.equal(duplicate.inquiry, "invalid_scope");
      assert.equal(calls.length, 0);
      continue;
    }
    const verified = !["inquiry-timeout", "inbox-missing"].includes(mode);
    assert.deepEqual(result, { inquiry: verified ? "verified" : "uncertain",
      email: !verified ? "not_sent" : mode === "success" ? "verified" : "uncertain", retryAutomatically: false });
    assert.deepEqual(duplicate, { inquiry: "already_claimed", email: "not_sent", retryAutomatically: false });
    const reopened = new DatabaseSync(file);
    try {
      assert.deepEqual(await rehearseWebsiteDelivery({ ...options, db: adapter(reopened) }), duplicate);
    } finally { reopened.close(); }
    assert.equal(calls.length, verified ? 2 : 1);
    const rows = b.prepare("SELECT status,external_reference FROM booking_request_deliveries ORDER BY channel").all();
    assert.equal(rows[0].status, verified ? "succeeded" : "manual_review");
    assert.equal(rows[1].status, !verified ? "waiting_for_inquiry" : mode === "success" ? "succeeded" : "manual_review");
    if (mode === "mail-accepted") assert.equal(rows[1].external_reference, "fixture-provider-id-001");
  } finally {
    a.close();
    b.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
console.log("PASS: closed Worker, exact scope, two SQLite connections, durable duplicate denial, provider envelope and partial failures");
