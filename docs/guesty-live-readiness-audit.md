# Public booking request launch review

Public booking API submissions remain disabled in both the website bridge and the production Worker. The website forms still hand requests to the existing email workflow.

## Evidence reviewed

- The offline inline form syntax, disabled bridge, and both calendar wiring checks passed against PR head `ee6192af4e3a1aabb523f8071a4a2c87c30a5a34`. The prior end-to-end simulation also passed with the live gate disabled.
- The isolated 109 Plater inquiry was confirmed in Guesty. [Run 48129467609](https://github.com/zyenhomes/zyenhomes-website/actions/runs/48129467609) independently verified inquiry status, account, listing, dates, guest count, and top-level source quote. Guesty API Support separately confirmed the inquiry ID, which the GET response did not expose. This evidence is limited to the isolated test.
- [Production promotion run 48185164596](https://github.com/zyenhomes/zyenhomes-website/actions/runs/48185164596) verified webhook receiver enabled and booking requests disabled. The public form bridge remains hard-disabled in source.

## Selected launch outcome

Each website request should create one Guesty inquiry visible in the Guesty Inbox and send one staff notification email. Use `info@zyenhomes.com` as the proposed default because the current website already routes inquiries there. Treat `inquiry@zyenhomes.com` as an alternate once its delivery is verified. The guest sees an acknowledgement that the inquiry was received and still needs confirmation.

Use the website request ID to correlate both delivery records. Persist the intake before sending, claim each outbound action separately, and record the Guesty inquiry reference and email delivery outcome independently. A temporary email failure must not recreate the Guesty inquiry. If either send is uncertain, reconcile before any further send. The staff email should contain the property, stay dates, guest count, request reference, and a link to the Guesty inquiry once available. Do not rely on the inbound Guesty messaging webhook as the only trigger for a website inquiry email.

## Checks before public activation

1. Wire the selected outcome before changing either live flag. The current public Worker route reprices, saves a D1 booking request, and returns `guestySyncStatus: "pending"`. Production inquiry delivery, staff email delivery, and their reconciliation still need implementation and controlled verification.
2. Choose the form success behavior before changing either flag. Both calendars now await one bridge outcome and retain the request session. While the bridge is disabled the form opens the existing email draft. A future API receipt or uncertain outcome is shown on-page without opening a duplicate email draft. Review enabled-mode form copy and the live end-to-end result before activation.
3. Before a public enablement, review exact production booking code and verify D1 migration `0005`, its idempotency columns and unique index, rate limiter, CORS, and request-size behavior. The staged route adds migration `0006` and atomically claims the submission key before Guesty quote creation. The in-memory SQLite concurrency test verified that only the claim owner can quote. Verify that migration `0006` is applied and that the exact production Worker uses the guard before enabling submissions. Claims without a saved request require manual reconciliation before another attempt.
4. Run a separately authorized, controlled production test of the selected intake flow and its recovery path before enabling public access. Keep automatic reservation confirmation and payments outside this launch scope.
5. The signed messaging-webhook test remains separately blocked on Guesty Support's answer about queued deliveries and enablement permissions. Follow [the webhook rollout review](guesty-webhook-enabled-rollout-gates.md).

## Implementation order for Inbox and email delivery

1. Finish the booking request intake first. The quoted-request path now stages an atomic claim before its first external quote. Apply the same ownership rule to the future inquiry and notification stages. A duplicate submission with the same payload should reuse its request reference. A changed payload with the same key should fail without a new external request.
2. Wire the reviewed Guesty inquiry adapter to the durable request. Record the resulting Guesty reservation reference and distinguish accepted, rejected, and uncertain responses. Acceptance is an inquiry, not a confirmed reservation. Reconcile uncertain attempts instead of creating another inquiry.
3. Add a separate durable staff email delivery record addressed to `info@zyenhomes.com`. Send using a verified sender and track the mail provider's message reference. Retrying a confirmed failed notification must leave the Guesty inquiry record untouched. An uncertain email result needs reconciliation with the mail provider first.
4. For each calendar form, replace the current fire-and-forget handoff with a single awaited result before any public enablement. Keep the email-only behavior while disabled. Show one request receipt after successful API intake, and surface a request reference for uncertain API outcomes without automatically opening an email draft that could duplicate the request.
5. Prove the full flow with fixtures for duplicate submissions, Guesty rejection or uncertainty, and email failure after Guesty succeeds. Then verify the actual Inbox and staff mailbox with one separately approved controlled inquiry before public enablement.

The production messaging webhook remains a separate verification track. Its replacement, if Guesty confirms it is required, needs review of queue behavior and signing-secret cutover before any write.

### Staged intake handoff

Migration `0007` stages a durable delivery table. The public route now commits the request, one pending Guesty inquiry work item, and one staff email work item waiting for the inquiry in a single D1 batch. Work items contain request references only. The production booking gate is unchanged and no consumer runs from this change.

The public route obtains a Booking Engine quote; the verified isolated inquiry used Guesty's Open API Reservations V3. Before connecting a sender, prove that the selected inquiry adapter accepts the website quote's contract, or align the website quote producer with the reviewed inquiry contract. Keep all existing scoped write approvals and reconciliation safeguards. Release the staff email work item only once the inquiry outcome and its reference are verified.

### Booking Engine quote compatibility

[Guesty's Reservations V3 create-from-quote reference](https://open-api-docs.guesty.com/reference/reservationsopenapicontroller_createreservation) documents Booking Engine quotes as an accepted source. Migration `0008` stages persistence of the selected rate-plan ID and quote expiry alongside the website request. Offline fixtures compare a V3 quote lookup to the saved quote ID, account, listing, dates, guest count, expiry, rate plan, currency, and recorded host payout. The saved website amount is host payout; it must not be compared with the sum of the guest invoice items.

A missing or mismatched field blocks verification. In particular, the public-path fixture does not reuse the isolated test's exception for omitted quote status. The next controlled verification is a scoped read-only Open API lookup of a known Booking Engine quote with independently captured creation evidence. Compatibility with this account and its live response shape remains unverified. No sender or production migration is enabled.

### Read-only Booking Engine quote probe

The offline probe performs at most one Open API quote GET for a supplied, unexpired quote with independently captured Booking Engine provenance. It requires an existing Open API bearer token supplied by its caller. It does not obtain a token, create a quote, or send an inquiry. The result exposes only a verification boolean or a fixed failure category.

[The prior Booking Engine property quote check](https://github.com/zyenhomes/zyenhomes-website/actions/runs/42051931863) showed a complete 109 Plater quote structure, but its logs do not provide the exact quote ID, selected plan, expiry or recorded amount required to pin this check. The isolated Open API quote is a different source. Before a live lookup, obtain an unexpired Booking Engine quote with recorded creation evidence, and separately approve any token request or quote creation needed to obtain that evidence.

The closed-gate **Check One Website Quote Compatibility** workflow is staged for one explicitly approved 109 Plater stay for six guests. It uses a separate OAuth request for each Guesty API, one Booking Engine quote request from the same contract as public intake, and one Open API GET for that exact quote. It stops before sending a request if approval, dates, expected account ID, or credential configuration is missing. The protected environment must supply both credential pairs and the expected account ID. This has only been verified using fixtures.

### Live quote authentication result

[Run 48210805819](https://github.com/zyenhomes/zyenhomes-website/actions/runs/48210805819) passed configuration validation and Open API authentication, then stopped at Booking Engine authentication before creating a quote. The recorded error did not distinguish an HTTP rejection from transport or response failure. The request URL, content type, client-credentials grant, and scope match [Guesty's Booking Engine authentication reference](https://booking-api-docs.guesty.com/docs/authentication-1) and the website Worker. The same secret names in GitHub and Cloudflare do not establish that they contain the same credential pair.

The offline change checks Booking Engine authentication first and reports only a fixed failure category, an HTTP status, and an allowlisted OAuth error code when available. It never emits raw provider text or credentials. Fixture coverage includes rejection, rate limit, timeout, transport error, malformed JSON and absent token. A new live diagnostic requires separate approval.

## Live-write decision

**NOT READY FOR LIVE WRITE.** Account ownership and configuration of the fresh isolated target must be confirmed before an authorized candidate test. No automatic retries. An ambiguous inquiry or email requires independent read-only reconciliation.
