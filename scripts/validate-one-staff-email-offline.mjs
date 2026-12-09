import assert from "node:assert/strict";
import { sendOneStaffEmail } from "./send-one-staff-email-test.mjs";

const sha = "a".repeat(40);
const marker = "ZYEN-STAFF-EMAIL-" + sha;
const env = { GITHUB_REPOSITORY: "zyenhomes/zyenhomes-website", GITHUB_REF: "refs/heads/main",
  GITHUB_EVENT_NAME: "workflow_dispatch", GITHUB_RUN_ATTEMPT: "1", GITHUB_SHA: sha,
  REVIEWED_COMMIT: sha, EMAIL_APPROVAL: "SEND_ONE_STAFF_EMAIL_TEST " + sha, RESEND_API_KEY: "re_fixture" };
for (const override of [{ GITHUB_REF: "refs/heads/other" }, { GITHUB_RUN_ATTEMPT: "2" },
  { REVIEWED_COMMIT: "" }, { EMAIL_APPROVAL: "" }, { RESEND_API_KEY: "" }]) {
  let calls = 0;
  const result = await sendOneStaffEmail({ env: { ...env, ...override }, transport: () => { calls++; } });
  assert.deepEqual(result, { accepted: false, reason: "email_preflight_failed" });
  assert.equal(calls, 0);
}
for (const mode of ["accepted", "denied", "uncertain", "malformed"]) {
  let calls = 0;
  const result = await sendOneStaffEmail({ env, transport: async (url, request) => {
    calls++;
    assert.equal(url, "https://api.resend.com/emails");
    assert.equal(request.method, "POST");
    assert.equal(request.redirect, "error");
    assert.equal(request.headers["Idempotency-Key"], marker);
    assert.equal(request.headers.Authorization, "Bearer re_fixture");
    assert.deepEqual(JSON.parse(request.body), {
      from: "Zyen Homes <notifications@zyenhomes.com>", to: ["info@zyenhomes.com"],
      subject: marker, text: marker + "\nControlled Zyen Homes staff notification email test.",
    });
    if (mode === "uncertain") throw Error("fixture response lost");
    if (mode === "denied") return Response.json({ message: "private provider body" }, { status: 403 });
    if (mode === "malformed") return new Response("private malformed body");
    return Response.json({ id: "00000000-0000-4000-8000-000000000001" });
  } });
  assert.equal(calls, 1);
  assert.deepEqual(result, mode === "accepted" ? { accepted: true, marker, mailboxVerified: false } : {
    accepted: false, marker, reason: "email_acceptance_unverified",
    httpStatus: mode === "denied" ? 403 : undefined, retryAutomatically: false,
  });
}
console.log("PASS: exact approval, fixed plain-text envelope, one POST, safe output and no retries");
