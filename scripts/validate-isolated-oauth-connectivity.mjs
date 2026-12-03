import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { checkIsolatedOAuth, ISOLATED_OAUTH_URL } from "../cloudflare/guesty-isolated-oauth-connectivity.js";

const now = Date.parse("2026-12-02T15:00:00Z");
const key = "x".repeat(64);
const env = {
  GUESTY_OPEN_API_AUTH_ENABLED: "true",
  GUESTY_OPEN_API_AUTH_DIAGNOSTIC_ENABLED: "true",
  GUESTY_ISOLATED_OAUTH_PROBE_TOKEN: key,
  GUESTY_ISOLATED_OAUTH_PROBE_START: new Date(now - 1_000).toISOString(),
  GUESTY_ISOLATED_OAUTH_PROBE_CUTOFF: new Date(now + 60_000).toISOString(),
  GUESTY_OPEN_API_CLIENT_ID: "fixture-client",
  GUESTY_OPEN_API_CLIENT_SECRET: "fixture-secret"
};
const request = ({ url = ISOLATED_OAUTH_URL, ...options } = {}) =>
  new Request(url, { method: "POST", headers: { Authorization: "Bearer " + key }, ...options });
let calls = 0;
const options = {
  enabled: true, clock: () => now,
  transport: async (url, init) => {
    calls++;
    assert.equal(url, "https://open-api.guesty.com/oauth2/token");
    assert.equal(init.method, "POST");
    assert.equal(init.redirect, "manual");
    assert.ok(init.signal instanceof AbortSignal);
    assert.equal(new URLSearchParams(init.body).get("scope"), "open-api");
    return { ok: true, json: async () => ({ access_token: "private-fixture-token", expires_in: 3600 }) };
  }
};
for (const [input, config, overrides, status] of [
  [request(), env, { enabled: false }, 403],
  [request(), { ...env, GUESTY_OPEN_API_AUTH_ENABLED: "false" }, {}, 403],
  [request({ url: ISOLATED_OAUTH_URL + "?x=1" }), env, {}, 400],
  [request({ method: "GET" }), env, {}, 400],
  [request({ body: "{}" }), env, {}, 400],
  [request({ headers: { Authorization: "Bearer " + key, "X-Zyen-Guesty-Access": "fixture" } }), env, {}, 400],
  [request({ headers: { Authorization: "Bearer " + "y".repeat(64) } }), env, {}, 401],
  [request(), env, { clock: () => now + 60_000 }, 403],
  [request(), { ...env, GUESTY_ISOLATED_OAUTH_PROBE_CUTOFF: new Date(now + 121_000).toISOString() }, {}, 403]
]) assert.equal((await checkIsolatedOAuth(input, config, { ...options, ...overrides })).status, status);
assert.equal(calls, 0);

const result = await checkIsolatedOAuth(request(), env, options);
assert.equal(result.status, 200);
assert.equal(result.headers.get("Cache-Control"), "no-store");
const body = await result.text();
assert.equal(JSON.parse(body).success, true);
assert.doesNotMatch(body, /private-fixture-token|fixture-client|fixture-secret/);
assert.equal(calls, 1);

const streamed = request({
  body: new ReadableStream({ start(controller) { controller.close(); } }),
  duplex: "half"
});
assert.notEqual(streamed.body, null);
assert.equal((await checkIsolatedOAuth(streamed, env, options)).status, 200);
const unexpected = request({
  body: new ReadableStream({ start(controller) {
    controller.enqueue(new Uint8Array([42]));
    controller.close();
  } }),
  duplex: "half"
});
assert.equal((await checkIsolatedOAuth(unexpected, env, options)).status, 400);
let cancelled = false;
const stalled = request({
  body: new ReadableStream({ cancel() { cancelled = true; } }),
  duplex: "half"
});
assert.equal((await checkIsolatedOAuth(stalled, env, options)).status, 400);
assert.equal(cancelled, true);
assert.equal(calls, 2);

const failed = await checkIsolatedOAuth(request(), env, {
  ...options, transport: async () => { calls++; throw Error("private-transport-error"); }
});
assert.equal(failed.status, 502);
assert.deepEqual(await failed.json(), { success: false, reason: "transport_error" });
assert.equal(calls, 3);
let redirectCalls = 0;
const redirected = await checkIsolatedOAuth(request(), env, {
  ...options,
  transport: async (url, init) => {
    assert.equal(++redirectCalls, 1);
    assert.equal(url, "https://open-api.guesty.com/oauth2/token");
    assert.equal(init.redirect, "manual");
    return new Response(null, { status: 307, headers: { Location: "https://fixture.invalid/" } });
  }
});
assert.equal(redirected.status, 502);
assert.deepEqual(await redirected.json(), {
  success: false, reason: "authentication_rejected", httpStatus: 307
});
assert.equal(redirectCalls, 1);
for (const path of ["cloudflare/worker.js", "cloudflare/guesty-nonblocking-isolated-worker-candidate.js"]) {
  assert.doesNotMatch(readFileSync(path, "utf8"), /guesty-isolated-oauth-connectivity/);
}
console.log("PASS: disabled auth-only probe, isolated path, short window, one OAuth call per probe, and sanitized outputs");
