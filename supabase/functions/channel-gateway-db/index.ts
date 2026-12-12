// channel-gateway-db: the Channel Gateway's only way into the database.
//
// The gateway runs on Railway without the service role key (the backend is
// hosted by Lovable Cloud, which does not hand that key out). Instead every
// read and write it needs is one named operation here, signed with
// CHANNEL_GATEWAY_SECRET exactly like channel-events-ingest: HMAC-SHA256 over
// `${timestamp}.${body}`, refused after five minutes.
//
// The operations are the gateway's fixed list (lease, claim, session and proxy
// rows, a send's target). Nothing else can be asked for. Session and proxy
// rows stay sealed: the gateway seals and opens them with CHANNEL_KEK, so this
// function never sees a WhatsApp session or a proxy password in clear text.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@^2.76.1";
import { SIGNATURE_HEADER, TIMESTAMP_HEADER, verifyGatewaySignature } from "../_shared/channel-gateway.ts";
import { GATEWAY_DB_OPS, parseGatewayDbRequest, type GatewayDbRequest } from "../_shared/channel-gateway-db.ts";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = any;

const SEALED = "key_version, wrapped_dek, ciphertext, iv, auth_tag";
const CONNECTION_COLUMNS =
  "id, user_id, channel, provider, status, sign_in_method, external_account_id, display_name, proxy_id, timezone, worker_id";

async function rpc(admin: Admin, fn: string, args: Record<string, unknown>) {
  const { data, error } = await admin.rpc(fn, args);
  if (error) throw new Error(`${fn}: ${error.message}`);
  return data;
}

async function run(admin: Admin, req: GatewayDbRequest): Promise<unknown> {
  const a = req.args;
  const worker = a.worker_id;
  switch (req.op) {
    case "lease":
      return await rpc(admin, "lease_channel_connections", {
        p_worker_id: worker, p_pool: a.pool, p_channel: a.channel, p_max: a.max,
        p_ttl_seconds: a.ttl_seconds, p_connection_id: a.connection_id ?? null,
      }) ?? [];
    case "release":
      await rpc(admin, "release_channel_connection", { p_connection_id: a.connection_id, p_worker_id: worker });
      return null;
    case "claim_for":
      return await rpc(admin, "claim_channel_actions_for_connections", {
        p_worker_id: worker, p_connection_ids: a.connection_ids, p_limit: (a.connection_ids as string[]).length,
      }) ?? [];
    case "release_action":
      return (await rpc(admin, "release_channel_action", { p_action_id: a.action_id, p_worker_id: worker })) === true;
    case "still_sendable":
      return await rpc(admin, "channel_action_still_sendable", { p_action_id: a.action_id, p_worker_id: worker });
    case "skip": {
      const { error } = await admin.from("channel_actions")
        .update({ status: "skipped", completed_at: new Date().toISOString(), error_message: String(a.reason).slice(0, 300) })
        .eq("id", a.action_id).eq("claimed_by", worker).in("status", ["claimed", "sending"]);
      if (error) throw new Error(`skip: ${error.message}`);
      return null;
    }
    case "load_session": {
      const { data, error } = await admin.from("channel_sessions").select(SEALED)
        .eq("connection_id", a.connection_id).maybeSingle();
      if (error) throw new Error(`session read: ${error.message}`);
      return data ?? null;
    }
    case "save_session": {
      // Disconnect deletes the session; a late flush must not write it back.
      const { data: conn } = await admin.from("channel_connections").select("status")
        .eq("id", a.connection_id).maybeSingle();
      if (!conn || conn.status === "disconnected") return false;
      const sealed = a.sealed as Record<string, unknown>;
      const { error } = await admin.from("channel_sessions").upsert({
        connection_id: a.connection_id,
        key_version: sealed.key_version, wrapped_dek: sealed.wrapped_dek,
        ciphertext: sealed.ciphertext, iv: sealed.iv, auth_tag: sealed.auth_tag,
        updated_at: new Date().toISOString(),
      });
      if (error) throw new Error(`session write: ${error.message}`);
      return true;
    }
    case "load_proxy": {
      const { data, error } = await admin.from("channel_proxies").select(SEALED).eq("id", a.proxy_id).maybeSingle();
      if (error) throw new Error(`proxy read: ${error.message}`);
      return data ?? null;
    }
    case "connection": {
      const { data } = await admin.from("channel_connections").select(CONNECTION_COLUMNS)
        .eq("id", a.connection_id).maybeSingle();
      return data ?? null;
    }
    case "target": {
      const [{ data: identity }, { data: lead }] = await Promise.all([
        admin.from("lead_channel_identities").select("external_id, linkedin_slug")
          .eq("user_id", a.user_id).eq("lead_id", a.lead_id).eq("channel", a.channel)
          .order("created_at", { ascending: true }).limit(1).maybeSingle(),
        admin.from("leads").select("contact_phone, country, linkedin_url, contact_name")
          .eq("id", a.lead_id).eq("user_id", a.user_id).maybeSingle(),
      ]);
      return { identity: identity ?? null, lead: lead ?? null };
    }
  }
}

serve(async (req) => {
  if (req.method !== "POST") return json({ error: "POST only" }, 405);
  const body = await req.text();
  const check = await verifyGatewaySignature(
    Deno.env.get("CHANNEL_GATEWAY_SECRET") ?? "",
    body,
    req.headers.get(TIMESTAMP_HEADER),
    req.headers.get(SIGNATURE_HEADER),
  );
  if (!check.ok) return json({ error: check.reason }, 401);

  let payload: unknown;
  try {
    payload = JSON.parse(body);
  } catch {
    return json({ error: "Body is not JSON" }, 400);
  }
  const parsed = parseGatewayDbRequest(payload);
  if (!parsed.ok) return json({ error: parsed.error, ops: GATEWAY_DB_OPS }, 400);

  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  try {
    return json({ data: await run(admin, parsed.request) });
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    console.error("channel-gateway-db", parsed.request.op, message);
    return json({ error: message }, 500);
  }
});
