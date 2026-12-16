-- Google sign-in accounts and sessions, plus aggregate conversion events.
CREATE TABLE IF NOT EXISTS shipsite_users (
  id TEXT PRIMARY KEY,
  google_sub TEXT UNIQUE NOT NULL,
  email TEXT NOT NULL,
  name TEXT,
  picture TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS shipsite_sessions (
  token TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES shipsite_users(id),
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_sessions_user ON shipsite_sessions (user_id);
-- Purchases gain the checkout email, so the billing portal can find the
-- Stripe customer of the signed-in account.
ALTER TABLE shipsite_purchases ADD COLUMN customer_email TEXT;
-- Aggregate event counters (visits, tool runs, results): day = UTC date.
CREATE TABLE IF NOT EXISTS shipsite_events (
  type TEXT NOT NULL,
  day TEXT NOT NULL,
  n INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (type, day)
);
