import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { createOfflineWebsiteDelivery } from "./controlled-website-delivery-offline.mjs";
import { simulateGuestyInquirySubmission } from "./guesty-inquiry-submission-adapter-offline.mjs";

const request = { requestId: "website-request-000000000001", marker: "controlled-plater-00000000001" };
const reference = "b".repeat(24);
for (const mode of ["success", "inquiry-timeout", "inbox-unverified", "email-timeout", "email-accepted"]) {
  const db = new DatabaseSync(":memory:");
  let inquiryCalls = 0;
  let emailCalls = 0;
  const deps = {
    db,
    createInquiry: () => simulateGuestyInquirySubmission({
      quoteId: "a".repeat(24), firstName: "Zyen", lastName: "Test",
      email: "test@example.invalid", phones: ["+12025550101"],
    }, async ({ body }) => {
      inquiryCalls++;
      assert.equal(body.status, "inquiry");
      if (mode === "inquiry-timeout") throw Error("fixture lost response");
      return { status: 201, body: { reservationId: reference } };
    }),
    verifyInbox: async evidence => {
      assert.deepEqual(evidence, { ...request, reference });
      return mode !== "inbox-unverified";
    },
    sendStaffEmail: async envelope => {
      emailCalls++;
      assert.deepEqual(envelope, { ...request, reference, recipient: "info@zyenhomes.com" });
      if (mode === "email-timeout") throw Error("fixture lost response");
      return { delivered: mode !== "email-accepted" };
    },
  };
  const first = createOfflineWebsiteDelivery(deps);
  const competing = createOfflineWebsiteDelivery(deps);
  const [result, duplicate] = await Promise.all([first(request), competing(request)]);
  const inquiryVerified = !["inquiry-timeout", "inbox-unverified"].includes(mode);
  assert.deepEqual(result, {
    inquiry: inquiryVerified ? "verified" : "uncertain",
    email: inquiryVerified ? (mode === "success" ? "verified" : "uncertain") : "not_sent",
    retryAutomatically: false,
  });
  assert.deepEqual(duplicate, { inquiry: "already_claimed", email: "not_sent", retryAutomatically: false });
  assert.deepEqual(await createOfflineWebsiteDelivery(deps)(request), duplicate);
  assert.equal(inquiryCalls, 1);
  assert.equal(emailCalls, inquiryVerified ? 1 : 0);
  const states = db.prepare("SELECT state FROM delivery_fixture ORDER BY channel").all().map(row => row.state);
  assert.deepEqual(states, inquiryVerified ? ["verified", mode === "success" ? "verified" : "uncertain"] : ["uncertain"]);
  db.close();
}
console.log("PASS: SQLite duplicate claims, Guesty fixture submission, staff mailbox delivery evidence and ambiguous failures");
