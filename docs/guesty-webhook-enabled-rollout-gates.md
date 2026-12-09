# Guesty webhook receiver activation and launch gates

## Verified production state

- [Promotion run 48185164596](https://github.com/zyenhomes/zyenhomes-website/actions/runs/48185164596) verified that `zyenhomes-booking-api` version `e843554a-3d79-4298-8ddc-bbef21c31c53` serves 100% of traffic, `GUESTY_WEBHOOKS_ENABLED=true`, and `BOOKING_REQUESTS_ENABLED=false`.
- The upload, promotion, and rollback workflow gates are closed on main at `3b6a2f994be81e8381657b24ab5cdc4d83d9c3aa`. PR #214 remains open. The designated rollback version is `4a996889-13c9-4e63-bf73-c8a963534217`.
- Guesty's separate endpoint `ep_3LbQr13E2fKSxBugKJSxLq7Yb7p` is disabled in the portal. It subscribes to both message events and points to the production receiver. The portal's Enable Endpoint control is unavailable to the current user.
- The production Worker binds `BOOKING_DB` to `zyenhomes-booking-requests`. A scoped `SELECT` confirmed the production archive table and verification columns are available.

## Offline launch checks

Reviewed PR head `27302853fdf6370eff8bd2bb8e28321da1e16b20`. Local checks passed for signed webhook handling, signature rejection and timestamp checks, duplicate and event allowlist behavior, subscription creation gating, simulated booking request flow with the live gate off, exact-version preservation, and promotion and rollback safeguards. Both SQL migrations were exercised against in-memory SQLite through Node, including repeated migration, deduplication and event ordering. The booking table remained empty in the fixture.

## Outstanding production checks

1. Guesty Support found no pending or in-flight deliveries for the current endpoint. Its later recommendation to replace it conflicts with earlier guidance. Keep it disabled while Support confirms the supported procedure, signing-secret handoff, delivery start, and replacement replay behavior. See the [replacement and rollback plan](guesty-webhook-replacement-and-rollback.md).
2. After those prerequisites are satisfied and the controlled test is authorized, verify the signed outbound event in Guesty's delivery log and exactly one matching archive row. Use the scoped procedure in [the messaging activation plan](guesty-webhook-activation-plan.md).
3. The website's public booking request flow remains disabled. Any public booking launch requires a separate decision, review of the exact production booking configuration, and its own controlled production verification. The isolated inquiry and fixture results provide evidence for that review.
4. Rollback and historical delivery replay require separate approval. An ambiguous production result calls for read-only reconciliation.

## Change approvals

A new Worker candidate requires separate explicit user approval. A regular `wrangler deploy` is **not acceptable** for this review. Promotion requires another explicit user approval after the candidate and rollback target are verified. Obtain separate approval before manual replay.
