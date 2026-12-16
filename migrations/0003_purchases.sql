-- AI Contract Review: purchases and entitlements granted by verified Stripe
-- webhooks. No contract text or review results are ever stored.
CREATE TABLE IF NOT EXISTS shipsite_purchases (
  id TEXT PRIMARY KEY,
  stripe_customer_id TEXT,
  stripe_subscription_id TEXT,
  tier_id TEXT NOT NULL,
  amount_usd REAL,
  status TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'webhook',
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_purchases_customer ON shipsite_purchases (stripe_customer_id);
-- Deep-read ledger per paid customer: the contract's monthly read allowance.
CREATE TABLE IF NOT EXISTS shipsite_read_ledger (
  id TEXT PRIMARY KEY,
  stripe_customer_id TEXT NOT NULL,
  month TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%SZ','now'))
);
CREATE INDEX IF NOT EXISTS idx_read_ledger_customer_month ON shipsite_read_ledger (stripe_customer_id, month);
