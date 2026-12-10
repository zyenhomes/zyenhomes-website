import { CONTROLLED_WEBSITE_TEST as target } from "../scripts/controlled-website-inquiry-email-evidence.mjs";

const ID = /^[a-f0-9]{24}$/i;
const RATE_PLAN = /^(?:[a-f0-9]{24}|default-rateplan-id)$/i;
const KEY = /^[A-Za-z0-9_-]{24,128}$/;
const CONTACT_PHONE = /^\+[1-9]\d{7,14}$/;
const CONTACT_EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// These adapters only read data. The controlled marker and request ID are
// pinned by the approval. A browser cannot select the quote or contact.
export function createPreparedWebsiteBookingReader({ db, contact, verifyQuote, clock = Date.now }) {
  return async ({ requestId, marker }) => {
    if (!db || typeof verifyQuote !== "function" ||
        ![requestId, marker].every(value => typeof value === "string" && KEY.test(value)) ||
        typeof contact?.email !== "string" || !CONTACT_EMAIL.test(contact.email) ||
        typeof contact?.phone !== "string" || !CONTACT_PHONE.test(contact.phone))
      return null;
    const row = await db.prepare(`
      SELECT request_id, property_id, check_in, check_out, guests, guest_name, guest_email, guest_phone, message,
             guesty_quote_id, guesty_quote_rate_plan_id, guesty_quote_expires_at, quote_total_cents, quote_currency
      FROM booking_requests WHERE request_id=?
    `).bind(requestId).first();
    const now = clock();
    if (!row || row.request_id !== requestId || row.property_id !== target.propertyId ||
        row.check_in !== target.checkIn || row.check_out !== target.checkOut || row.guests !== target.guests ||
        row.message !== marker || row.guest_name !== target.testContact ||
        row.guest_email !== contact.email || row.guest_phone !== contact.phone ||
        !ID.test(row.guesty_quote_id ?? "") || !RATE_PLAN.test(row.guesty_quote_rate_plan_id ?? "") ||
        !Number.isFinite(now) || !(Date.parse(row.guesty_quote_expires_at) > now) ||
        row.quote_currency !== "CAD" || !Number.isSafeInteger(row.quote_total_cents) || row.quote_total_cents <= 0)
      return null;

    const proof = await verifyQuote(row);
    if (proof?.verified !== true || !(Date.parse(row.guesty_quote_expires_at) > clock())) return null;
    const booking = {
      requestId, propertyId: row.property_id, checkIn: row.check_in, checkOut: row.check_out,
      guests: row.guests, quoteId: row.guesty_quote_id, ratePlanId: row.guesty_quote_rate_plan_id,
      contactEmail: contact.email, contactPhone: contact.phone,
    };
    return { marker, booking, quoteVerified: true, inquiryBody: {
      quoteId: booking.quoteId, ratePlanId: booking.ratePlanId, status: "inquiry",
      guest: { firstName: "Zyen", lastName: "Test", email: contact.email, phones: [contact.phone] },
      ignoreCalendar: false, ignoreTerms: false, ignoreBlocks: false,
    } };
  };
}

export function createWebsiteDeliveryRecoveryReader({ db }) {
  return async ({ requestId }) => {
    if (typeof requestId !== "string" || !KEY.test(requestId)) return undefined;
    return (await db.prepare(`
      SELECT channel, status, external_reference FROM booking_request_deliveries WHERE request_id=?
    `).bind(requestId).all()).results;
  };
}
