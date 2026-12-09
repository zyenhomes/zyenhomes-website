# Guesty messaging subscription activation plan

- Existing endpoint: `ep_3LbQr13E2fKSxBugKJSxLq7Yb7p` → `https://zyenhomes-booking-api.brendan-nguyen-90f.workers.dev/api/webhooks/guesty/messages`.
- Subscribed events: `reservation.messageReceived`, `reservation.messageSent`.
- The production receiver is enabled, but the Guesty endpoint is disabled. Booking requests remain disabled. See [the rollout review](guesty-webhook-enabled-rollout-gates.md) for version evidence and blockers.

Review [replacement and rollback](guesty-webhook-replacement-and-rollback.md) before any activation decision. Guesty has given conflicting guidance on in-place reactivation and replacement.

## Controlled outbound test

1. Resolve the supported cutover and replay behavior first. After separately authorized activation, verify that the intended subscription is enabled and points to the reviewed receiver.
2. Check that the reviewed Worker serves 100% of traffic with the receiver enabled and booking requests disabled. Confirm a read-only query against the Worker-bound archive is available.
3. When the send is authorized, use the existing 109 Plater Zyen Test inquiry `6b182317349b18b97bf09bb0`. Pick a unique marker and confirm its scoped archive count is zero before sending one outbound test message. Record the send time and event ID from the matching Guesty delivery, with no guest message content in the review.
4. Use a read-only query scoped to the reservation, event type, send time, and marker. Substitute only the reviewed UTC timestamp and marker. Compare the returned identifiers to the matching delivery and require exactly one row.

```sql
SELECT svix_id, guesty_event_id, received_at
FROM guesty_message_events
WHERE reservation_id = '6b182317349b18b97bf09bb0'
  AND event_type = 'reservation.messageSent'
  AND datetime(received_at) >= datetime('<send-time-utc>')
  AND instr(payload_json, '<unique-test-marker>') > 0
LIMIT 2
```

An absent or ambiguous delivery or archive row calls for reconciliation without a second send. Replay, additional event types, and booking activation are separate decisions.
