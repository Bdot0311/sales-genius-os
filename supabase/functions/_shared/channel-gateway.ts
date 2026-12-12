/**
 * Talking to the Channel Gateway (MULTICHANNEL_SPEC.md §1.5, §3.1).
 *
 * Both directions are signed with HMAC-SHA256 over `${timestamp}.${body}`
 * using CHANNEL_GATEWAY_SECRET, held in Supabase secrets and in the gateway's
 * environment. A signature older than five minutes is refused, so a captured
 * request cannot be replayed later. Web Crypto only, so this runs in edge
 * functions, the gateway (Node 22) and the tests.
 */

export const SIGNATURE_HEADER = "x-outreign-signature";
export const TIMESTAMP_HEADER = "x-outreign-timestamp";
export const MAX_SKEW_MS = 5 * 60 * 1000;

function hex(bytes: ArrayBuffer): string {
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

async function hmacHex(secret: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    new Uint8Array(enc.encode(secret)),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  return hex(await crypto.subtle.sign("HMAC", key, new Uint8Array(enc.encode(message))));
}

/** Constant-time compare of two hex strings of any length. */
function sameHex(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function signGatewayBody(secret: string, body: string, timestampMs = Date.now()) {
  if (!secret) throw new Error("CHANNEL_GATEWAY_SECRET is not set");
  const timestamp = String(timestampMs);
  return { timestamp, signature: await hmacHex(secret, `${timestamp}.${body}`) };
}

export type SignatureCheck = { ok: true } | { ok: false; reason: string };

export async function verifyGatewaySignature(
  secret: string,
  body: string,
  timestamp: string | null,
  signature: string | null,
  nowMs = Date.now(),
): Promise<SignatureCheck> {
  if (!secret) return { ok: false, reason: "The gateway secret is not configured" };
  if (!timestamp || !signature) return { ok: false, reason: "Missing signature" };
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(nowMs - ts) > MAX_SKEW_MS) {
    return { ok: false, reason: "Signature expired" };
  }
  const expected = await hmacHex(secret, `${timestamp}.${body}`);
  return sameHex(expected, signature.trim().toLowerCase()) ? { ok: true } : { ok: false, reason: "Bad signature" };
}

export type GatewayResult = { ok: true; data: Record<string, unknown> } | { ok: false; status: number; error: string };

/**
 * POST to a private gateway route. The body may hold a password or a cookie,
 * so nothing here logs it and an error never echoes it back.
 */
/**
 * The env var holding a pool's gateway address: CHANNEL_GATEWAY_URL for the
 * shared pool, CHANNEL_GATEWAY_URL_<POOL> for any other (agency →
 * CHANNEL_GATEWAY_URL_AGENCY). Only a replica of a connection's own pool can
 * lease it, so connect, verification and stop must reach that pool's gateway.
 */
export function gatewayUrlVar(pool: string | null | undefined): string {
  const p = String(pool ?? "shared").trim().toLowerCase();
  if (!p || p === "shared") return "CHANNEL_GATEWAY_URL";
  return `CHANNEL_GATEWAY_URL_${p.replace(/[^a-z0-9]+/g, "_").toUpperCase()}`;
}

export async function callGateway(
  path: string,
  payload: Record<string, unknown>,
  timeoutMs = 25_000,
  pool: string | null = "shared",
): Promise<GatewayResult> {
  const urlVar = gatewayUrlVar(pool);
  const base = (Deno.env.get(urlVar) ?? "").replace(/\/+$/, "");
  const secret = Deno.env.get("CHANNEL_GATEWAY_SECRET") ?? "";
  if (!base && urlVar !== "CHANNEL_GATEWAY_URL") {
    return { ok: false, status: 503, error: "The gateway for this workspace isn't running yet. Try again later." };
  }
  if (!base || !secret) {
    return { ok: false, status: 503, error: "The channel gateway is not set up yet" };
  }
  const body = JSON.stringify(payload);
  const { timestamp, signature } = await signGatewayBody(secret, body);
  try {
    const res = await fetch(`${base}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", [SIGNATURE_HEADER]: signature, [TIMESTAMP_HEADER]: timestamp },
      body,
      signal: AbortSignal.timeout(timeoutMs),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      const message = typeof data?.error === "string" ? data.error.slice(0, 300) : `Gateway answered ${res.status}`;
      return { ok: false, status: res.status >= 500 ? 502 : res.status, error: message };
    }
    return { ok: true, data: (data ?? {}) as Record<string, unknown> };
  } catch {
    return { ok: false, status: 502, error: "The channel gateway did not answer" };
  }
}

// deno-lint-ignore no-explicit-any
type Admin = any;

/** The workspace owner for a signed-in user: their team's owner, else themselves. */
export async function workspaceOwnerFor(admin: Admin, userId: string): Promise<string> {
  const { data } = await admin
    .from("team_members")
    .select("team_owner_id")
    .eq("member_user_id", userId)
    .eq("status", "active")
    .order("created_at", { ascending: true })
    .limit(1)
    .maybeSingle();
  return (data?.team_owner_id as string | undefined) ?? userId;
}

/** Columns of channel_connections that are safe to show in the app. */
export const CONNECTION_PUBLIC_COLUMNS = [
  "id", "channel", "provider", "display_name", "external_account_id", "status", "status_detail",
  "verification_kind", "verification_expires_at", "qr_payload", "qr_expires_at", "sign_in_method",
  "timezone", "working_hours", "daily_limits", "counters_date", "counters", "weekly_invites",
  "warmup_started_at", "proxy_source", "risk_accepted_at", "last_heartbeat_at", "created_at", "updated_at",
].join(",");
