# Guesty messaging webhook replacement and rollback

**Status: offline review.** Keep the existing Guesty subscription disabled and in place. Keep public booking requests disabled and all execution gates closed. No endpoint change, Worker invocation, message, or replay is part of this review.

## Verified starting point

- Existing endpoint `ep_3LbQr13E2fKSxBugKJSxLq7Yb7p` matches `https://zyenhomes-booking-api.brendan-nguyen-90f.workers.dev/api/webhooks/guesty/messages` and subscribes to `reservation.messageReceived` and `reservation.messageSent`.
- Guesty Support previously found no pending or in-flight deliveries and said reactivation would not replay failed attempts. Its latest reply recommends deletion and creation. The replacement requirement, delivery start behavior, signing-secret handoff and replay behavior for a **replacement** are awaiting confirmation.
- The [production preflight](https://github.com/zyenhomes/zyenhomes-website/pull/214#issuecomment-7557442719) confirmed version `e843554a-3d79-4298-8ddc-bbef21c31c53` at 100%, `GUESTY_WEBHOOKS_ENABLED=true`, `BOOKING_REQUESTS_ENABLED=false`, the enabled hostname, and the presence of `GUESTY_WEBHOOK_SECRET`. The receiver was not invoked. Its HTTP behavior and timing remain unverified.
- The receiver authenticates requests with one signing secret and archives only the allowed message event types. Unknown signatures fail before archiving. Preserve those checks during any future cutover.

## Supported cutover

Guesty confirmed the disabled subscription cannot be reactivated. Delete it before recreating the same destination and subscriptions. There is no delivery hold or paused creation mode. Guesty does not document backfill for events produced while there is no subscription. New deliveries can arrive immediately after creation. Guesty retries non-2xx deliveries on its normal schedule and will not replay earlier failures from the old subscription.

1. Before the approved window, verify the old endpoint remains disabled, matches the reviewed destination and events, and has no pending or in-flight deliveries. Verify the current receiver version, traffic, archive binding, booking flag, and access to the supported Guesty write and version-only Cloudflare operations. Require the exact Toronto-time window and acceptance of both delivery gaps before deleting anything.
2. Delete only the old endpoint. Verify it is absent before creating a replacement. Create exactly one endpoint at the same URL with the same two events. Stop on an uncertain delete or create and reconcile by read-only listing. Do not repeat either mutation.
3. Retrieve the replacement signing secret by the exact destination URL using Guesty's supported secret read. Install it privately in one undeployed Worker version preserving the reviewed code and other bindings. Verify the archive, receiver flag and disabled booking flag before shifting traffic to that version. Continue to reject unverifiable signatures. Never return 2xx for an unverified event.
4. Verify the replacement ID, URL, events, active Worker version and archive binding using read-only metadata. Record the timestamps for old endpoint deletion, replacement creation, and version activation. Where natural deliveries are visible, reconcile their delivery state without sending or replaying anything.
5. Stop on an ambiguous result or elapsed window. Record which operation completed and which is unverified. Use read-only reconciliation before any further mutation. A separately approved test can establish live delivery and timing after cutover.

## Rollback and reconciliation

- Stop the cutover on an unexpected endpoint state, signature failures, late or non-2xx responses, duplicate deliveries, or unverifiable archive evidence. Preserve delivery IDs, status and timestamps, and use read-only reconciliation.
- If the new subscription is active, obtain the separate approval required to stop its deliveries through Guesty's supported procedure. Confirm that deliveries have stopped before a Worker rollback that would remove its signing secret. If delivery cannot be stopped safely, coordinate recovery with Guesty Support.
- If a Worker change was made, the proposed rollback for **this cutover** is the exact pre-cutover receiver version verified immediately before execution. The current candidate for that role is `e843554a-3d79-4298-8ddc-bbef21c31c53`. Verify its secret binding, archive target and booking flag before approval. The historical promotion rollback `4a996889-13c9-4e63-bf73-c8a963534217` requires its own review before use for webhook recovery.
- Worker rollback does not restore a deleted Guesty subscription or rewind D1. Leave a preserved old subscription disabled unless its activation is separately approved. If it was deleted, contact Support with the recorded endpoint and delivery evidence. Preserve archive rows and never replay automatically.

## Rehearsal results

The receiver and archive fixture passed locally. The operator sequence simulated ambiguous deletion, creation, secret retrieval and promotion, and stopped at each failure. The simulated early delivery received 401 before the secret handoff and could be archived exactly once after the handoff. Rollback was rehearsed after confirming simulated delivery had stopped. Real Guesty retry timing and production latency remain unverified.

## Access and preflight for the approved window

- Use the existing approved Guesty **Open API** application pair. Keep the values in the password manager and provide them only through hidden local prompts or a protected GitHub Actions environment with a reviewed workflow. Privately authenticate and list subscriptions to confirm the exact endpoint ID, destination, and events. Confirm the application has permission for the planned delete, create, and secret read. A successful list establishes read access only.
- Before deletion, verify an authenticated Wrangler session on the production receiver account. Read deployment status and version metadata for `zyenhomes-booking-api`. Verify the disabled booking flag, enabled receiver and route, signing binding type, archive UUID, active version at 100%, and the latest uploaded version. Version-only secret commands act on the latest version, so require it to match the reviewed active baseline immediately before staging.
- Use Guesty's exact-URL secret read only after the replacement exists. Pass the resulting secret privately to Cloudflare's version-only secret operation. Verify the new version's identity, code, signing binding type, other bindings and archive target before separate activation. A preflight can verify tool and metadata access; the replacement secret is available only during cutover.
- The workflow rehearsal uses injected fixtures only. It confirms ordering and stops without further mutations after ambiguous responses, unexpected bindings, or deadline expiry. The receiver fixture separately rehearses rollback behavior. There is no production adapter or dispatch for this workflow. The existing readiness checkpoint is read-only.
