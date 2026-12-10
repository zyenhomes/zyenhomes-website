-- PREPARATION ONLY: requires separate approval to apply in production.
-- Retain claims for manual reconciliation if external or storage results are uncertain.
CREATE TABLE IF NOT EXISTS booking_request_quote_claims (
  request_key TEXT NOT NULL PRIMARY KEY,
  payload_fingerprint TEXT NOT NULL,
  request_id TEXT NOT NULL UNIQUE,
  claimed_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
