-- Entitlement rows: one per (purchaser, plan), granted and revoked only by
-- the verified payment paths (direct webhook or signed relay). No browser
-- writes here; restore reads this plus the durable orders table.
CREATE TABLE IF NOT EXISTS shipsite_plan_grants (
  purchaser_digest TEXT NOT NULL,
  plan_id TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'active',
  granted_at TEXT NOT NULL,
  revoked_at TEXT,
  period_end TEXT,
  order_id TEXT,
  note TEXT,
  PRIMARY KEY (purchaser_digest, plan_id)
);

CREATE INDEX IF NOT EXISTS idx_shipsite_plan_grants_plan ON shipsite_plan_grants (plan_id, status);
