// channel-whatsapp-cloud-webhook: Meta calls this for a WhatsApp Cloud API
// account (MULTICHANNEL_SPEC.md D5, phase 3).
//
//   GET   Meta's subscribe check: hub.verify_token must match the token
//         generated for this connection; the answer is hub.challenge.
//   POST  messages and read receipts. X-Hub-Signature-256 must be the
//         HMAC-SHA256 of the raw body with this connection's own app secret.
//
// Each account has its own URL (?c=<connection id>), and its secrets are
// opened only for that one row, so one workspace's Meta app can never post
// into another workspace's account. Verified events go to
// channel-events-ingest, signed like the gateway's, so replies stop
// sequences and reach the inbox exactly as WhatsApp Web replies do.
// Nothing here sends anything.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@^2.76.1";
import { keyringFrom, openWithRing, rowToSealed } from "../_shared/channel-crypto.ts";
import { SIGNATURE_HEADER, signGatewayBody, TIMESTAMP_HEADER } from "../_shared/channel-gateway.ts";
import { cloudWebhookEvents, constantTimeEqual, parseCloudSession, verifyMetaSignature } from "../_shared/whatsapp-cloud.ts";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const text = (body: string, status = 200) => new Response(body, { status, headers: { "Content-Type": "text/plain" } });

serve(async (req) => {
  const url = new URL(req.url);
  const connectionId = url.searchParams.get("c") ?? "";
  if (!UUID.test(connectionId)) return text("Unknown account", 404);
  if (req.method !== "GET" && req.method !== "POST") return text("Method not allowed", 405);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  const { data: conn } = await admin.from("channel_connections")
    .select("id, provider, status").eq("id", connectionId).maybeSingle();
  if (!conn || conn.provider !== "whatsapp_cloud" || conn.status === "disconnected") return text("Unknown account", 404);

  let ring;
  try {
    ring = keyringFrom((name) => Deno.env.get(name));
  } catch {
    ring = null;
  }
  if (!ring) return text("Not configured", 503);
  const { data: row } = await admin.from("channel_sessions")
    .select("key_version, wrapped_dek, ciphertext, iv, auth_tag").eq("connection_id", connectionId).maybeSingle();
  if (!row) return text("Unknown account", 404);
  let session;
  try {
    session = parseCloudSession(await openWithRing(rowToSealed(row), ring, connectionId));
  } catch {
    session = null;
  }
  if (!session) return text("Unknown account", 404);

  if (req.method === "GET") {
    const mode = url.searchParams.get("hub.mode");
    const token = url.searchParams.get("hub.verify_token") ?? "";
    const challenge = url.searchParams.get("hub.challenge") ?? "";
    if (mode === "subscribe" && constantTimeEqual(token, session.verify_token) && challenge.length <= 200) {
      return text(challenge);
    }
    return text("Forbidden", 403);
  }

  const raw = await req.text();
  if (raw.length > 1_000_000) return text("Too large", 413);
  if (!(await verifyMetaSignature(session.app_secret, raw, req.headers.get("x-hub-signature-256")))) {
    return text("Bad signature", 401);
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return text("Body is not JSON", 400);
  }
  const events = cloudWebhookEvents(connectionId, session.phone_number_id, payload);
  if (!events.length) return text("ok");

  const body = JSON.stringify({ events: events.slice(0, 100) });
  const secret = Deno.env.get("CHANNEL_GATEWAY_SECRET") ?? "";
  if (!secret) return text("Not configured", 503);
  const { timestamp, signature } = await signGatewayBody(secret, body);
  try {
    const res = await fetch(`${Deno.env.get("SUPABASE_URL")}/functions/v1/channel-events-ingest`, {
      method: "POST",
      headers: { "Content-Type": "application/json", [SIGNATURE_HEADER]: signature, [TIMESTAMP_HEADER]: timestamp },
      body,
      signal: AbortSignal.timeout(25_000),
    });
    // A 500 from ingest means "retry": Meta retries a non-200 for a while.
    if (!res.ok) {
      console.error("[channel-whatsapp-cloud-webhook] ingest status", res.status);
      return text("Retry", 502);
    }
  } catch (e) {
    console.error("[channel-whatsapp-cloud-webhook] ingest unreachable", e instanceof Error ? e.name : "unknown");
    return text("Retry", 502);
  }
  return text("ok");
});
