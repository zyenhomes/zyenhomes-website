import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { DatabaseSync } from "node:sqlite";

const entry = process.argv[2] ? pathToFileURL(resolve(process.argv[2])) :
  new URL("../cloudflare/guesty-website-delivery-worker-candidate.js", import.meta.url);
const { default: worker, rehearseWebsiteDelivery, createOfflineWebsiteIntake, reconcileWebsiteIntakeOffline, createPreparedWebsiteBookingReader, createWebsiteDeliveryRecoveryReader } = await import(entry);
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
    a.exec(`CREATE TABLE booking_requests (request_id TEXT PRIMARY KEY, property_id TEXT, check_in TEXT,
      check_out TEXT, guests INTEGER, guest_name TEXT, guest_email TEXT, guest_phone TEXT, message TEXT,
      guesty_quote_id TEXT, guesty_quote_rate_plan_id TEXT, guesty_quote_expires_at TEXT,
      quote_total_cents INTEGER, quote_currency TEXT); ` + migration);
    a.prepare("INSERT INTO booking_requests VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)").run(
      booking.requestId, booking.propertyId, booking.checkIn, booking.checkOut,
      mode === "wrong-scope" ? 7 : booking.guests, "Zyen Test", booking.contactEmail, booking.contactPhone,
      marker, booking.quoteId, booking.ratePlanId, "2027-01-13T12:00:00Z", 255060, "CAD");
    const insert = a.prepare("INSERT INTO booking_request_deliveries(request_id,channel,status) VALUES (?,?,?)");
    insert.run(booking.requestId, "guesty_inquiry", "pending");
    insert.run(booking.requestId, "staff_email", "waiting_for_inquiry");
    const adapter = db => ({ prepare: sql => ({ bind: (...args) => ({
      first: async () => db.prepare(sql).get(...args),
      all: async () => ({ results: db.prepare(sql).all(...args) }),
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
    const now = 10_000;
    const scope = { requestId: booking.requestId, marker };
    const token = "fixture-intake-token-000000001";
    const target = endpoint + "/internal/controlled-website-intake";
    const readInbox = async () => mode === "inbox-missing" ? [] : [{
      ...scope, reference: inquiryReference, status: "inquiry", propertyId: booking.propertyId,
      checkIn: booking.checkIn, checkOut: booking.checkOut, guests: booking.guests, contact: "Zyen Test",
    }];
    const readMailbox = async () => mode === "mail-accepted" ? [] : [{
      ...scope, providerId: "fixture-provider-id-001", inquiryReference, recipient: "info@zyenhomes.com",
      delivered: true,
    }];
    let bookingLoads = 0;
    let quoteReads = 0;
    const preparedReader = createPreparedWebsiteBookingReader({
      db: adapter(a), contact: { email: booking.contactEmail, phone: booking.contactPhone }, clock: () => now,
      verifyQuote: async row => {
        quoteReads++;
        assert.equal(row.guesty_quote_id, booking.quoteId);
        assert.equal(row.quote_total_cents, 255060);
        return { verified: true };
      },
    });
    const dependencies = {
      ...options, readInbox, readMailbox, intakeToken: token, clock: () => now,
      approval: { ...scope, startMs: now - 1, endMs: now + 60_000 },
      loadPreparedBooking: async scope => {
        bookingLoads++;
        return preparedReader(scope);
      },
    };
    const request = (body = scope, authorization = token) => new Request(target, {
      method: "POST", headers: { Authorization: "Bearer " + authorization }, body: JSON.stringify(body),
    });
    const intake = createOfflineWebsiteIntake({ ...dependencies, db: adapter(a) });
    assert.equal((await intake(request(scope, "wrong-token"))).status, 403);
    assert.equal((await intake(request({ ...scope, quoteId: booking.quoteId }))).status, 400);
    assert.equal((await intake(request({ ...scope, marker: "different-marker-000000000" }))).status, 400);
    const late = createOfflineWebsiteIntake({ ...dependencies, clock: () => now + 60_000 });
    assert.equal((await late(request())).status, 403);
    assert.equal(bookingLoads, 0);
    const rival = createOfflineWebsiteIntake({ ...dependencies, db: adapter(b) });
    const responses = await Promise.all([intake(request()), rival(request())]);
    const outcomes = await Promise.all(responses.map(response => response.json()));
    const result = outcomes.find(x => x.inquiry !== "already_claimed");
    const duplicate = outcomes.find(x => x.inquiry === "already_claimed") ?? outcomes[1];
    if (mode === "wrong-scope") {
      assert.equal(result.code, "prepared_booking_unverified");
      assert.equal(duplicate.code, "prepared_booking_unverified");
      assert.equal(quoteReads, 0);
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
    const readDeliveryRows = createWebsiteDeliveryRecoveryReader({ db: adapter(b) });
    const before = await readDeliveryRows(scope);
    const recovered = await reconcileWebsiteIntakeOffline({ scope, readDeliveryRows, readInbox, readMailbox });
    assert.equal(recovered.verified, mode === "success");
    if (mode === "mail-accepted") assert.equal(recovered.email, "missing");
    if (mode === "success") {
      const wrongProvider = await reconcileWebsiteIntakeOffline({ scope, readDeliveryRows, readInbox,
        readMailbox: async () => (await readMailbox()).map(message => ({ ...message, providerId: "different-provider-001" })),
      });
      assert.equal(wrongProvider.email, "mismatch");
    }
    assert.deepEqual(await readDeliveryRows(scope), before);
    assert.equal(calls.length, verified ? 2 : 1);
  } finally {
    a.close();
    b.close();
    rmSync(dir, { recursive: true, force: true });
  }
}
console.log("PASS: closed Worker, exact scope, two SQLite connections, durable duplicate denial, provider envelope and partial failures");
