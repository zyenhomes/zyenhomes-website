export const CONTROLLED_WEBSITE_TEST = Object.freeze({
  propertyId: "109-plater",
  checkIn: "2027-01-13",
  checkOut: "2027-01-15",
  guests: 6,
  testContact: "Zyen Test",
  recipient: "info@zyenhomes.com",
});

function state(records, matches) {
  if (!Array.isArray(records)) return "unverified";
  if (records.length === 0) return "missing";
  if (records.length > 1) return "duplicate";
  return matches(records[0]) ? "verified" : "mismatch";
}

// Evidence must come from the Inbox and destination mailbox, scoped by the
// one-time test marker. A receipt or provider acceptance alone is insufficient.
export function assessControlledWebsiteEvidence({ submission, marker, inbox, mail } = {}) {
  const received = submission?.submitted === true &&
    submission.duplicate === false && submission.confirmedReservation === false &&
    typeof submission.requestId === "string" && submission.requestId.length > 0 &&
    typeof marker === "string" && /^[a-zA-Z0-9_-]{24,128}$/.test(marker);
  if (!received) {
    return { verified: false, receipt: "unverified", inbox: "unverified", email: "unverified", retryAutomatically: false };
  }

  const target = CONTROLLED_WEBSITE_TEST;
  const inboxState = state(inbox, inquiry => inquiry?.marker === marker &&
    inquiry.requestId === submission.requestId && inquiry.status === "inquiry" &&
    inquiry.propertyId === target.propertyId && inquiry.checkIn === target.checkIn &&
    inquiry.checkOut === target.checkOut && inquiry.guests === target.guests &&
    inquiry.contact === target.testContact && typeof inquiry.reference === "string" &&
    inquiry.reference.length > 0);
  const emailState = state(mail, message => inboxState === "verified" &&
    message?.marker === marker && message.requestId === submission.requestId &&
    message.inquiryReference === inbox[0].reference && message.recipient === target.recipient &&
    message.delivered === true);
  return {
    verified: inboxState === "verified" && emailState === "verified",
    receipt: "verified", inbox: inboxState, email: emailState, retryAutomatically: false,
  };
}
