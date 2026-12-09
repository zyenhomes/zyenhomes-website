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
2. Choose the form success behavior before changing either flag. Both calendars invoke the disabled bridge and open a mail draft without awaiting an API result. An API-first flow needs an explicit success, failure, and fallback path so the visitor sees one clear outcome.
3. Before a public enablement, review exact production booking code and verify D1 migration `0005`, its idempotency columns and unique index, rate limiter, CORS, and request-size behavior. The current request route checks for an earlier key before repricing and enforces uniqueness on insert. Concurrent requests can both reach quote creation before one wins the insert. Verify or resolve this behavior before exposing the route to public traffic.
4. Run a separately authorized, controlled production test of the selected intake flow and its recovery path before enabling public access. Keep automatic reservation confirmation and payments outside this launch scope.
5. The signed messaging-webhook test remains separately blocked on Guesty Support's answer about queued deliveries and enablement permissions. Follow [the webhook rollout review](guesty-webhook-enabled-rollout-gates.md).
