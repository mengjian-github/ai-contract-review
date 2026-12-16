-- Google sign-in: visitors and their browser sessions. Only the Google
-- identity fields and session rows are stored — never contract text or
-- review results.
CREATE TABLE IF NOT EXISTS shipsite_users (
  id TEXT PRIMARY KEY,
  google_sub TEXT NOT NULL UNIQUE,
  email TEXT NOT NULL,
  name TEXT,
  picture TEXT,
  created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS shipsite_sessions (
  id TEXT PRIMARY KEY,
  user_id TEXT NOT NULL REFERENCES shipsite_users(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL,
  expires_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_shipsite_sessions_user ON shipsite_sessions(user_id);
CREATE INDEX IF NOT EXISTS idx_shipsite_sessions_expiry ON shipsite_sessions(expires_at);
