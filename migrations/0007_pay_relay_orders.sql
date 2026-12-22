-- AI Contract Review: durable orders and fulfillment state for the payments
-- relay (POST /api/pay/relay), the direct provider callback and the offline
-- harness. Nothing here stores a contract, a review or any buyer secret.
--
-- shipsite_orders is the durable order: created before checkout redirects,
-- verified against the provider response and the relay, and the only thing a
-- fulfillment may reference.
CREATE TABLE IF NOT EXISTS shipsite_orders (
  order_id              TEXT PRIMARY KEY,      -- our own opaque order, never the provider's
  project_id            TEXT NOT NULL,         -- must equal the Worker's SHIPSITE_PROJECT_ID
  plan_id               TEXT NOT NULL,         -- tier id from the approved pricing contract
  mode                  TEXT NOT NULL CHECK (mode IN ('test','live')),
  provider              TEXT NOT NULL,
  currency              TEXT NOT NULL,
  amount_minor          INTEGER NOT NULL,
  period                TEXT NOT NULL,         -- subscription | one_time
  price_kind            TEXT NOT NULL,         -- subscription | payment_intent
  purchaser_digest      TEXT NOT NULL,         -- SHA-256 of the buyer's id, never the id
  status                TEXT NOT NULL,         -- created | redirecting | open | fulfilled | refunded | canceled
  provider_checkout_id  TEXT,                  -- the hosted checkout we asked the provider for
  provider_price_id     TEXT,
  session_id            TEXT,                  -- the visitor's own session (buyer session stays across return)
  provider_order_id     TEXT,                  -- the event's provider order (idempotency key)
  refunded_minor        INTEGER NOT NULL DEFAULT 0,
  created_at            TEXT NOT NULL,
  updated_at            TEXT NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_shipsite_orders_provider_order
  ON shipsite_orders (project_id, provider_order_id);

-- Fulfillment, once, across the direct callback and the relay. The unique
-- key is the provider order plus the event kind, so a retry of the same
-- notification (and a relay that carries the same event) cannot apply twice.
CREATE TABLE IF NOT EXISTS shipsite_applied_events (
  event_key     TEXT PRIMARY KEY,   -- "<project>:<provider>:<order>:<kind>:<refund id>"
  event_id      TEXT,
  plan_id       TEXT NOT NULL,
  order_id      TEXT NOT NULL,
  amount_minor  INTEGER NOT NULL,
  applied_at    TEXT NOT NULL
);

-- The entitlements a payment creates (one row per plan per purchaser).
CREATE TABLE IF NOT EXISTS shipsite_orders_plans (
  purchaser_digest TEXT NOT NULL,
  plan_id          TEXT NOT NULL,
  entitlement      TEXT NOT NULL,   -- e.g. "deep_reviews=10;per_billing_month=1"
  granted_by       TEXT NOT NULL,   -- the fulfillment that granted it (event key)
  order_id         TEXT,
  period_end       TEXT,
  status           TEXT NOT NULL DEFAULT 'active',
  created_at       TEXT NOT NULL,
  updated_at       TEXT NOT NULL,
  PRIMARY KEY (purchaser_digest, plan_id)
);

-- Every notification the relay accepts is recorded once here, whether or not
-- it granted anything (a probe never writes here; it has no project, no
-- order and no buyer). A replay is recognised by this key before any lookup.
CREATE TABLE IF NOT EXISTS shipsite_pay_notifications (
  digest          TEXT PRIMARY KEY,  -- SHA-256 of "<provider>|<project>|<mode>|<order>|<kind>|<refund>"
  provider        TEXT NOT NULL,
  project_id      TEXT NOT NULL,
  mode            TEXT NOT NULL,
  provider_order_id TEXT NOT NULL,
  kind            TEXT NOT NULL,
  plan_id         TEXT,
  amount_minor    INTEGER,
  received_at     TEXT NOT NULL
);

-- Refunds are deduplicated by the provider's refund id, independently of the
-- event id, so a refund notification delivered twice refunds once.
CREATE TABLE IF NOT EXISTS shipsite_refund_dedupe (
  refund_id  TEXT PRIMARY KEY,
  order_id   TEXT NOT NULL,
  applied_at TEXT NOT NULL
);

-- The project metadata stamped on every checkout, subscription and
-- PaymentIntent this site creates. The relay refuses a notification whose
-- stamp is not this site's.
CREATE TABLE IF NOT EXISTS shipsite_checkout_metadata (
  order_id     TEXT PRIMARY KEY,
  project_id   TEXT NOT NULL,
  checkout_id  TEXT,
  provider     TEXT NOT NULL,
  created_at   TEXT NOT NULL
);
