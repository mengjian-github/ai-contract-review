-- AI Contract Review: checkout orders created before the Stripe Checkout
-- session redirects the buyer to the provider. One row per checkout, bound to
-- the buyer (signed-in user or guest session digest), the project, the tier,
-- the period, the approved amount and currency in this site's test store.
CREATE TABLE IF NOT EXISTS shipsite_checkouts (
  id TEXT PRIMARY KEY,             -- this site's opaque order id
  provider TEXT NOT NULL,          -- the payment platform (stripe)
  provider_session TEXT NOT NULL,  -- the provider's checkout session id
  user_id TEXT,                    -- signed-in buyer, null for a guest
  guest TEXT,                      -- digest of the guest's __Host-session cookie
  project TEXT NOT NULL,
  tier TEXT NOT NULL,              -- tier id from the pricing contract
  period TEXT NOT NULL,            -- 'month' | 'year' | 'once'
  amount_usd INTEGER NOT NULL,     -- approved amount in cents, from the catalog
  currency TEXT NOT NULL,
  price_id TEXT,                   -- the provider price this order charges
  status TEXT NOT NULL,            -- 'pending' | 'paid' | 'refunded' | 'failed'
  return_path TEXT NOT NULL,       -- the page the buyer returns to
  created_at TEXT NOT NULL,
  completed_at TEXT
);
CREATE INDEX IF NOT EXISTS checkouts_provider ON shipsite_checkouts (provider, provider_session);
CREATE INDEX IF NOT EXISTS checkouts_status ON shipsite_checkouts (status);

-- One row per paid entitlement, granted only by the verified webhook or the
-- bounded server-side checkout return (idempotent upsert keyed on the order).
CREATE TABLE IF NOT EXISTS shipsite_entitlements (
  order_id TEXT PRIMARY KEY,       -- this site's order id (idempotency key)
  provider TEXT NOT NULL,
  provider_order TEXT NOT NULL,    -- provider session / order id (event dedupe)
  user_id TEXT,
  guest TEXT,
  project TEXT NOT NULL,
  tier TEXT NOT NULL,
  period TEXT NOT NULL,
  amount_usd INTEGER NOT NULL,
  currency TEXT NOT NULL,
  status TEXT NOT NULL,            -- 'active' | 'refunded'
  event_kind TEXT NOT NULL,        -- 'webhook' | 'checkout_return'
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS entitlements_user ON shipsite_entitlements (user_id);
CREATE INDEX IF NOT EXISTS entitlements_order ON shipsite_entitlements (provider_order);

-- Provider webhook deliveries, deduplicated by provider order and event kind
-- (retries and duplicate callbacks are acknowledged without a second grant),
-- and refunds additionally by refund id.
CREATE TABLE IF NOT EXISTS shipsite_pay_events (
  provider_order TEXT NOT NULL,
  event_kind TEXT NOT NULL,        -- 'checkout_completed' | 'refund' | ...
  dedupe_key TEXT NOT NULL,        -- refund id, else provider_order+kind
  event_id TEXT,
  payload TEXT,
  received_at TEXT NOT NULL,
  PRIMARY KEY (dedupe_key, event_kind)
);
