// channel-connect: the owner's controls for WhatsApp and LinkedIn accounts
// (MULTICHANNEL_SPEC.md §3.1, decisions D1-D4).
//
// start                 plan limit first (D4), LinkedIn risk acknowledgment
//                       (D3), BYOP proxy sealed with AES-256-GCM (D2) or a
//                       managed proxy (the $9 add-on, charged before the
//                       row exists), the row, then the gateway's /connect route.
// submit_verification   the PIN LinkedIn asked for, passed straight on.
// pause / resume        stop or restart sending on one account.
// disconnect            stop the session and free the plan slot.
// set_limits            daily caps (clamped to the hard maximums) and hours.
// set_consent           record WhatsApp consent for a lead (D1, manual_approval).
// cloud_webhook         a WhatsApp Cloud API account's webhook URL and verify token.
// cloud_update          a new access token, app secret or template for one.
//
// WhatsApp Cloud API (sign_in_method cloud_api, D5): the customer's own Meta
// phone number ID, permanent access token and app secret. They are checked
// against Meta once, sealed into channel_sessions, and the account is active
// at once; the gateway sends with them and the webhook receives with them.
//
// A LinkedIn password exists only in this request and the gateway call. It is
// never stored, never logged and never echoed in an error. A pasted li_at
// cookie is sealed into channel_sessions before the gateway sees it.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@^2.76.1";
import { z } from "npm:zod@3.23.8";
import { effectivePlan } from "../_shared/paid-access.ts";
import { channelConnectionLimit } from "../_shared/plan-limits.ts";
import { clampDailyLimits } from "../_shared/channel-limits.ts";
import { decodeKek, keyringFrom, openWithRing, rowToSealed, seal, sealedToRow } from "../_shared/channel-crypto.ts";
import {
  GRAPH_BASE,
  newVerifyToken,
  normalizeTemplate,
  parseCloudSession,
  validPhoneNumberId,
  webhookUrl,
  type CloudSession,
} from "../_shared/whatsapp-cloud.ts";
import { CONNECTION_PUBLIC_COLUMNS, callGateway, workspaceOwnerFor } from "../_shared/channel-gateway.ts";
import { isManagedProxyCountry } from "../_shared/managed-proxy.ts";
import {
  acquireManagedProxy,
  managedProxyConfigured,
  releaseManagedProxiesFor,
  releaseManagedProxy,
  syncManagedProxyBilling,
} from "../_shared/managed-proxy-service.ts";
import {
  failedStartStatus,
  gatewayDetailHuman,
  resumeStatusAfterPause,
  RISK_TERMS_VERSION,
  statusSentence,
  type ConnectionStatus,
} from "../_shared/channel-steps.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const Hours = z.object({
  start: z.string().regex(/^\d{2}:\d{2}$/),
  end: z.string().regex(/^\d{2}:\d{2}$/),
  days: z.array(z.number().int().min(0).max(6)).min(1).max(7),
});

const Proxy = z.object({
  protocol: z.enum(["http", "https", "socks5"]),
  host: z.string().min(1).max(253),
  port: z.number().int().min(1).max(65535),
  username: z.string().max(200).optional(),
  password: z.string().max(500).optional(),
  country_code: z.string().regex(/^[A-Za-z]{2}$/),
  label: z.string().max(80).optional(),
});

