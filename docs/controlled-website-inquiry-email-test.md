# Controlled website inquiry and email test

The fixture is pinned to 109 Plater Street, January 13–15, 2027, for six guests, the configured Zyen Test contact, and the staff mailbox info@zyenhomes.com. The fixture uses a synthetic contact address and calls the real browser transport with an in-process fetch substitute. The pull request workflow runs fixtures only and has no dispatch trigger, protected environment, credentials, or delivery adapter.

The public intake Worker currently stores the booking request plus pending Guesty and staff email delivery rows. A receipt is evidence of intake only. It does not verify an inquiry or a delivered email. The [successful quote check](https://github.com/zyenhomes/zyenhomes-website/actions/runs/48221598027) covered the quote contract.

## Required before live approval

- Build and pin an isolated website intake target that invokes the website transport contract while production booking requests stay disabled. Review the exact commit, build digest, target URL, and recovery plan.
- Verify the isolated datastore and durable per-request claims for intake, inquiry, and notification. Exercise concurrent claims, ambiguous delivery, and recovery against the actual adapters. The fixture's in-memory claim demonstrates the expected behavior.
- Wire and review the inquiry delivery adapter and a staff-only email adapter. Pin the sender, the recipient allowlist, and a delivery evidence source. Keep the production Guesty webhook subscription disabled. If verification would depend on enabling it, stop and resolve that separately.
- Confirm availability, the configured test contact, a fresh quote or quote-on-intake scope, and a short Toronto-time test window. Require a separate approval for the exact target and all side effects.
- Submit once with a unique marker and stable request key. Verify one matching inquiry in Guesty Inbox and one received email in the staff mailbox, correlated to the same request and inquiry reference. Report missing, duplicate, or uncertain evidence without logging provider payloads or retrying.

## Offline evidence and build pin

The [website inquiry and email fixture check](https://github.com/zyenhomes/zyenhomes-website/actions/runs/48222815349) passed. The local SQLite fixture exercises concurrent claims with the existing simulated Guesty submission adapter, and keeps claims spent after uncertain inquiry or email outcomes. Email requires independent Inbox verification, an exact recipient, and mailbox delivery evidence. It still uses an injected fixture sender. No production mail provider or production intake integration is implemented here.

The existing isolated 109 Plater inquiry Worker bundle is pinned for historical offline verification only. Build source commit: `dca8558df29915ea65fb24f811c3819bc24019e1`. Bundle: `guesty-nonblocking-isolated-worker-candidate.js`. Two local copies matched SHA-256 `51d96b2c3233ae674220765395d0b51b4228c0cacba080b0ade39f9a683ddccc` and 81,950 bytes. The compiled-bundle regression passed. This artifact embeds the earlier quote and one-time scope. It cannot serve as the fresh website inquiry or email build.

Other PR checks reported failures in the [Booking Bridge transport assertion](https://github.com/zyenhomes/zyenhomes-website/actions/runs/48222815146), [Guesty activation plan assertions](https://github.com/zyenhomes/zyenhomes-website/actions/runs/48222815528), [Guesty readiness audit assertion](https://github.com/zyenhomes/zyenhomes-website/actions/runs/48222815728), and [booking idempotency migration](https://github.com/zyenhomes/zyenhomes-website/actions/runs/48222815337). These remain open for review before launch.
