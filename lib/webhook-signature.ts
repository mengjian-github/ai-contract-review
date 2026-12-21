// Webhook signature verification. The signature is checked before anything else,
// so a notification whose signature does not match is refused (400) instead of
// answered with a server error that would tell the provider to retry. A valid
// signature proves the account only — never this project, never this order.
// Nothing here stores a secret; the secret is read from the environment at the
// call site in backend/api.mjs.
import { createHmac, timingSafeEqual } from "node:crypto";

const STRIPE_TOLERANCE_SECONDS = 5 * 60;
const WAFFO_MAX_BODY_BYTES = 200 * 1024;

function constantTimeEqual(expected, actual) {
  if (typeof expected !== "string" || typeof actual !== "string") return false;
  const a = Buffer.from(expected, "utf8");
  const b = Buffer.from(actual, "utf8");
  if (a.length !== b.length || a.length === 0) return false;
  return timingSafeEqual(a, b);
}

function stripeTimestampMs(timestamp) {
  const value = typeof timestamp === "string" ? Number.parseInt(timestamp, 10) : NaN;
  if (!Number.isInteger(value)) return Number.NaN;
  return value * 1000;
}

// Stripe: HMAC-SHA256 over "<timestamp>.<raw body>" with the endpoint secret.
export function verifyStripeWebhookSignature({ raw, signatureHeader, secret }) {
  if (!secret || typeof secret !== "string" || secret.trim() === "") {
    return { ok: false, code: "missing_webhook_secret" };
  }
  if (!signatureHeader || typeof signatureHeader !== "string") {
    return { ok: false, code: "missing_webhook_signature" };
  }
  let timestamp;
  const provided = new Set();
  for (const part of signatureHeader.split(",")) {
    const index = part.indexOf("=");
    if (index < 1) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key === "t") timestamp = value;
    else if (key === "v1" && value) provided.add(value);
  }
  const at = stripeTimestampMs(timestamp);
  if (!Number.isInteger(at)) return { ok: false, code: "missing_webhook_signature" };
  if (Math.abs(Date.now() - at) > STRIPE_TOLERANCE_SECONDS * 1000) {
    return { ok: false, code: "webhook_signature_out_of_window" };
  }
  const expected = createHmac("sha256", secret).update(`${timestamp}.${raw}`).digest("hex");
  for (const candidate of provided) {
    if (constantTimeEqual(expected, candidate)) return { ok: true };
  }
  return { ok: false, code: "invalid_webhook_signature" };
}

// Waffo: the header is the hex HMAC-SHA256 of the raw body with the store key.
export function verifyWaffoWebhookSignature({ raw, signatureHeader, key }) {
  if (!key || typeof key !== "string" || key.trim() === "") {
    return { ok: false, code: "missing_webhook_secret" };
  }
  if (!signatureHeader || typeof signatureHeader !== "string") {
    return { ok: false, code: "missing_webhook_signature" };
  }
  if (Buffer.byteLength(raw, "utf8") > WAFFO_MAX_BODY_BYTES) {
    return { ok: false, code: "invalid_webhook_signature" };
  }
  const expected = createHmac("sha256", key).update(raw).digest("hex");
  const provided = signatureHeader.trim().toLowerCase();
  if (constantTimeEqual(expected, provided)) return { ok: true };
  return { ok: false, code: "invalid_webhook_signature" };
}

export function rawBodyText(body) {
  if (typeof body === "string") return body;
  if (body instanceof Uint8Array) return Buffer.from(body).toString("utf8");
  return JSON.stringify(body ?? {});
}
