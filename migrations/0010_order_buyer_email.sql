-- AI Contract Review: record the verified buyer email on each durable order,
-- taken from the provider's own re-fetched checkout session at fulfillment —
-- never from the browser. It lets a signed-in buyer restore a purchase from
-- another device (POST /api/pay/restore) by matching their verified session
-- email server-side. Backfill for existing rows is unnecessary: they were
-- granted under their own purchaser digest.
ALTER TABLE shipsite_orders ADD COLUMN buyer_email TEXT;
