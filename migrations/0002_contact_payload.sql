-- The contact record the owner's inbox tooling reads: shipsite_contact_messages
-- keys each message with an id, the page it was sent from and the payload JSON.
ALTER TABLE contact_messages RENAME TO contact_messages_old;
CREATE TABLE IF NOT EXISTS shipsite_contact_messages (
  id TEXT PRIMARY KEY,
  path TEXT NOT NULL,
  payload TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_contact_created ON shipsite_contact_messages (created_at);
INSERT OR IGNORE INTO shipsite_contact_messages (id, path, payload, created_at)
  SELECT 'msg_legacy_' || CAST(id AS TEXT), '/contact/',
         json_object('email', email, 'message', message), created_at
  FROM contact_messages_old;
DROP TABLE contact_messages_old;
