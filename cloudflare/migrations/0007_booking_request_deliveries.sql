-- PREPARATION ONLY: apply separately before enabling public booking requests.
-- Work items contain references only. This migration creates no senders or triggers.
CREATE TABLE IF NOT EXISTS booking_request_deliveries (
  request_id TEXT NOT NULL REFERENCES booking_requests(request_id),
  channel TEXT NOT NULL CHECK (channel IN ('guesty_inquiry','staff_email')),
  status TEXT NOT NULL CHECK (status IN ('waiting_for_inquiry','pending','processing','succeeded','failed','manual_review')),
  external_reference TEXT,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (request_id, channel)
);
CREATE INDEX IF NOT EXISTS idx_booking_request_deliveries_status
  ON booking_request_deliveries(channel, status, created_at);
