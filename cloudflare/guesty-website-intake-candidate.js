import { rehearseWebsiteDelivery } from "./guesty-website-delivery-candidate.js";
import { assessControlledWebsiteEvidence } from "../scripts/controlled-website-inquiry-email-evidence.mjs";

const PATH = "/internal/controlled-website-intake";
const KEY = /^[A-Za-z0-9_-]{24,128}$/;
const QUOTE = /^[a-f0-9]{24}$/i;
const reply = (body, status) => Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function readScope(request) {
  const reader = request.body?.getReader();
  if (!reader) return null;
  let size = 0;
  let text = "";
  const decoder = new TextDecoder("utf-8", { fatal: true });
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 1024) {
        await reader.cancel();
        return null;
      }
      text += decoder.decode(value, { stream: true });
    }
    const body = JSON.parse(text + decoder.decode());
    if (!body || Object.keys(body).length !== 2 ||
        ![body.requestId, body.marker].every(x => typeof x === "string" && KEY.test(x)))
      return null;
    return body;
  } catch {
    return null;
  } finally {
    reader.releaseLock();
  }
}

function insideWindow(approval, clock) {
  const now = clock();
  return Number.isFinite(now) && Number.isFinite(approval?.startMs) &&
    Number.isFinite(approval?.endMs) && now >= approval.startMs && now < approval.endMs &&
    approval.endMs - approval.startMs <= 15 * 60_000;
}

async function matchesToken(header, token) {
  if (typeof token !== "string" || !KEY.test(token) || !header?.startsWith("Bearer ")) return false;
  const supplied = header.slice(7);
  if (!KEY.test(supplied)) return false;
  const digest = async value => new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value)));
  const [actual, expected] = await Promise.all([digest(supplied), digest(token)]);
  return actual.reduce((diff, byte, index) => diff | (byte ^ expected[index]), 0) === 0;
}

function evidence(scope, inbox, mail) {
  return assessControlledWebsiteEvidence({
    submission: { submitted: true, duplicate: false, confirmedReservation: false, requestId: scope.requestId },
    marker: scope.marker, inbox, mail,
  });
}

async function readEvidence(reader, scope) {
  try { return await reader(scope); } catch { return undefined; }
}

// These readers are observations only. The fixture supplies normalized Inbox
// and mailbox evidence. A provider send receipt does not satisfy either reader.
export async function reconcileWebsiteIntakeOffline({ scope, readDeliveryRows, readInbox, readMailbox }) {
  const rows = await readEvidence(readDeliveryRows, scope);
  const inquiry = Array.isArray(rows) && rows.find(row => row?.channel === "guesty_inquiry");
  const email = Array.isArray(rows) && rows.find(row => row?.channel === "staff_email");
  const reference = inquiry?.external_reference;
  const providerId = email?.external_reference;
  if (!QUOTE.test(reference ?? "")) return evidence(scope, undefined, undefined);
  const inbox = await readEvidence(readInbox, { ...scope, reference });
  const mailbox = typeof providerId === "string" && /^[a-z0-9-]{16,80}$/i.test(providerId)
    ? await readEvidence(readMailbox, { ...scope, reference, providerId }) : undefined;
  return evidence(scope,
    Array.isArray(inbox) ? inbox.map(row => row?.reference === reference ? row : null) : inbox,
    Array.isArray(mailbox) ? mailbox.map(row => row?.providerId === providerId ? row : null) : mailbox);
}

// Explicitly injected fixture harness. The default Worker entry never supplies
// bindings or an approval and cannot reach this handler.
export function createOfflineWebsiteIntake({
  approval, intakeToken, loadPreparedBooking, readInbox, readMailbox, getGuestyToken, clock = Date.now, ...delivery
} = {}) {
  return async function handle(request) {
    if (request.method !== "POST" || new URL(request.url).pathname !== PATH)
      return reply({ code: "not_found" }, 404);
    if (!insideWindow(approval, clock) || !await matchesToken(request.headers.get("Authorization"), intakeToken) ||
        typeof loadPreparedBooking !== "function")
      return reply({ code: "intake_not_authorized" }, 403);
    const scope = await readScope(request);
    if (!scope || scope.requestId !== approval.requestId || scope.marker !== approval.marker)
      return reply({ code: "scope_unverified" }, 400);

    try {
      const prepared = await loadPreparedBooking(scope);
      if (!prepared || prepared.marker !== scope.marker || prepared.booking?.requestId !== scope.requestId ||
          prepared.quoteVerified !== true || !insideWindow(approval, clock))
        return reply({ code: "prepared_booking_unverified" }, 409);
      const guestyToken = typeof getGuestyToken === "function" ? await getGuestyToken() : delivery.guestyToken;
      if (!guestyToken || !insideWindow(approval, clock))
        return reply({ code: "intake_auth_unverified" }, 409);
      let matchingInbox;
      const result = await rehearseWebsiteDelivery({
        ...delivery, guestyToken, booking: prepared.booking, marker: scope.marker, inquiryBody: prepared.inquiryBody,
        transport: (...args) => {
          if (!insideWindow(approval, clock)) throw Error("intake_window_closed");
          return delivery.transport(...args);
        },
        verifyInbox: async lookup => {
          const rows = await readEvidence(readInbox, { ...scope, reference: lookup.reference });
          if (evidence(scope, rows, undefined).inbox !== "verified" || rows[0].reference !== lookup.reference)
            return false;
          matchingInbox = rows;
          return true;
        },
        verifyMailbox: async lookup => {
          const rows = await readEvidence(readMailbox, {
            ...scope, reference: lookup.reference, providerId: lookup.providerId,
          });
          return evidence(scope, matchingInbox, rows).verified && rows[0].providerId === lookup.providerId;
        },
      });
      return reply(result, result.inquiry === "verified" && result.email === "verified" ? 200 : 202);
    } catch {
      return reply({ code: "manual_review", retryAutomatically: false }, 202);
    }
  };
}
