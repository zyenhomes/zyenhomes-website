import assert from "node:assert/strict";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";
import { DatabaseSync } from "node:sqlite";

const entry = process.argv[2] ? pathToFileURL(resolve(process.argv[2])) :
  new URL("../cloudflare/guesty-website-delivery-worker-candidate.js", import.meta.url);
const { createIsolatedWebsiteIntakeRuntime, default: worker } = await import(entry);
const requestId = "controlled-109-20270113-20270115-website-v1";
const marker = "ZYEN-PLATER-WEBSITE-20270113-V1";
const email = "test@example.invalid";
const phone = "+12025550101";
const token = "fixture-intake-token-000000001";
const now = Date.parse("2026-12-09T15:00:00Z");
const account = "a".repeat(24);
const quote = "b".repeat(24);
const inquiry = "c".repeat(24);
const listing = "69140412df75040043bc8c0d";
const providerId = "fixture-provider-000001";
const expires = "2026-12-10T15:00:00Z";
const route = "https://fixture.invalid/internal/controlled-website-intake";
const request = (bearer = token) => new Request(route, {
  method: "POST", headers: { Authorization: "Bearer " + bearer },
  body: JSON.stringify({ requestId, marker }),
});
const row = {
  request_id: requestId, property_id: "109-plater", check_in: "2027-01-13", check_out: "2027-01-15",
  guests: 6, guest_name: "Zyen Test", guest_email: email, guest_phone: phone, message: marker,
  guesty_quote_id: quote, guesty_quote_rate_plan_id: "default-rateplan-id", guesty_quote_expires_at: expires,
  quote_total_cents: 255060, quote_currency: "CAD",
};

for (const mode of ["verified", "quote-mismatch", "inbox-duplicate", "mail-unknown"]) {
  const sql = new DatabaseSync(":memory:");
  sql.exec(`CREATE TABLE booking_request_deliveries (
    request_id TEXT, channel TEXT, status TEXT, external_reference TEXT, PRIMARY KEY (request_id, channel)
  )`);
  const insert = sql.prepare("INSERT INTO booking_request_deliveries VALUES (?, ?, ?, NULL)");
  insert.run(requestId, "guesty_inquiry", "pending");
  insert.run(requestId, "staff_email", "waiting_for_inquiry");
  const calls = [];
  const env = {
    WEBSITE_INTAKE_ENABLED: "true", WEBSITE_TEST_REQUEST_ID: requestId, WEBSITE_TEST_MARKER: marker,
    WEBSITE_TEST_START_UTC: "2026-12-09T14:59:00Z", WEBSITE_TEST_END_UTC: "2026-12-09T15:10:00Z",
    WEBSITE_INTAKE_TOKEN: token, WEBSITE_TEST_CONTACT_EMAIL: email, WEBSITE_TEST_CONTACT_PHONE: phone,
    GUESTY_EXPECTED_ACCOUNT_ID: account, GUESTY_OPEN_API_CLIENT_ID: "fixture-id",
    GUESTY_OPEN_API_CLIENT_SECRET: "fixture-secret", RESEND_API_KEY: "re_fixture",
    WEBSITE_TEST_DB: { prepare: statement => ({ bind: (...args) => ({
      first: async () => statement.trimStart().startsWith("SELECT") ?
        (assert.deepEqual(args, [requestId]), row) : sql.prepare(statement).get(...args),
    }) }) },
    GUESTY_INBOX_EVIDENCE: { fetch: async (url, init) => {
      calls.push("inbox");
      assert.equal(init.method, "GET");
      assert.equal(new URL(url).searchParams.get("reference"), inquiry);
      const observed = { requestId, marker, reference: inquiry, status: "inquiry", propertyId: "109-plater",
        checkIn: row.check_in, checkOut: row.check_out, guests: 6, contact: "Zyen Test" };
      return Response.json(mode === "inbox-duplicate" ? [observed, observed] : [observed]);
    } },
    STAFF_MAILBOX_EVIDENCE: { fetch: async (url, init) => {
      calls.push("mailbox");
      assert.equal(init.method, "GET");
      assert.equal(new URL(url).searchParams.get("providerId"), providerId);
      return Response.json(mode === "mail-unknown" ? [] : [
        { requestId, marker, inquiryReference: inquiry, providerId, recipient: "info@zyenhomes.com", delivered: true },
      ]);
    } },
  };
  const transport = async (url, options) => {
    assert.equal(options.redirect, "error");
    if (url === "https://open-api.guesty.com/oauth2/token") {
      calls.push("auth");
      return Response.json({ access_token: "fixture-token", expires_in: 3600 });
    }
    if (url.startsWith("https://open-api.guesty.com/v1/quotes/" + quote + "?")) {
      calls.push("quote");
      assert.equal(options.method, "GET");
      return Response.json({ _id: quote, accountId: account, unitTypeId: listing,
        checkInDateLocalized: row.check_in, checkOutDateLocalized: row.check_out,
        guestsCount: mode === "quote-mismatch" ? 7 : 6, expiresAt: expires,
        rates: { ratePlans: [{ ratePlan: { id: "default-rateplan-id", money: { hostPayout: 2550.60, currency: "CAD" } } }] },
      });
    }
    if (url === "https://open-api.guesty.com/v1/reservations-v3/quote") {
      calls.push("inquiry");
      assert.equal(JSON.parse(options.body).quoteId, quote);
      assert.equal(JSON.parse(options.body).status, "inquiry");
      return Response.json({ reservationId: inquiry }, { status: 201 });
    }
    assert.equal(url, "https://api.resend.com/emails");
    calls.push("email");
    assert.deepEqual(JSON.parse(options.body).to, ["info@zyenhomes.com"]);
    return Response.json({ id: providerId });
  };

  assert.equal((await worker.fetch(request(), env)).status, 403);
  assert.equal(createIsolatedWebsiteIntakeRuntime({ env: { ...env, WEBSITE_INTAKE_ENABLED: "false" }, transport }), null);
  const handle = createIsolatedWebsiteIntakeRuntime({ env, transport, clock: () => now });
  assert.equal((await handle(request("wrong-token-000000000000000"))).status, 403);
  assert.equal(calls.length, 0);

  const response = await handle(request());
  const result = await response.json();
  if (mode === "quote-mismatch") {
    assert.equal(result.code, "prepared_booking_unverified");
    assert.deepEqual(calls, ["auth", "quote"]);
  } else if (mode === "inbox-duplicate") {
    assert.deepEqual(result, { inquiry: "uncertain", email: "not_sent", retryAutomatically: false });
    assert.deepEqual(calls, ["auth", "quote", "inquiry", "inbox"]);
  } else {
    assert.deepEqual(result, { inquiry: "verified", email: mode === "verified" ? "verified" : "uncertain", retryAutomatically: false });
    assert.deepEqual(calls, ["auth", "quote", "inquiry", "inbox", "email", "mailbox"]);
    const duplicate = await handle(request());
    assert.equal((await duplicate.json()).inquiry, "already_claimed");
    assert.equal(calls.filter(x => x === "inquiry").length, 1);
    assert.equal(calls.filter(x => x === "email").length, 1);
  }
  sql.close();
}
console.log("PASS: disabled Worker, authenticated prepared intake, verified quote, durable writes, strict Inbox and mailbox evidence");
