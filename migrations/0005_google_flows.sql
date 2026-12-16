CREATE TABLE IF NOT EXISTS shipsite_users (
 id TEXT PRIMARY KEY, google_sub TEXT UNIQUE NOT NULL, email TEXT NOT NULL,
 name TEXT, picture TEXT, created_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS shipsite_sessions (
 token TEXT PRIMARY KEY, user_id TEXT NOT NULL REFERENCES shipsite_users(id),
 expires_at TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS session_expiry ON shipsite_sessions(expires_at);
CREATE TABLE IF NOT EXISTS google_flows (
 id TEXT PRIMARY KEY, verifier TEXT NOT NULL, nonce TEXT NOT NULL,
 page TEXT NOT NULL, expires INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS google_expiry ON google_flows(expires);
