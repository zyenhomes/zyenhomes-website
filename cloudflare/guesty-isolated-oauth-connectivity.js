import { diagnoseGuestyOpenApiAuth } from "./guesty-open-api-auth-diagnostic.js";
import { OPEN_API_TOKEN_ENDPOINT } from "./guesty-open-api-auth.js";

export const ISOLATED_OAUTH_URL =
  "https://zyenhomes-guesty-auth-test-isolated2.brendan-nguyen-90f.workers.dev/internal/oauth-connectivity";
const tokenPattern = /^[A-Za-z0-9_-]{48,256}$/;
const maxWindowMs = 120_000;

async function matchesBearer(supplied, expected) {
  const encoder = new TextEncoder();
  const digest = async value => new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)));
  const [left, right] = await Promise.all([digest(supplied), digest(expected)]);
  let difference = 0;
  for (let index = 0; index < left.length; index++) difference |= left[index] ^ right[index];
  return difference === 0;
}

function reply(body, status) {
  return Response.json(body, { status, headers: { "Cache-Control": "no-store" } });
}

async function hasEmptyBody(body) {
  if (body === null) return true;
  const reader = body.getReader();
  let timeout;
  try {
    return await Promise.race([
      reader.read().then(({ done }) => done, () => false),
      new Promise(resolve => { timeout = setTimeout(() => resolve(false), 1_000); })
    ]);
  } finally {
    clearTimeout(timeout);
    void reader.cancel().catch(() => {});
  }
}

export async function checkIsolatedOAuth(request, env, {
  enabled = false, transport, clock = Date.now
} = {}) {
  if (!enabled || env?.GUESTY_OPEN_API_AUTH_DIAGNOSTIC_ENABLED !== "true" ||
      env.GUESTY_OPEN_API_AUTH_ENABLED !== "true" || typeof transport !== "function") {
    return reply({ success: false, reason: "diagnostic_disabled" }, 403);
  }
  if (request.url !== ISOLATED_OAUTH_URL || request.method !== "POST" ||
      request.headers.has("X-Zyen-Guesty-Access") || request.headers.has("X-Zyen-Guesty-Access-Expires")) {
    return reply({ success: false, reason: "request_rejected" }, 400);
  }

  const expected = env.GUESTY_ISOLATED_OAUTH_PROBE_TOKEN;
  const bearer = request.headers.get("Authorization") ?? "";
  if (typeof expected !== "string" || !tokenPattern.test(expected) || !bearer.startsWith("Bearer ") ||
      !tokenPattern.test(bearer.slice(7)) || !await matchesBearer(bearer, "Bearer " + expected)) {
    return reply({ success: false, reason: "unauthorized" }, 401);
  }
  const start = Date.parse(env.GUESTY_ISOLATED_OAUTH_PROBE_START);
  const cutoff = Date.parse(env.GUESTY_ISOLATED_OAUTH_PROBE_CUTOFF);
  const inWindow = now => Number.isFinite(now) && start <= now && now < cutoff &&
    cutoff - start <= maxWindowMs;
  if (!inWindow(clock())) return reply({ success: false, reason: "outside_window" }, 403);

  if (!await hasEmptyBody(request.body)) return reply({ success: false, reason: "request_rejected" }, 400);
  if (!inWindow(clock())) return reply({ success: false, reason: "outside_window" }, 403);

  let sent = false;
  const result = await diagnoseGuestyOpenApiAuth({
    env,
    transport: (url, options) => {
      const now = clock();
      if (sent || url !== OPEN_API_TOKEN_ENDPOINT || options.method !== "POST" || !inWindow(now)) {
        throw Error("oauth_probe_transport_denied");
      }
      sent = true;
      // Manual mode prevents forwarding credentials and works on the pinned compatibility date.
      return transport(url, {
        ...options, redirect: "manual", signal: AbortSignal.timeout(Math.min(15_000, cutoff - now))
      });
    }
  });
  return reply(result, result.success ? 200 : 502);
}
