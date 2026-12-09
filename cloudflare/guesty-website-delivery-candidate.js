import { assertInquiryOnly } from "./guesty-nonblocking-contract.js";
import { CONTROLLED_WEBSITE_TEST as target } from "../scripts/controlled-website-inquiry-email-evidence.mjs";

export const WEBSITE_DELIVERY_ENABLED = false;
export const STAFF_SENDER = "Zyen Homes <notifications@zyenhomes.com>";
const INQUIRY_URL = "https://open-api.guesty.com/v1/reservations-v3/quote";
const EMAIL_URL = "https://api.resend.com/emails";
const KEY = /^[A-Za-z0-9_-]{24,128}$/;
const ID = /^[a-f0-9]{24}$/i;

export async function executeWebsiteDelivery(options) {
  if (!WEBSITE_DELIVERY_ENABLED) return outcome("disabled", "not_sent");
  return rehearseWebsiteDelivery(options);
}

function outcome(inquiry, email) {
  return { inquiry, email, retryAutomatically: false };
}

// Used by the isolated fixture with local SQLite and injected transports.
// Claims are terminal for automated purposes, even if a provider or database
// response is lost. No path maps a failed or processing row back to pending.
export async function rehearseWebsiteDelivery({
  db, booking, marker, inquiryBody, guestyToken, mailToken, transport, verifyInbox, verifyMailbox,
} = {}) {
  const requestId = booking?.requestId;
  if (!KEY.test(requestId ?? "") || !KEY.test(marker ?? "") ||
      booking.propertyId !== target.propertyId || booking.checkIn !== target.checkIn ||
      booking.checkOut !== target.checkOut || booking.guests !== target.guests ||
      !ID.test(booking.quoteId ?? "") || inquiryBody?.quoteId !== booking.quoteId ||
      inquiryBody?.ratePlanId !== booking.ratePlanId ||
      inquiryBody?.guest?.firstName !== "Zyen" || inquiryBody?.guest?.lastName !== "Test" ||
      typeof booking.contactEmail !== "string" || inquiryBody?.guest?.email !== booking.contactEmail ||
      typeof booking.contactPhone !== "string" || inquiryBody?.guest?.phones?.length !== 1 ||
      inquiryBody.guest.phones[0] !== booking.contactPhone ||
      !db || typeof transport !== "function" || typeof verifyInbox !== "function" ||
      typeof verifyMailbox !== "function" ||
      ![guestyToken, mailToken].every(token => typeof token === "string" && token.trim()))
    return outcome("invalid_scope", "not_sent");
  try { assertInquiryOnly(inquiryBody); } catch { return outcome("invalid_scope", "not_sent"); }

  const claim = async (channel, prior) => (await db.prepare(
    "UPDATE booking_request_deliveries SET status='processing' WHERE request_id=? AND channel=? AND status=? RETURNING request_id"
  ).bind(requestId, channel, prior).first())?.request_id === requestId;

  const finish = async (channel, state, reference) => (await db.prepare(
    "UPDATE booking_request_deliveries SET status=?,external_reference=? WHERE request_id=? AND channel=? AND status='processing' RETURNING request_id"
  ).bind(state, reference, requestId, channel).first())?.request_id === requestId;

  const post = (url, token, body, extra = {}) => transport(url, {
    method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
    headers: { Authorization: "Bearer " + token, "Content-Type": "application/json", ...extra },
    body: JSON.stringify(body),
  });

  let inquiry = "uncertain";
  let email = "not_sent";
  try {
    if (!await claim("guesty_inquiry", "pending")) return outcome("already_claimed", email);
    let reference = null;
    let inboxVerified = false;
    try {
      const response = await post(INQUIRY_URL, guestyToken, inquiryBody);
      const received = response?.ok ? await response.json() : null;
      const candidate = received?.reservationId ?? received?._id;
      if (typeof candidate === "string" && ID.test(candidate)) {
        reference = candidate;
        inboxVerified = await verifyInbox({ requestId, marker, reference, booking }) === true;
      }
    } catch {}
    if (!await finish("guesty_inquiry", inboxVerified ? "succeeded" : "manual_review", reference) ||
        !inboxVerified) return outcome(inquiry, email);
    inquiry = "verified";

    if (!await claim("staff_email", "waiting_for_inquiry")) return outcome(inquiry, "already_claimed");
    email = "uncertain";
    let providerId = null;
    let mailboxVerified = false;
    try {
      const response = await post(EMAIL_URL, mailToken, {
        from: STAFF_SENDER, to: [target.recipient],
        subject: "Controlled 109 Plater inquiry " + marker,
        text: [
          "109 Plater Street", target.checkIn + " to " + target.checkOut, "6 guests",
          "Website request: " + requestId, "Guesty inquiry: " + reference, "Marker: " + marker,
        ].join("\n"),
      }, { "Idempotency-Key": "website-inquiry/" + requestId });
      const receipt = response?.ok ? await response.json() : null;
      if (typeof receipt?.id === "string" && /^[a-z0-9-]{16,80}$/i.test(receipt.id)) {
        providerId = receipt.id;
        mailboxVerified = await verifyMailbox({
          requestId, marker, reference, providerId, recipient: target.recipient,
        }) === true;
      }
    } catch {}
    if (await finish("staff_email", mailboxVerified ? "succeeded" : "manual_review", providerId) &&
        mailboxVerified) email = "verified";
    return outcome(inquiry, email);
  } catch {
    return outcome(inquiry, email);
  }
}
