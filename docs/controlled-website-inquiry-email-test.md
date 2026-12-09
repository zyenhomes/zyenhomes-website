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

## Fresh status-only delivery candidate

- Build entry: `cloudflare/guesty-website-delivery-worker-candidate.js`.
- Local build command: `esbuild cloudflare/guesty-website-delivery-worker-candidate.js --bundle --platform=browser --format=esm --target=es2022 --minify --outfile=isolated-plater-website-delivery.mjs` using esbuild 0.28.2.
- Two builds matched SHA-256 `f4567fd5cc8bd71b0e578b2cf4803e6aa1f1a38dd4ea04c6b736fd08b0f68bd2`. The compiled-bundle fixture passed against two connections to one SQLite database and a reopened connection. It exercises the delivery table schema and bounded, injected HTTP transports.
- Proposed provider is Resend, using `Zyen Homes <notifications@zyenhomes.com>` as the sender and only `info@zyenhomes.com` as the recipient. The repository did not establish an existing provider or a verified sender. Verify both before binding credentials. The [provider idempotency key](https://resend.com/docs/dashboard/emails/idempotency-keys) is supplemental to a durable local claim. A provider acceptance ID is retained for reconciliation but does not prove mailbox delivery.
- The Worker has a closed execution gate and a status-only HTTP entry point. The delivery core has no default transport. Before approval for a live run, pin authenticated isolated website ingress, trusted booking/quote loading, isolated D1 binding and recovery, and independent Guesty Inbox and mailbox evidence readers. Review an exact one-time window and recovery procedure. Leave the production booking and webhook endpoint configuration untouched.
- The four recorded CI regressions were reproduced or traced to their failing assertions and addressed. Local runs of the booking bridge, activation gates, readiness audit, idempotency migration, and quote-claim checks passed.

## Isolated intake and recovery rehearsal

The fresh status-only bundle now exports the isolated intake and read-only recovery harnesses. Two esbuild 0.28.2 builds matched SHA-256 `d64b49a1226e2eaede1660695eebf1782eae10e4ad8835fbc3f84664248d8340`. The compiled fixture exercised the authenticated internal request, one pinned request ID and marker, a bounded window, server-side prepared booking and quote evidence, competing claims, and correlated Inbox and mailbox observations. Recovery reads the delivery rows and reconciles the exact references without changing claims or invoking either provider's write endpoint. A missing provider or reservation reference remains unresolved.

For `2a1f099c`, GitHub CI passed the controlled website inquiry and email workflow and the four previously failing workflows (Booking Bridge transport, activation gates, readiness audit, and idempotency migration).

The isolated HTTP harness takes trusted booking, quote, evidence, and D1 adapters. The deployed Worker entry remains status-only. Before asking to run this live, review an exact isolated target and configure its verified bindings and independent evidence readers. The proposed sender requires a separate read-only check in the Zyen Homes Resend team's Domains view. Confirm sending verification for `zyenhomes.com` and report whether `notifications@zyenhomes.com` is eligible. Stop if the domain is absent or pending. DNS edits, domain claiming, creating keys, and any test email require separate authorization.

## Proposed one-submission release scope

| Item | Pinned value or prerequisite |
| --- | --- |
| Property and stay | 109 Plater Street, January 13–15, 2027, six guests, configured Zyen Test contact |
| Dedicated Worker | `zyenhomes-website-intake-test` (proposed and unprovisioned) |
| Intended authenticated route | `POST https://zyenhomes-website-intake-test.brendan-nguyen-90f.workers.dev/internal/controlled-website-intake` |
| One-time request ID | `controlled-109-20270113-20270115-website-v1` |
| Correlation marker | `ZYEN-PLATER-WEBSITE-20270113-V1` |
| Reviewed artifact | `isolated-plater-website-delivery.mjs`, 10,664 bytes, SHA-256 `4d09ae4d358ae9093534cf8124d9939721e6a20c721409e1764a005342253e38` |
| Proposed isolated D1 binding | `WEBSITE_TEST_DB` to a dedicated, unprovisioned database `zyenhomes-website-intake-test`; record its database UUID and migration state before any live approval |
| Proposed secret bindings | `WEBSITE_INTAKE_TOKEN` for the private route, approved Guesty Open API authentication for the test account, and `RESEND_API_KEY` scoped to `zyenhomes.com` for sending only. Secret bindings are unprovisioned for this Worker. |
| Staff email | `notifications@zyenhomes.com` to `info@zyenhomes.com` only |
| Approval window | One future window, no longer than 15 minutes, in Toronto time; obtain the exact start and end with live approval |

The compiled Worker is status-only with execution hard-disabled. The intended authenticated route, prepared-booking reader, and recovery reader were exercised through the compiled fixture with two SQLite handles and injected providers. The request supplies the ID and marker. The scoped database lookup supplies the configured contact, fresh verified quote, rate plan, dates, and guest count. Each delivery claim is keyed by request ID and channel. No code resets a spent claim to a sendable state. The source commit of this review is the commit containing this build pin.

### Independent verification and recovery

1. For a future authorized run, record the request and unique marker before dispatch. After submission, independently verify an Inbox inquiry with the matching reservation reference, contact, property, dates and guest count. Verify exactly one received staff message in the destination mailbox with the matching marker, request reference and inquiry reference. A Resend acceptance ID alone does not establish receipt.
2. If a request, inquiry, or send response is uncertain, close isolated ingress and preserve the isolated database. Inspect the request and delivery rows read-only, then reconcile against the exact Guesty and mailbox evidence. If a provider reference is missing, conduct a separate read-only search using the marker, configured test contact and window. Keep claims spent and record the outcome without retrying.
3. Before any execution, bind the authenticated entry, trusted quote verifier, independent inbox and mailbox evidence sources, and exact isolated database. Pin the upload candidate and disabled baseline or isolation rollback target. Independently verify the closed gates and disabled public booking and Guesty webhook configuration. A later approved single submission may authorize one fresh quote, one inquiry, and at most one staff email after Inbox verification. Upload, configuration, activation, and any data setup need explicit separate scope.

## Authenticated runtime candidate pin

The authenticated runtime is guarded by both the compile-time disabled execution marker and explicit isolated configuration. Before evidence or provider requests, the intake checks the token, request ID, marker, time window and prepared booking. The same request-scoped Open API token is used for the exact quote read and inquiry POST. The quote read verifies the account, stay, rate plan, expiry, currency and amount. Delivery claims remain consumed on ambiguous responses.

The runtime candidate built twice with esbuild 0.28.2 using the same command above. Both artifacts were 20,257 bytes with SHA-256 `9ed47d4d9e9548a3811cc35f2f69978911c2907779686210efb4d158e2ed1ed0`. Both compiled fixture suites passed. The active status-only version remains distinct from this local candidate.

Before a live approval, verify exact-version inheritance of the five credential bindings from `48c0c060-ee7f-4824-b040-57048f93c96a` and D1 binding to `e7eb8ae4-fad9-4a5e-852d-80441ab395b5`. Establish `WEBSITE_INTAKE_TOKEN`, the verified account and test contact configuration, and the two independent read-only evidence service bindings `GUESTY_INBOX_EVIDENCE` and `STAFF_MAILBOX_EVIDENCE`. The services must return marker-scoped normalized observations for the exact inquiry and staff message. Confirm the isolation baseline `9ab653aa-c486-41d7-9314-014a4e411f57`, the intended route, and the exact future approval window before activation.

The candidate consumes an independently prepared, unexpired quote linked to the pending isolated D1 booking. It does not create that booking or quote. Authorize their preparation separately if they are absent. The live approval needs the specific quote, request ID, marker, active artifact and version, one-time window, isolated recovery scope, and an explicit limit of one inquiry and one staff email with no retry. Keep the production website and Guesty webhook disabled.
