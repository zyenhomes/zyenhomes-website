# Guesty webhook-enabled candidate: production artifact preservation decision

Status: **BLOCKED — no production version creation or activation authorized.**

## Established evidence
- Proposed rollback version: `4a996889-13c9-4e63-bf73-c8a963534217`. Cloudflare Deployments showed it as the sole active version, and [read-only binding inspection #3](https://github.com/zyenhomes/zyenhomes-website/actions/runs/47612181511) confirmed 100% traffic, both flags disabled, required binding types, and matching visible D1 and KV targets. [Rate limiter inspection](https://github.com/zyenhomes/zyenhomes-website/actions/runs/47614139176) matched namespace `1001`, limit `10`, and period `60` seconds. [Active artifact metadata inspection](https://github.com/zyenhomes/zyenhomes-website/actions/runs/47614152719) confirmed that the script ETag and compatibility date are available, and that compatibility flags were unavailable in that response. Both runs reconfirmed 100% traffic on the same version. Source-code parity and secret preservation remain unverified. No rollback is authorized or has been executed.
- An earlier verified active production Worker version was `f7f21644-8fae-43ea-afef-38efaf3cd6ba` (recheck immediately before any future action).
- The active version had 100% traffic, required binding names, `BOOKING_REQUESTS_ENABLED=false`, and `GUESTY_WEBHOOKS_ENABLED=false` at the last read-only inspection.
- The active version's `resources.script.etag` is available through the Cloudflare version metadata API.
- The isolated test created an **undeployed** version and retained baseline binding names/types; it used **synthetic test code**, not the production executable.
- Secret values and full production build parity were **not** established.

## The blocking question
A version-only upload from the repository might rebuild the script, changing its script ETag even when the intended difference is only a plain-text flag. `keep_vars=true` and matching binding names/types are not proof that the signing secret **value** or binding **targets** are preserved. Do not rely on the isolated synthetic upload to claim production safety.

## Candidate construction requirements
1. Establish a supported, documented way to produce an **undeployed** candidate using the **exact active executable artifact**, or independently demonstrate a reproducible build that yields the same Cloudflare script ETag as the active version. If neither can be demonstrated, **stop**.
2. Before any write, re-read active deployment and version metadata and require the expected exact UUID at 100% traffic with both gates disabled.
3. Specify the full set of expected bindings and their **types and targets** (D1, KV, rate limiter, routes, and any additional bindings). Preserve the `GUESTY_WEBHOOK_SECRET` secret binding without exposing its value. Verify preservation with a supported method; **do not print secret values**.
4. Prepare an explicit candidate diff: only `GUESTY_WEBHOOKS_ENABLED: false → true`; `BOOKING_REQUESTS_ENABLED` stays `false`. Preserve runtime compatibility date and flags, or block if metadata is insufficient to verify.
5. Use a version-only upload with a protected environment and a one-time explicit approval scoped to **one undeployed production version**. The upload operation must never invoke `wrangler deploy`, `wrangler versions deploy`, or traffic promotion.
6. Immediately after any separately approved upload, verify: new version distinct from active, active remains at 100% traffic, candidate script ETag equals active, runtime metadata matches, required binding names/types/targets match, and the two flags have the intended values. Any mismatch blocks promotion.
7. Even with these checks, secret **values** may remain opaque; identify and document an independent supported preservation assurance before production upload, rather than claiming ETag/binding checks prove secret values.
8. Deployment/promotion, webhook enablement, Guesty replay, and rollback each require separate explicit approval. Booking submissions remain disabled.

## Current decision
**Do not create the candidate yet.** Resolve the exact executable-artifact and secret-preservation methods first. Do not create additional test Workers, enable paid observability, or upgrade the Cloudflare plan for this assessment.

## Existing non-mutating evidence tools
- `scripts/inspect-active-guesty-artifact-metadata-readonly.mjs`
- `scripts/compare-guesty-worker-script-etags-readonly.mjs` (requires two existing version UUIDs; not a build-parity test)
- `scripts/preflight-guesty-activation-baseline-readonly.mjs`
- `scripts/preflight-guesty-production-upload-offline.mjs`

## Baseline and rollback review

The reviewed PR preflight remains staged. The production environment rejected a dispatch from the PR branch, and the read-only inspection on allowed `main` established `4a996889-13c9-4e63-bf73-c8a963534217` as the proposed rollback version. Verify that exact UUID again before any separately approved promotion. The proposed rollback target is the exact active version captured before any promotion. The job reads deployment history before and after fetching that version's metadata. Stop if the active UUID, deployment ID, traffic split, disabled flags, required binding types, or exposed binding targets differ from the reviewed baseline. If the historical UUID no longer matches, obtain approval for a fresh read-only baseline before selecting a rollback target.

Retain the verified deployment and version evidence, script ETag digest, flag values, and binding target results with the release review. Missing target or runtime metadata needs independent review before production promotion. These reads establish metadata continuity. Source parity, secret preservation, route configuration, and the ability to perform a rollback require separate evidence.

For an authorized rollback, first verify the exact version currently serving traffic and the pinned rollback version. Promote the reviewed rollback version at 100% through an explicitly approved version deployment. Then independently confirm the exact active version and 100% allocation, compare the ETag digest and binding metadata, and verify the approved post-rollback settings and runtime checks. If the current traffic differs from the reviewed state or the rollback result is ambiguous, stop mutation and inspect metadata. No automatic retry. A production rollback is a separate approval from this read-only review.

## Exact-version artifact read

[Exact-version inspection on main](https://github.com/zyenhomes/zyenhomes-website/actions/runs/47618367160) read `4a996889-13c9-4e63-bf73-c8a963534217` with `include=modules`. It found one module and all six expected secret binding names and types. The job reported `unverified_no_pinned_build` and `secretPreservationVerified: false`.

[The most recent successful booking API deploy found in the reviewed main workflow history](https://github.com/zyenhomes/zyenhomes-website/actions/runs/42635374314) deployed version `533327db-9131-4809-9eb1-18d2366bcdc9` from commit `d2b320a9aeba887f0fa3c3b6a41822e8e42f5204`. That run cannot establish build provenance for `4a996889-13c9-4e63-bf73-c8a963534217`.

There is currently no independently rebuilt, verified repository artifact for this production version. The protected workflow therefore reports parity as unverified. The comparison routine accepts a separately reviewed manifest with the baseline Worker/version, exact build commit, entry module, and one SHA-256 digest per module. Match requires equal entry modules and the same complete set of module names and digests. Source bytes and digests stay in process memory and are excluded from workflow output.

The read reports secret binding names and types only. Cloudflare documents exact-version inheritance through `inherit` bindings with an explicit `version_id` on the version endpoint. This describes the mechanism without proving that an actual candidate inherited any secret. No candidate creation or activation is included.

## Compatibility flags follow-up

[Preservation preflight run 48140702402](https://github.com/zyenhomes/zyenhomes-website/actions/runs/48140702402), pinned to main commit `827644fb2d7e6e47ad983cdca8f14ef2fec0a57b`, returned `complete: false` with `compatibility_flags` as the sole missing field for `4a996889-13c9-4e63-bf73-c8a963534217`. The entry module, module bytes and types, compatibility date, and required binding metadata passed the completeness checks.

[Cloudflare's Get Worker Script Version reference](https://developers.cloudflare.com/api/resources/workers/subresources/scripts/subresources/versions/methods/get/) documents the pinned GET `/accounts/{account_id}/workers/scripts/{script_name}/versions/{version_id}`. On this endpoint, `result.resources.script_runtime.compatibility_flags` is omitted when there are zero explicit flags. Apply that interpretation only after checking the exact returned version ID and validating the runtime object and compatibility date. Treat a present malformed field or missing runtime object as unresolved. The [earlier artifact metadata run](https://github.com/zyenhomes/zyenhomes-website/actions/runs/47614152719) confirmed the date was available, but its logs did not distinguish an omitted flags field from a malformed value. A follow-up GET-only check must make that distinction before recording the exact flag list.

[Exact-version compatibility flags run 48144651898](https://github.com/zyenhomes/zyenhomes-website/actions/runs/48144651898) succeeded on its first attempt from main commit `de01eed36df4922e05b49cb11766ab399fd349d6`. It verified compatibility date `2026-10-24` and zero explicit compatibility flags for the pinned version. This resolves the only metadata gap reported by the earlier preflight.

The offline workflow now rehearses combining that runtime evidence with the module response. The plan preserves executable module bytes and types, inherits bindings from the exact version without reading secret values, and models changing only the webhook flag while leaving booking requests disabled. The fixture workflow has no Cloudflare client, credentials, or upload step. Actual candidate inheritance and code parity require separate verification after any separately authorized upload.

## Production preservation dry run

[GET-only dry run 48159435717](https://github.com/zyenhomes/zyenhomes-website/actions/runs/48159435717) passed on its first attempt from main commit `2e108bfd2a84a3814e53d7e54dc8d50640449ac6`. The same deployment served version `4a996889-13c9-4e63-bf73-c8a963534217` at 100% before and after the metadata reads. The in-memory plan preserved the entry module, module bytes and content types, compatibility date `2026-10-24`, and zero explicit compatibility flags. It pinned inheritance to the exact source version and proposed changing only `GUESTY_WEBHOOKS_ENABLED` to true. Booking requests remained disabled.

No candidate was created. The next review is an upload-only implementation with a closed execution gate, an exact baseline recheck, one version creation request, and independent read-back of the candidate and active deployment. The read-back must verify executable modules, runtime settings, binding names/types/targets, the intended flag values, and unchanged 100% baseline traffic. Treat a failed or ambiguous creation response as requiring reconciliation without a retry. Candidate creation and promotion require separate authorizations.

## Candidate deployment and rollback review

[Upload-only run 48183109874](https://github.com/zyenhomes/zyenhomes-website/actions/runs/48183109874) created undeployed candidate `e843554a-3d79-4298-8ddc-bbef21c31c53` on the first attempt. Candidate read-back matched the exact module bytes, runtime settings, visible binding names/types/targets, and flag plan. The candidate enables `GUESTY_WEBHOOKS_ENABLED` only. `BOOKING_REQUESTS_ENABLED` stays false. Binding inheritance explicitly named baseline `4a996889-13c9-4e63-bf73-c8a963534217`; secret values were not read or compared. The run confirmed baseline traffic remained at 100%, and main commit `3a972189cce0873606a3b50eca44378783d537e2` closed the upload gate.

### Promotion readiness

Production promotion is **not authorized**. The current promotion workflow accepts distinct version IDs and checks the single active UUID, but its job condition is not pinned to a reviewed commit or first attempt. The script does not check the baseline percentage, revalidate candidate preservation immediately before promotion, or read back traffic after the command. Keep the production promotion job unused until the exact candidate workflow is reviewed and fixture-tested with its gate closed.

A reviewed promotion should pin the candidate, rollback version, commit, and first attempt. Re-read the active deployment and require the rollback version at 100%. Revalidate both versions' code, runtime, visible binding targets and flags. Use the exact version deployment operation only, then check the candidate serves 100% and booking requests remain disabled. If the write or verification is ambiguous, stop and reconcile through read-only metadata instead of repeating the write.

### Rollback review

Proposed rollback target: `4a996889-13c9-4e63-bf73-c8a963534217`. A subsequent rollback would require separate explicit authorization. Require the exact candidate at 100% before the rollback, confirm the rollback version still matches reviewed metadata and both flags are disabled, then restore the pinned rollback version at 100% and verify the deployment and flags by read-back. An unexpected active deployment, split traffic, wrong flags, or uncertain response blocks further writes. No automatic rollback or retry is part of this review.

### Production promotion verified

[Promotion run 48185164596](https://github.com/zyenhomes/zyenhomes-website/actions/runs/48185164596) succeeded on attempt one. Cloudflare read-back confirmed that `e843554a-3d79-4298-8ddc-bbef21c31c53` serves 100% of production traffic, `GUESTY_WEBHOOKS_ENABLED=true`, and `BOOKING_REQUESTS_ENABLED=false`. Main commit `3b6a2f994be81e8381657b24ab5cdc4d83d9c3aa` closed the promotion gate. Rollback was skipped; the designated version remains `4a996889-13c9-4e63-bf73-c8a963534217`.

### Controlled signed webhook test

[Guesty subscription creation](https://github.com/zyenhomes/zyenhomes-website/actions/runs/41665001125) and [signing-secret installation](https://github.com/zyenhomes/zyenhomes-website/actions/runs/41902067644) previously completed. Confirm the existing subscription still targets `/api/webhooks/guesty/messages` for `reservation.messageSent` before using it. The [archive schema preflight](https://github.com/zyenhomes/zyenhomes-website/actions/runs/42052988709) is historical evidence. Confirm a read-only production archive check is available before sending.

After separate approval, use exactly one outbound message in the controlled Zyen Test inquiry `6b182317349b18b97bf09bb0` at 109 Plater Street, with a unique marker. Let Guesty sign and deliver the event normally. Verify the matching delivery outcome and exactly one corresponding row in `guesty_message_events` using a scoped read-only query. Report the safe event ID, delivery status and row count. A booking confirmation, message to a real guest, subscription change, secret access, manual replay, retry, or rollback is outside this test.
