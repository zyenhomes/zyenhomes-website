import { pathToFileURL } from "node:url";

const FROM = "Zyen Homes <notifications@zyenhomes.com>";
const TO = "info@zyenhomes.com";

export async function sendOneStaffEmail({ env = {}, transport } = {}) {
  const sha = env.GITHUB_SHA;
  if (env.GITHUB_REPOSITORY !== "zyenhomes/zyenhomes-website" ||
      env.GITHUB_REF !== "refs/heads/main" || env.GITHUB_EVENT_NAME !== "workflow_dispatch" ||
      env.GITHUB_RUN_ATTEMPT !== "1" || !/^[a-f0-9]{40}$/.test(sha ?? "") ||
      env.REVIEWED_COMMIT !== sha || env.EMAIL_APPROVAL !== "SEND_ONE_STAFF_EMAIL_TEST " + sha ||
      typeof transport !== "function" || !/^re_[a-zA-Z0-9_-]+$/.test(env.RESEND_API_KEY ?? ""))
    return { accepted: false, reason: "email_preflight_failed" };

  const marker = "ZYEN-STAFF-EMAIL-" + sha;
  let response;
  try {
    response = await transport("https://api.resend.com/emails", {
      method: "POST", redirect: "error", signal: AbortSignal.timeout(15000),
      headers: { Authorization: "Bearer " + env.RESEND_API_KEY,
        "Content-Type": "application/json", "Idempotency-Key": marker },
      body: JSON.stringify({ from: FROM, to: [TO], subject: marker,
        text: marker + "\nControlled Zyen Homes staff notification email test." }),
    });
    if (response?.ok) {
      const body = await response.json();
      if (typeof body?.id === "string" && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i.test(body.id))
        return { accepted: true, marker, mailboxVerified: false };
    }
  } catch {
    // An exception may mean the request was accepted before the response was lost.
  }
  const httpStatus = Number.isInteger(response?.status) &&
    response.status >= 300 && response.status <= 599 ? response.status : undefined;
  return { accepted: false, marker, reason: "email_acceptance_unverified", httpStatus, retryAutomatically: false };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const result = await sendOneStaffEmail({ env: process.env, transport: fetch });
  console.log(JSON.stringify(result));
  if (!result.accepted) process.exitCode = 1;
}
