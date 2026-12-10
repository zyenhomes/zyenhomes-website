-- PREPARATION ONLY: apply separately before enabling public booking requests.
-- Earlier website requests may lack this evidence and must be reviewed manually.
ALTER TABLE booking_requests ADD COLUMN guesty_quote_rate_plan_id TEXT;
ALTER TABLE booking_requests ADD COLUMN guesty_quote_expires_at TEXT;
