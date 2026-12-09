import { createOfflineWebsiteIntake } from "./guesty-website-intake-candidate.js";
import { createPreparedWebsiteBookingReader } from "./guesty-website-prepared-booking.js";
import { OPEN_API_TOKEN_ENDPOINT, requestGuestyOpenApiToken } from "./guesty-open-api-auth.js";
import { quoteReadUrl } from "./guesty-controlled-quote-read.js";
import { readWebsiteInquiryQuote } from "../scripts/read-website-inquiry-quote-readonly.mjs";

const REQUEST_ID = "controlled-109-20270113-20270115-website-v1";
const MARKER = "ZYEN-PLATER-WEBSITE-20270113-V1";
const INQUIRY_URL = "https://open-api.guesty.com/v1/reservations-v3/quote";
const EMAIL_URL = "https://api.resend.com/emails";

function evidenceReader(binding, channel) {
  return async scope => {
    const url = new URL("https://evidence.internal/" + channel);
    for (const [key, value] of Object.entries(scope)) url.searchParams.set(key, value);
    const response = await binding.fetch(url, {
      method: "GET", redirect: "error", signal: AbortSignal.timeout(15000),
    });
    if (response?.status !== 200) return undefined;
    const records = await response.json();
    return Array.isArray(records) ? records : undefined;
  };
}

// The Worker entry holds a separate hard-coded gate. This factory also
// requires explicit isolated configuration and never supplies default fetch.
export function createIsolatedWebsiteIntakeRuntime({ env, transport, clock = Date.now } = {}) {
  const startMs = Date.parse(env?.WEBSITE_TEST_START_UTC);
  const endMs = Date.parse(env?.WEBSITE_TEST_END_UTC);
  if (env?.WEBSITE_INTAKE_ENABLED !== "true" ||
      env.WEBSITE_TEST_REQUEST_ID !== REQUEST_ID || env.WEBSITE_TEST_MARKER !== MARKER ||
      !Number.isFinite(startMs) || !Number.isFinite(endMs) || endMs <= startMs || endMs - startMs > 900_000 ||
      !/^[a-f0-9]{24}$/i.test(env.GUESTY_EXPECTED_ACCOUNT_ID ?? "") ||
      !/^re_[A-Za-z0-9_-]+$/.test(env.RESEND_API_KEY ?? "") ||
      !env.WEBSITE_TEST_DB || typeof env.GUESTY_INBOX_EVIDENCE?.fetch !== "function" ||
      typeof env.STAFF_MAILBOX_EVIDENCE?.fetch !== "function" || typeof transport !== "function")
    return null;

  return async request => {
    const assertWindow = () => {
      const now = clock();
      if (!Number.isFinite(now) || now < startMs || now >= endMs) throw Error("intake_window_closed");
    };
    // The token promise is request-scoped. Unauthorized intake never calls it.
    let auth;
    const getGuestyToken = () => auth ??= (async () => {
      const result = await requestGuestyOpenApiToken({
        env: { ...env, GUESTY_OPEN_API_AUTH_ENABLED: "true" }, now: clock(),
        transport: (url, options) => {
          assertWindow();
          if (url !== OPEN_API_TOKEN_ENDPOINT || options.method !== "POST") throw Error("auth_scope_denied");
          return transport(url, { ...options, redirect: "error", signal: AbortSignal.timeout(15000) });
        },
      });
      return result.ok ? result.accessToken : null;
    })();

    const db = env.WEBSITE_TEST_DB;
    return createOfflineWebsiteIntake({
      approval: { requestId: REQUEST_ID, marker: MARKER, startMs, endMs },
      intakeToken: env.WEBSITE_INTAKE_TOKEN, clock, db, getGuestyToken, mailToken: env.RESEND_API_KEY,
      loadPreparedBooking: createPreparedWebsiteBookingReader({
        db, clock, contact: { email: env.WEBSITE_TEST_CONTACT_EMAIL, phone: env.WEBSITE_TEST_CONTACT_PHONE },
        verifyQuote: async record => readWebsiteInquiryQuote({
          record, accountId: env.GUESTY_EXPECTED_ACCOUNT_ID, token: await getGuestyToken(), clock,
          transport: (url, options) => {
            assertWindow();
            if (url !== quoteReadUrl(record.guesty_quote_id) || options.method !== "GET")
              throw Error("quote_scope_denied");
            return transport(url, options);
          },
        }),
      }),
      readInbox: scope => {
        assertWindow();
        return evidenceReader(env.GUESTY_INBOX_EVIDENCE, "guesty-inbox")(scope);
      },
      readMailbox: scope => {
        assertWindow();
        return evidenceReader(env.STAFF_MAILBOX_EVIDENCE, "staff-mailbox")(scope);
      },
      transport: (url, options) => {
        if (![INQUIRY_URL, EMAIL_URL].includes(url) || options.method !== "POST")
          throw Error("delivery_scope_denied");
        return transport(url, options);
      },
    })(request);
  };
}
