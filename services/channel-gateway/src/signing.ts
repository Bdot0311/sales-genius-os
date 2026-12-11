import { createHmac, timingSafeEqual } from "node:crypto";

/**
 * Same scheme as supabase/functions/_shared/channel-gateway.ts: HMAC-SHA256
 * hex over `${timestamp}.${body}`, refused after five minutes.
 */
export const SIGNATURE_HEADER = "x-outreign-signature";
export const TIMESTAMP_HEADER = "x-outreign-timestamp";
export const MAX_SKEW_MS = 5 * 60 * 1000;

export function sign(secret: string, body: string, timestampMs = Date.now()) {
  const timestamp = String(timestampMs);
  const signature = createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex");
  return { timestamp, signature };
}

export function verify(secret: string, body: string, timestamp: string | undefined, signature: string | undefined, nowMs = Date.now()): boolean {
  if (!secret || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowMs - ts) > MAX_SKEW_MS) return false;
  const expected = Buffer.from(createHmac("sha256", secret).update(`${timestamp}.${body}`).digest("hex"));
  const given = Buffer.from(signature.trim().toLowerCase());
  return expected.length === given.length && timingSafeEqual(expected, given);
}
