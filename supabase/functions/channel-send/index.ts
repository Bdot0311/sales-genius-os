// channel-send: a message the user writes or approves, sent on WhatsApp or
// LinkedIn from the inbox or a lead's timeline (MULTICHANNEL_SPEC.md §3.4).
//
// It queues one channel_actions row; the gateway sends it on its next claim,
// inside the account's hours and caps. source is inbox_reply when the lead
// wrote last on that channel (always allowed, D1), otherwise manual: the
// user's own send, which also skips the consent gate by design.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@^2.76.1";
import { z } from "npm:zod@3.23.8";
import { workspaceOwnerFor } from "../_shared/channel-gateway.ts";
import { CHANNEL_MESSAGE_MAX, LINKEDIN_NOTE_MAX } from "../_shared/channel-steps.ts";
import { linkedinSlug, normalizePhone } from "../_shared/channel-identity.ts";
import { htmlToPlainText } from "../_shared/plain-text.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const Body = z.object({
  lead_id: z.string().uuid(),
  kind: z.enum(["whatsapp_message", "linkedin_dm", "linkedin_connect"]),
  body: z.string().max(CHANNEL_MESSAGE_MAX).default(""),
  connection_id: z.string().uuid().optional(),
  cancel_action_id: z.string().uuid().optional(),
});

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
    const raw = await req.json().catch(() => ({}));
    const ownerId = await workspaceOwnerFor(admin, user.id);

    // Undo a queued send before the gateway takes it.
    if (raw && typeof raw === "object" && typeof (raw as { cancel_action_id?: unknown }).cancel_action_id === "string") {
      const { data, error } = await admin.from("channel_actions")
        .update({ status: "cancelled", completed_at: new Date().toISOString(), error_message: "Cancelled by the user" })
        .eq("id", (raw as { cancel_action_id: string }).cancel_action_id)
        .eq("user_id", ownerId)
        .in("status", ["queued", "draft"])
        .select("id");
      if (error) return json({ error: "The send could not be cancelled" }, 500);
      return data?.length ? json({ ok: true }) : json({ error: "It's already on its way or finished" }, 409);
    }

    const parsed = Body.safeParse(raw);
    if (!parsed.success) return json({ error: "Invalid request", fields: Object.keys(parsed.error.flatten().fieldErrors) }, 400);
    const b = parsed.data;
    const text = b.body.trim();
    if (b.kind !== "linkedin_connect" && !text) return json({ error: "Write a message first" }, 400);
    if (b.kind === "linkedin_connect" && text.length > LINKEDIN_NOTE_MAX) {
      return json({ error: `An invite note can be at most ${LINKEDIN_NOTE_MAX} characters` }, 400);
    }

    const { data: lead } = await admin.from("leads")
      .select("id, contact_phone, country, linkedin_url")
      .eq("id", b.lead_id).eq("user_id", ownerId).maybeSingle();
    if (!lead) return json({ error: "Lead not found" }, 404);
    const channel = b.kind === "whatsapp_message" ? "whatsapp" : "linkedin";

    const { data: identity } = await admin.from("lead_channel_identities")
      .select("id").eq("user_id", ownerId).eq("lead_id", lead.id).eq("channel", channel).limit(1).maybeSingle();
    if (!identity) {
      if (channel === "whatsapp" && !normalizePhone(lead.contact_phone, lead.country)) {
        return json({ error: "This lead has no phone number WhatsApp can use" }, 400);
      }
      if (channel === "linkedin" && !linkedinSlug(lead.linkedin_url)) {
        return json({ error: "This lead has no LinkedIn profile URL" }, 400);
      }
    }

    // The account: the one asked for, else the one the lead last wrote to, else the first active one.
    let connectionId = b.connection_id ?? null;
    let source: "inbox_reply" | "manual" = "manual";
    const { data: lastMsg } = await admin.from("channel_messages")
      .select("connection_id, direction")
      .eq("user_id", ownerId).eq("lead_id", lead.id).eq("channel", channel)
      .order("occurred_at", { ascending: false }).limit(1).maybeSingle();
    if (lastMsg?.direction === "inbound") source = "inbox_reply";
    if (!connectionId) connectionId = lastMsg?.connection_id ?? null;
    let connQuery = admin.from("channel_connections")
      .select("id, status").eq("user_id", ownerId).eq("channel", channel);
    connQuery = connectionId ? connQuery.eq("id", connectionId) : connQuery.eq("status", "active");
    const { data: conn } = await connQuery.order("created_at", { ascending: true }).limit(1).maybeSingle();
    if (!conn) {
      return json({ error: `Connect a ${channel === "whatsapp" ? "WhatsApp" : "LinkedIn"} account first` }, 409);
    }
    if (conn.status !== "active") {
      return json({ error: `That ${channel === "whatsapp" ? "WhatsApp" : "LinkedIn"} account is ${String(conn.status).replace(/_/g, " ")}` }, 409);
    }

    const { data: action, error } = await admin.from("channel_actions").insert({
      user_id: ownerId,
      lead_id: lead.id,
      connection_id: conn.id,
      kind: b.kind,
      body_text: text ? htmlToPlainText(text) : null,
      source,
      status: "queued",
      run_after: new Date().toISOString(),
    }).select("id, status, run_after").single();
    if (error) return json({ error: "The message could not be queued" }, 500);
    return json({ action, source });
  } catch (e) {
    console.error("[channel-send] failed:", e instanceof Error ? e.name : "unknown");
    return json({ error: "Something went wrong" }, 500);
  }
});
