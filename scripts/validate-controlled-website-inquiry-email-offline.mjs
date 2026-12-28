import assert from "node:assert/strict";
import { BOOKING_REQUEST_API_URL, createBookingRequestTransport } from "../booking-request-transport.mjs";
import { assessControlledWebsiteEvidence, CONTROLLED_WEBSITE_TEST as target } from "./controlled-website-inquiry-email-evidence.mjs";

const marker = "fixture-109-plater-jan13-2027";
const requestId = "fixture-request";
const reference = "fixture-inquiry";
const body = {
  propertyId: target.propertyId, checkIn: target.checkIn, checkOut: target.checkOut,
  guests: target.guests, name: target.testContact, email: "test@example.invalid",
  phone: "+12025550101", message: marker, requestKey: marker, marketingConsent: false,
};
const inbox = [];
const mail = [];
const claims = new Set();
let requests = 0;

// This fixture exercises the real website transport and models the required
// durable one-time claim. It does not supply a production delivery adapter.
const submit = createBookingRequestTransport({ fetchImpl: async (url, init) => {
  assert.equal(url, BOOKING_REQUEST_API_URL);
  assert.equal(init.method, "POST");
  assert.deepEqual(JSON.parse(init.body), body);
  requests++;
  if (claims.has(body.requestKey)) {
    return Response.json({ success: true, requestId, status: "received" }, { status: 200 });
  }
  claims.add(body.requestKey);
  inbox.push({ marker, requestId, reference, status: "inquiry", propertyId: target.propertyId,
    checkIn: target.checkIn, checkOut: target.checkOut, guests: target.guests, contact: target.testContact });
  mail.push({ marker, requestId, inquiryReference: reference, recipient: target.recipient, delivered: true });
  return Response.json({ success: true, requestId, status: "received" }, { status: 201 });
} });

const submission = await submit(body);
assert.equal(requests, 1);
const assess = (inboxRecords, mailRecords, result = submission) =>
  assessControlledWebsiteEvidence({ submission: result, marker, inbox: inboxRecords, mail: mailRecords });
assert.deepEqual(assess(inbox, mail), {
  verified: true, receipt: "verified", inbox: "verified", email: "verified", retryAutomatically: false,
});
for (const [inquiries, messages, expectedInbox, expectedEmail] of [
  [undefined, undefined, "unverified", "unverified"],
  [[], [], "missing", "missing"],
  [inbox, [], "verified", "missing"],
  [inbox, [{ ...mail[0], delivered: false }], "verified", "mismatch"],
  [inbox, [{ ...mail[0], recipient: "wrong@example.invalid" }], "verified", "mismatch"],
  [inbox, [{ ...mail[0], inquiryReference: "wrong-reference" }], "verified", "mismatch"],
  [inbox, [mail[0], mail[0]], "verified", "duplicate"],
  [[inbox[0], inbox[0]], mail, "duplicate", "mismatch"],
  [[{ ...inbox[0], status: "confirmed" }], mail, "mismatch", "mismatch"],
]) {
  assert.deepEqual(assess(inquiries, messages), {
    verified: false, receipt: "verified", inbox: expectedInbox, email: expectedEmail, retryAutomatically: false,
  });
}

const duplicate = await submit(body);
assert.equal(duplicate.duplicate, true);
assert.equal(requests, 2);
assert.equal(claims.size, 1);
assert.equal(inbox.length, 1);
assert.equal(mail.length, 1);
assert.equal(assess(inbox, mail, duplicate).verified, false);

let lostResponses = 0;
const lost = createBookingRequestTransport({ fetchImpl: async () => {
  lostResponses++;
  throw Error("fixture response lost");
} });
const uncertain = await lost(body);
assert.equal(lostResponses, 1);
assert.equal(uncertain.retryAutomatically, false);
assert.deepEqual(assess(inbox, mail, uncertain), {
  verified: false, receipt: "unverified", inbox: "unverified", email: "unverified", retryAutomatically: false,
});
console.log("PASS: website receipt, correlated Inbox and mailbox evidence, duplicate prevention fixture, partial failures, no automatic retries");
