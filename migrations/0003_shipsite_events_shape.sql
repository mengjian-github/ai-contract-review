-- Reshape shipsite_events to the contract shape (id TEXT, name, path, props JSON
-- text, occurred_at ISO, sid). The original version of this migration converted
-- the old aggregate table (type, day, n) row by row into contract rows; that
-- already ran on the remote preview and production databases and kept their
-- rows. On a fresh database the old table never existed, so this migration now
-- just creates the contract-shaped table, empty.
CREATE TABLE IF NOT EXISTS shipsite_events (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT,
  props TEXT,
  occurred_at TEXT NOT NULL,
  sid TEXT
);