const Body = z.discriminatedUnion("action", [
  z.object({
    action: z.literal("start"),
    channel: z.enum(["whatsapp", "linkedin"]),
    sign_in_method: z.enum(["qr", "pairing_code", "credentials", "li_at", "cloud_api"]),
    display_name: z.string().max(120).optional(),
    phone_number: z.string().max(40).optional(),           // pairing code only
    email: z.string().email().max(320).optional(),         // LinkedIn credentials
    password: z.string().min(1).max(500).optional(),       // LinkedIn credentials, never stored
    li_at: z.string().min(20).max(4000).optional(),        // LinkedIn cookie fallback
    cloud: z.object({                                      // WhatsApp Cloud API, sealed
      phone_number_id: z.string().max(40),
      access_token: z.string().min(20).max(2000),
      app_secret: z.string().min(16).max(200),
      template_name: z.string().max(512).optional(),
      template_language: z.string().max(10).optional(),
      template_param: z.enum(["none", "first_name"]).optional(),
    }).optional(),
    risk_accepted: z.boolean().optional(),
    risk_terms_version: z.string().max(40).optional(),
    proxy: Proxy.optional(),
    managed_proxy: z.object({ country_code: z.string().regex(/^[A-Za-z]{2}$/) }).optional(),
    timezone: z.string().max(60).optional(),
    working_hours: Hours.optional(),
  }),
  z.object({ action: z.literal("submit_verification"), connection_id: z.string().uuid(), code: z.string().min(4).max(12) }),
  z.object({ action: z.enum(["pause", "resume", "disconnect"]), connection_id: z.string().uuid() }),
  z.object({
    action: z.literal("set_limits"),
    connection_id: z.string().uuid(),
    daily_limits: z.record(z.number()).optional(),
    working_hours: Hours.optional(),
    timezone: z.string().max(60).optional(),
  }),
  z.object({ action: z.literal("cloud_webhook"), connection_id: z.string().uuid() }),
  z.object({
    action: z.literal("cloud_update"),
    connection_id: z.string().uuid(),
    access_token: z.string().min(20).max(2000).optional(),
    app_secret: z.string().min(16).max(200).optional(),
    template_name: z.string().max(512).optional(),
    template_language: z.string().max(10).optional(),
    template_param: z.enum(["none", "first_name"]).optional(),
  }),
  z.object({
    action: z.literal("set_consent"),
    lead_id: z.string().uuid(),
    consent: z.boolean(),
    note: z.string().max(500).optional(),
  }),
]);

/** Meta's own answer for this phone number ID and token: its number and verified name. */
async function checkCloudNumber(phoneNumberId: string, accessToken: string):
  Promise<{ ok: true; digits: string; name: string | null } | { ok: false; error: string }> {
  try {
    const res = await fetch(
      `${GRAPH_BASE}/${encodeURIComponent(phoneNumberId)}?fields=display_phone_number,verified_name`,
      { headers: { Authorization: `Bearer ${accessToken}` }, signal: AbortSignal.timeout(15_000) },
    );
    const data = await res.json().catch(() => ({})) as { display_phone_number?: string; verified_name?: string };
    if (!res.ok) {
      return { ok: false, error: "Meta didn't accept that phone number ID and access token. Check both in WhatsApp Manager." };
    }
    const digits = (data.display_phone_number ?? "").replace(/\D/g, "");
    if (digits.length < 8 || digits.length > 15) return { ok: false, error: "Meta didn't return a phone number for that ID" };
    return { ok: true, digits, name: data.verified_name ?? null };
  } catch {
    return { ok: false, error: "Meta couldn't be reached. Try again in a minute." };
  }
}

