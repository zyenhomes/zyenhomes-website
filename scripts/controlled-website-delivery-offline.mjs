import { CONTROLLED_WEBSITE_TEST } from "./controlled-website-inquiry-email-evidence.mjs";

// Offline candidate. The caller supplies a local SQLite database and fixture
// functions. No provider URLs, credentials or network transport are included.
export function createOfflineWebsiteDelivery({ db, createInquiry, verifyInbox, sendStaffEmail }) {
  db.exec(`CREATE TABLE IF NOT EXISTS delivery_fixture (
    request_id TEXT NOT NULL, channel TEXT NOT NULL, state TEXT NOT NULL,
    PRIMARY KEY (request_id, channel)
  )`);
  const claim = db.prepare(`INSERT INTO delivery_fixture VALUES (?, ?, 'claimed')
    ON CONFLICT(request_id, channel) DO NOTHING`);
  const finish = db.prepare(`UPDATE delivery_fixture SET state = ?
    WHERE request_id = ? AND channel = ? AND state = 'claimed'`);

  return async function deliver({ requestId, marker }) {
    const result = (inquiry, email) => ({ inquiry, email, retryAutomatically: false });
    if (![requestId, marker].every(x => typeof x === "string" && /^[\w-]{24,128}$/.test(x)))
      return result("invalid_request", "not_sent");
    if (claim.run(requestId, "guesty_inquiry").changes !== 1)
      return result("already_claimed", "not_sent");

    let reference;
    try {
      const created = await createInquiry({ requestId, marker });
      if (typeof created?.reference === "string" && /^[a-f0-9]{24}$/i.test(created.reference) &&
          await verifyInbox({ requestId, marker, reference: created.reference }) === true)
        reference = created.reference;
    } catch {
      // A timeout or lost response leaves the claim spent.
    }
    finish.run(reference ? "verified" : "uncertain", requestId, "guesty_inquiry");
    if (!reference) return result("uncertain", "not_sent");

    if (claim.run(requestId, "staff_email").changes !== 1)
      return result("verified", "already_claimed");
    let delivered = false;
    try {
      delivered = (await sendStaffEmail({
        requestId, marker, reference, recipient: CONTROLLED_WEBSITE_TEST.recipient,
      }))?.delivered === true;
    } catch {
      // Never repeat a send after an ambiguous response.
    }
    finish.run(delivered ? "verified" : "uncertain", requestId, "staff_email");
    return result("verified", delivered ? "verified" : "uncertain");
  };
}
