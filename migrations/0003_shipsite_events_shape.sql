-- Reshape shipsite_events to the contract shape (id TEXT, name, path, props JSON
-- text, occurred_at ISO, sid), keeping the rows already there: each old
-- aggregate counter (type, day, n) becomes one contract-shaped row at that day.
CREATE TABLE shipsite_events_v2 (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  path TEXT,
  props TEXT,
  occurred_at TEXT NOT NULL,
  sid TEXT
);
INSERT INTO shipsite_events_v2 (id, name, path, props, occurred_at, sid)
  SELECT 'evs_' || lower(hex(randomblob(16))), type, NULL, NULL, day || 'T00:00:00.000Z', NULL
  FROM shipsite_events;
DROP TABLE shipsite_events;
ALTER TABLE shipsite_events_v2 RENAME TO shipsite_events;