function validTimezone(tz: string | undefined): string | undefined {
  if (!tz) return undefined;
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return tz;
  } catch {
    return undefined;
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });

  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Missing authorization header" }, 401);
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user) return json({ error: "Unauthorized" }, 401);

    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) {
      // Field names only: the values may hold a password or a cookie.
      return json({ error: "Invalid request", fields: Object.keys(parsed.error.flatten().fieldErrors) }, 400);
    }
    const b = parsed.data;
    const ownerId = await workspaceOwnerFor(admin, user.id);

    // A start that never reached a live session must not keep a plan slot, a
    // sealed li_at cookie, or the BYOP proxy it just saved. `error` still
    // counts toward the limit; removing the row (or leaving it disconnected)
    // does not. The caller's error text is what the UI shows.
    const releaseFailedStart = async (
      connectionId: string, proxyId: string | null, detail: string, proxySource: "byop" | "managed" | null = null,
    ) => {
      await admin.from("channel_sessions").delete().eq("connection_id", connectionId);
      if (proxyId) {
        await admin.from("channel_connections").update({ proxy_id: null, proxy_source: null }).eq("id", connectionId);
        if (proxySource === "managed") {
          // The address goes back to the pool and the charge just made is credited.
          await releaseManagedProxy(admin, proxyId);
          await syncManagedProxyBilling(admin, ownerId, "credit");
        } else {
          await admin.from("channel_proxies").update({ assigned_connection_id: null }).eq("id", proxyId);
          await admin.from("channel_proxies").delete().eq("id", proxyId);
        }
      }
      const { error } = await admin.from("channel_connections").delete().eq("id", connectionId);
      if (!error) return;
      await admin.from("channel_connections").update({
        status: failedStartStatus(),
        status_detail: detail.slice(0, 300),
        proxy_id: null,
        proxy_source: null,
        qr_payload: null,
        qr_expires_at: null,
        worker_id: null,
        lease_expires_at: null,
      }).eq("id", connectionId);
    };

    const ownConnection = async (id: string) => {
      const { data } = await admin
        .from("channel_connections")
        .select("id, channel, status, status_detail, worker_id, worker_pool")
        .eq("id", id)
        .eq("user_id", ownerId)
        .maybeSingle();
      return data as {
        id: string;
        channel: "whatsapp" | "linkedin";
        status: string;
        status_detail: string | null;
        worker_id: string | null;
        worker_pool: string | null;
      } | null;
    };

    if (b.action === "start") {
      // D4 first: a plan with no room never reaches the gateway.
      const { data: sub } = await admin
        .from("subscriptions").select("plan, status, account_status").eq("user_id", ownerId).maybeSingle();
      const plan = effectivePlan(sub as { plan?: string } | null);
      const limit = channelConnectionLimit(plan);
      const { count } = await admin
        .from("channel_connections")
        .select("id", { count: "exact", head: true })
        .eq("user_id", ownerId)
        .eq("channel", b.channel)
        .neq("status", "disconnected")
        .eq("demo_seed", false);
      if ((count ?? 0) >= limit) {
        return json({
          error: limit === 0
            ? "Your plan doesn't include WhatsApp or LinkedIn. Upgrade to Starter or higher to connect one."
            : `Your plan allows ${limit} ${b.channel === "whatsapp" ? "WhatsApp" : "LinkedIn"} account${limit === 1 ? "" : "s"}, and that's in use.`,
          code: "channel_limit_reached",
          limit,
          plan,
        }, 403);
      }

      if (b.channel === "whatsapp" && !["qr", "pairing_code", "cloud_api"].includes(b.sign_in_method)) {
        return json({ error: "WhatsApp connects with a QR code, a pairing code or the official Business API" }, 400);
      }
      if (b.sign_in_method === "cloud_api" && b.channel !== "whatsapp") {
        return json({ error: "The Business API is for WhatsApp" }, 400);
      }
      if (b.channel === "whatsapp" && b.sign_in_method === "pairing_code" && !b.phone_number) {
        return json({ error: "A pairing code needs the phone number of the WhatsApp account" }, 400);
      }
      if (b.channel === "linkedin") {
        // D3: nothing happens without the acknowledgment.
        if (b.risk_accepted !== true || b.risk_terms_version !== RISK_TERMS_VERSION) {
          return json({ error: "Tick the LinkedIn risk acknowledgment to continue", code: "risk_not_accepted" }, 400);
        }
        if (b.sign_in_method === "credentials" && (!b.email || !b.password)) {
          return json({ error: "Enter the LinkedIn email and password" }, 400);
        }
        if (b.sign_in_method === "li_at" && !b.li_at) {
          return json({ error: "Paste the li_at cookie" }, 400);
        }
        if (!["credentials", "li_at"].includes(b.sign_in_method)) {
          return json({ error: "LinkedIn connects with your sign-in or the li_at cookie" }, 400);
        }
      }

      const kekB64 = Deno.env.get("CHANNEL_KEK") ?? "";
      const kekVersion = Number(Deno.env.get("CHANNEL_KEK_VERSION") ?? "1") || 1;
      if (b.proxy && b.managed_proxy) {
        return json({ error: "Pick either your own proxy or a managed one, not both" }, 400);
      }
      if (b.managed_proxy && b.sign_in_method === "cloud_api") {
        return json({ error: "The Business API doesn't use a proxy" }, 400);
      }
      if (b.managed_proxy) {
        if (!managedProxyConfigured()) return json({ error: "Managed proxies aren't available yet" }, 503);
        if (!isManagedProxyCountry(b.managed_proxy.country_code)) {
          return json({ error: "Managed proxies aren't sold in that country. Pick another one." }, 400);
        }
      }
      const needsKek = Boolean(b.proxy) || Boolean(b.managed_proxy) || b.sign_in_method === "li_at" || b.sign_in_method === "cloud_api";
      if (needsKek && !kekB64) return json({ error: "Channel encryption is not set up yet" }, 503);
      const kek = kekB64 ? decodeKek(kekB64) : null;

      if (b.sign_in_method === "cloud_api") {
        if (!kek) return json({ error: "Channel encryption is not set up yet" }, 503);
        const cloud = b.cloud;
        if (!cloud || !validPhoneNumberId(cloud.phone_number_id)) {
          return json({ error: "Enter the phone number ID from WhatsApp Manager (digits only)" }, 400);
        }
        const template = normalizeTemplate(cloud.template_name, cloud.template_language);
        if (!template.ok) return json({ error: template.error }, 400);
        const checked = await checkCloudNumber(cloud.phone_number_id.trim(), cloud.access_token.trim());
        if (!checked.ok) return json({ error: checked.error }, 400);

        const cloudId = crypto.randomUUID();
        const verifyToken = newVerifyToken();
        const session: CloudSession = {
          kind: "whatsapp_cloud",
          phone_number_id: cloud.phone_number_id.trim(),
          access_token: cloud.access_token.trim(),
          app_secret: cloud.app_secret.trim(),
          verify_token: verifyToken,
          template_name: template.name,
          template_language: template.language,
          template_param: cloud.template_param ?? "none",
        };
        const { error: cloudInsertError } = await admin.from("channel_connections").insert({
          id: cloudId,
          user_id: ownerId,
          connected_by: user.id,
          channel: "whatsapp",
          provider: "whatsapp_cloud",
          display_name: b.display_name ?? checked.name ?? `+${checked.digits}`,
          external_account_id: checked.digits,
          status: "pending",
          sign_in_method: "cloud_api",
          timezone: validTimezone(b.timezone) ?? "America/New_York",
          working_hours: b.working_hours ?? undefined,
          warmup_started_at: new Date().toISOString(),
        });
        if (cloudInsertError) {
          if (/channel_limit_reached/.test(cloudInsertError.message)) {
            return json({ error: "Your plan's account limit for this channel is in use", code: "channel_limit_reached" }, 403);
          }
          if (/channel_connections_account_key|duplicate key/.test(cloudInsertError.message)) {
            return json({ error: "That WhatsApp number is already connected in this workspace" }, 409);
          }
          return json({ error: "The connection could not be created" }, 500);
        }
        const sealedCloud = await seal(JSON.stringify(session), kek, kekVersion, cloudId);
        const { error: sessionError } = await admin.from("channel_sessions").upsert({ connection_id: cloudId, ...sealedToRow(sealedCloud) });
        if (sessionError) {
          await releaseFailedStart(cloudId, null, "The API details could not be saved");
          return json({ error: "The API details could not be saved" }, 500);
        }
        // Active only once the sealed details exist, so the gateway never leases it empty.
        await admin.from("channel_connections")
          .update({ status: "active", status_detail: null }).eq("id", cloudId).eq("user_id", ownerId);
        const { data: cloudRow } = await admin
          .from("channel_connections").select(CONNECTION_PUBLIC_COLUMNS).eq("id", cloudId).single();
        return json({
          connection: cloudRow,
          pairing_code: null,
          webhook: { url: webhookUrl(Deno.env.get("SUPABASE_URL")!, cloudId), verify_token: verifyToken },
        });
      }

      const connectionId = crypto.randomUUID();
      let proxyId: string | null = null;
      let proxySource: "byop" | "managed" | null = null;
      if (b.managed_proxy && kek) {
        // Hold the address first, then charge for it: a charge that fails
        // puts the address straight back in the pool, and nothing connects.
        const held = await acquireManagedProxy(admin, ownerId, b.managed_proxy.country_code, kek, kekVersion);
        if (!held.ok) return json({ error: held.error, code: held.code ?? "managed_proxy_unavailable" }, 409);
        const billed = await syncManagedProxyBilling(admin, ownerId, "charge");
        if (!billed.ok) {
          await releaseManagedProxy(admin, held.proxyId);
          return json({ error: billed.error, code: billed.code ?? "payment_failed" }, 402);
        }
        proxyId = held.proxyId;
        proxySource = "managed";
      }
      if (b.proxy && kek) {
        proxyId = crypto.randomUUID();
        const secret = JSON.stringify({
          protocol: b.proxy.protocol, host: b.proxy.host, port: b.proxy.port,
          username: b.proxy.username ?? null, password: b.proxy.password ?? null,
        });
        const sealed = await seal(secret, kek, kekVersion, proxyId);
        const { error } = await admin.from("channel_proxies").insert({
          id: proxyId,
          user_id: ownerId,
          source: "byop",
          protocol: b.proxy.protocol,
          label: b.proxy.label ?? null,
          country_code: b.proxy.country_code.toUpperCase(),
          host_hint: `${b.proxy.host.slice(0, 3)}…:${b.proxy.port}`,
          ...sealedToRow(sealed),
        });
        if (error) return json({ error: "The proxy could not be saved" }, 500);
        proxySource = "byop";
      }

      const { error: insertError } = await admin.from("channel_connections").insert({
        id: connectionId,
        user_id: ownerId,
        connected_by: user.id,
        channel: b.channel,
        provider: b.channel === "whatsapp" ? "baileys" : "playwright",
        display_name: b.display_name ?? null,
        status: b.channel === "whatsapp" ? "awaiting_qr" : "pending",
        sign_in_method: b.sign_in_method,
        timezone: validTimezone(b.timezone) ?? "America/New_York",
        working_hours: b.working_hours ?? undefined,
        warmup_started_at: new Date().toISOString(),
        proxy_id: proxyId,
        proxy_source: proxyId ? proxySource : null,
        risk_accepted_at: b.channel === "linkedin" ? new Date().toISOString() : null,
        risk_terms_version: b.channel === "linkedin" ? RISK_TERMS_VERSION : null,
      });
      if (insertError) {
        if (proxyId && proxySource === "managed") {
          await releaseManagedProxy(admin, proxyId);
          await syncManagedProxyBilling(admin, ownerId, "credit");
        } else if (proxyId) {
          await admin.from("channel_proxies").delete().eq("id", proxyId);
        }
        if (/channel_limit_reached/.test(insertError.message)) {
          return json({ error: "Your plan's account limit for this channel is in use", code: "channel_limit_reached" }, 403);
        }
        return json({ error: "The connection could not be created" }, 500);
      }
      if (proxyId) await admin.from("channel_proxies").update({ assigned_connection_id: connectionId }).eq("id", proxyId);

      if (b.sign_in_method === "li_at" && kek && b.li_at) {
        const sealed = await seal(JSON.stringify({ kind: "li_at", li_at: b.li_at }), kek, kekVersion, connectionId);
        const { error } = await admin.from("channel_sessions").upsert({ connection_id: connectionId, ...sealedToRow(sealed) });
        if (error) {
          await releaseFailedStart(connectionId, proxyId, "The cookie could not be saved", proxySource);
          return json({ error: "The cookie could not be saved" }, 500);
        }
      }

      // The insert trigger put the row in its workspace's pool (agency for
      // Agency, an admin's grant, else shared); only that pool can lease it.
      const { data: pooled } = await admin.from("channel_connections").select("worker_pool").eq("id", connectionId).maybeSingle();
      const pool = (pooled as { worker_pool?: string } | null)?.worker_pool ?? "shared";
      const gateway = await callGateway(`/connect/${b.channel}`, {
        connection_id: connectionId,
        sign_in_method: b.sign_in_method,
        phone_number: b.phone_number ?? null,
        email: b.sign_in_method === "credentials" ? b.email : null,
        password: b.sign_in_method === "credentials" ? b.password : null,
      }, b.channel === "linkedin" ? 60_000 : 25_000, pool);
      if (!gateway.ok) {
        await releaseFailedStart(connectionId, proxyId, gateway.error, proxySource);
        return json({ error: gateway.error }, gateway.status);
      }
      const { data: row } = await admin
        .from("channel_connections").select(CONNECTION_PUBLIC_COLUMNS).eq("id", connectionId).single();
      return json({ connection: row, pairing_code: typeof gateway.data.pairing_code === "string" ? gateway.data.pairing_code : null });
    }

    if (b.action === "cloud_webhook" || b.action === "cloud_update") {
      const { data: cloudConn } = await admin.from("channel_connections")
        .select("id, provider, status").eq("id", b.connection_id).eq("user_id", ownerId).maybeSingle();
      if (!cloudConn || cloudConn.provider !== "whatsapp_cloud") return json({ error: "Connection not found" }, 404);
      let ring;
      try {
        ring = keyringFrom((name) => Deno.env.get(name));
      } catch {
        ring = null;
      }
      if (!ring) return json({ error: "Channel encryption is not set up yet" }, 503);
      const { data: sealedRow } = await admin.from("channel_sessions")
        .select("key_version, wrapped_dek, ciphertext, iv, auth_tag").eq("connection_id", cloudConn.id).maybeSingle();
      const current = sealedRow
        ? parseCloudSession(await openWithRing(rowToSealed(sealedRow), ring, cloudConn.id).catch(() => ""))
        : null;
      if (!current) return json({ error: "The API details are missing. Disconnect and connect the number again." }, 409);

      if (b.action === "cloud_webhook") {
        return json({ webhook: { url: webhookUrl(Deno.env.get("SUPABASE_URL")!, cloudConn.id), verify_token: current.verify_token } });
      }

      const next: CloudSession = { ...current };
      if (b.access_token) {
        const checked = await checkCloudNumber(current.phone_number_id, b.access_token.trim());
        if (!checked.ok) return json({ error: checked.error }, 400);
        next.access_token = b.access_token.trim();
      }
      if (b.app_secret) next.app_secret = b.app_secret.trim();
      if (b.template_name !== undefined || b.template_language !== undefined) {
        const template = normalizeTemplate(b.template_name ?? current.template_name, b.template_language ?? current.template_language);
        if (!template.ok) return json({ error: template.error }, 400);
        next.template_name = template.name;
        next.template_language = template.language;
      }
      if (b.template_param) next.template_param = b.template_param;
      const sealedNext = await seal(JSON.stringify(next), ring.current.kek, ring.current.version, cloudConn.id);
      const { error: saveError } = await admin.from("channel_sessions")
        .upsert({ connection_id: cloudConn.id, ...sealedToRow(sealedNext) });
      if (saveError) return json({ error: "The API details could not be saved" }, 500);
      // A new token brings a logged-out number back; the gateway re-reads the
      // session when it next takes the account, so give the lease back now.
      const patch: Record<string, unknown> = { worker_id: null, lease_expires_at: null };
      if (b.access_token && ["logged_out", "error"].includes(String(cloudConn.status))) {
        patch.status = "active";
        patch.status_detail = null;
      }
      await admin.from("channel_connections").update(patch).eq("id", cloudConn.id).eq("user_id", ownerId);
      return json({ ok: true, template: { name: next.template_name, language: next.template_language, param: next.template_param } });
    }

    if (b.action === "submit_verification") {
      const conn = await ownConnection(b.connection_id);
      if (!conn) return json({ error: "Connection not found" }, 404);
      if (conn.status !== "pending_verification") return json({ error: "This account isn't waiting for a code" }, 409);
      const gateway = await callGateway(`/connect/${conn.id}/verification`, { connection_id: conn.id, code: b.code }, 60_000, conn.worker_pool);
      if (!gateway.ok) return json({ error: gateway.error }, gateway.status);
      return json({ ok: true });
    }

    if (b.action === "pause" || b.action === "resume" || b.action === "disconnect") {
      const conn = await ownConnection(b.connection_id);
      if (!conn) return json({ error: "Connection not found" }, 404);
      if (b.action === "resume" && conn.status !== "paused") {
        return json({ error: "Only a paused account can be resumed" }, 409);
      }
      if (b.action === "pause" && conn.status !== "active") {
        return json({ error: "Only an active account can be paused" }, 409);
      }
      // Resume must not mark a session active when the gateway reported it
      // logged out or restricted while the owner had it paused. claim only
      // sends for `active`, so those states stay unable to send.
      let status: ConnectionStatus = b.action === "pause" ? "paused" : b.action === "disconnect" ? "disconnected" : "active";
      let detail: string | null = null;
      if (b.action === "resume") {
        status = resumeStatusAfterPause(conn.status_detail);
        if (status !== "active") {
          detail = gatewayDetailHuman(conn.status_detail) ?? statusSentence(conn.channel, status);
        }
      }
      const patch: Record<string, unknown> = { status, status_detail: detail };
      if (b.action === "disconnect") Object.assign(patch, { qr_payload: null, worker_id: null, lease_expires_at: null });
      const { error } = await admin.from("channel_connections").update(patch).eq("id", conn.id).eq("user_id", ownerId);
      if (error) return json({ error: "The account could not be updated" }, 500);
      if (b.action === "disconnect") {
        // Queued sends on this account would never go out; say so on each.
        await admin.from("channel_actions")
          .update({ status: "cancelled", completed_at: new Date().toISOString(), error_message: "The account was disconnected" })
          .eq("connection_id", conn.id)
          .in("status", ["queued", "draft", "claimed"]);
        await admin.from("channel_sessions").delete().eq("connection_id", conn.id);
        // A managed address goes back to the pool and stops billing at renewal;
        // a BYOP one just comes off the account.
        const released = await releaseManagedProxiesFor(admin, conn.id);
        await admin.from("channel_proxies").update({ assigned_connection_id: null }).eq("assigned_connection_id", conn.id);
        if (released > 0) {
          await admin.from("channel_connections").update({ proxy_id: null, proxy_source: null }).eq("id", conn.id);
          const billed = await syncManagedProxyBilling(admin, ownerId, "none");
          if (!billed.ok) console.error("[channel-connect] proxy billing after disconnect:", billed.error);
        }
      }
      // Pause does not stop the session. Stopping it makes the gateway report
      // logged_out, which Resume would then have to treat as a real logout.
      // Sending is already held: claim and the last check both require active.
      // Disconnect still tells the worker to drop the session.
      if (b.action === "disconnect" && conn.worker_id) {
        await callGateway(`/sessions/${conn.id}/stop`, { connection_id: conn.id, reason: b.action }, 25_000, conn.worker_pool);
      }
      return json({ ok: true, status });
    }

    if (b.action === "set_limits") {
      const conn = await ownConnection(b.connection_id);
      if (!conn) return json({ error: "Connection not found" }, 404);
      const patch: Record<string, unknown> = {};
      if (b.daily_limits) patch.daily_limits = clampDailyLimits(b.daily_limits);
      if (b.working_hours) patch.working_hours = b.working_hours;
      const tz = validTimezone(b.timezone);
      if (b.timezone && !tz) return json({ error: "Unknown time zone" }, 400);
      if (tz) patch.timezone = tz;
      if (!Object.keys(patch).length) return json({ error: "Nothing to change" }, 400);
      const { data, error } = await admin.from("channel_connections")
        .update(patch).eq("id", conn.id).eq("user_id", ownerId).select(CONNECTION_PUBLIC_COLUMNS).single();
      if (error) return json({ error: "The limits could not be saved" }, 500);
      return json({ connection: data });
    }

    if (b.action === "set_consent") {
      const { data: lead } = await admin
        .from("leads").select("id, contact_phone, country").eq("id", b.lead_id).eq("user_id", ownerId).maybeSingle();
      if (!lead) return json({ error: "Lead not found" }, 404);
      const { normalizePhone } = await import("../_shared/channel-identity.ts");
      const { data: identity } = await admin
        .from("lead_channel_identities")
        .select("id, consent_source")
        .eq("user_id", ownerId).eq("lead_id", b.lead_id).eq("channel", "whatsapp")
        .order("created_at", { ascending: true }).limit(1).maybeSingle();
      const consentPatch = b.consent
        ? { consent_source: "manual_approval", consent_recorded_at: new Date().toISOString(), consent_recorded_by: user.id, consent_evidence: b.note ?? null }
        : { consent_source: null, consent_recorded_at: null, consent_recorded_by: user.id, consent_evidence: b.note ?? null };
      if (identity) {
        // An inbound-first consent is the lead's own act and stays unless the owner withdraws it.
        const { error } = await admin.from("lead_channel_identities").update(consentPatch).eq("id", identity.id);
        if (error) return json({ error: "Consent could not be saved" }, 500);
        return json({ ok: true });
      }
      if (!b.consent) return json({ ok: true });
      const phone = normalizePhone(lead.contact_phone, lead.country);
      if (!phone) return json({ error: "The lead has no phone number WhatsApp can use" }, 400);
      const { error } = await admin.from("lead_channel_identities").insert({
        user_id: ownerId, lead_id: b.lead_id, channel: "whatsapp", external_id: phone, match_method: "manual", ...consentPatch,
      });
      if (error) {
        return json({ error: /duplicate|23505/.test(error.message)
          ? "That number already belongs to another lead"
          : "Consent could not be saved" }, error.code === "23505" ? 409 : 500);
      }
      return json({ ok: true });
    }

    return json({ error: "Unknown action" }, 400);
  } catch (e) {
    // Only the error class: a message could quote the request.
    console.error("[channel-connect] failed:", e instanceof Error ? e.name : "unknown");
    return json({ error: "Something went wrong" }, 500);
  }
});
