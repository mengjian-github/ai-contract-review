-- Rebuild shipsite_sessions to the standard Shipsite session shape the auth
-- module writes (id, token_hash, user_sub, user_email, expires_at) while the
-- legacy columns (token, user_id, created_at) stay, so rows written by the
-- old Google flow keep working. Legacy rows keep their token; new rows carry
-- token_hash = lower-case hex SHA-256 of the shipsite_session cookie token.
CREATE TABLE IF NOT EXISTS shipsite_sessions_rebuilt (
  id TEXT PRIMARY KEY,
  token_hash TEXT UNIQUE,
  user_sub TEXT,
  user_email TEXT,
  expires_at TEXT NOT NULL,
  token TEXT UNIQUE,
  user_id TEXT,
  created_at TEXT
);
INSERT INTO shipsite_sessions_rebuilt (id, token_hash, user_sub, user_email, expires_at, token, user_id, created_at)
SELECT hex(randomblob(16)), NULL, NULL, NULL, expires_at, token, user_id, created_at
FROM shipsite_sessions;
DROP TABLE shipsite_sessions;
ALTER TABLE shipsite_sessions_rebuilt RENAME TO shipsite_sessions;
CREATE INDEX IF NOT EXISTS session_expiry ON shipsite_sessions(expires_at);
