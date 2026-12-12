// channel-connections: the app's read model for WhatsApp and LinkedIn
// accounts (MULTICHANNEL_SPEC.md §3.1, D4).
//
// Returns the workspace's connections with only the safe columns, the plan's
// limit per channel and how many are in use, so the UI can disable Add at the
// limit. It also returns a lead's channel messages and WhatsApp consent when
// asked, so the app needs no regenerated types before the next Publish.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@^2.76.1";
import { z } from "npm:zod@3.23.8";
import { effectivePlan } from "../_shared/paid-access.ts";
import { channelConnectionLimit } from "../_shared/plan-limits.ts";
import { CONNECTION_PUBLIC_COLUMNS, workspaceOwnerFor } from "../_shared/channel-gateway.ts";
import { MANAGED_PROXY_COUNTRIES, MANAGED_PROXY_PRICE_CENTS } from "../_shared/managed-proxy.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const Body = z.object({
  action: z.enum(["list", "lead"]).default("list"),
  lead_id: z.string().uuid().optional(),
});

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  try {
    const token = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
    if (!token) return json({ error: "Missing authorization header" }, 401);
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user) return json({ error: "Unauthorized" }, 401);
    const parsed = Body.safeParse(req.method === "GET" ? {} : await req.json().catch(() => ({})));
    if (!parsed.success) return json({ error: "Invalid request" }, 400);
    const b = parsed.data;
    const ownerId = await workspaceOwnerFor(admin, user.id);

    if (b.action === "lead") {
      if (!b.lead_id) return json({ error: "lead_id is required" }, 400);
      const { data: lead } = await admin.from("leads").select("id").eq("id", b.lead_id).eq("user_id", ownerId).maybeSingle();
      if (!lead) return json({ error: "Lead not found" }, 404);
      const [{ data: messages }, { data: identities }, { data: actions }] = await Promise.all([
        admin.from("channel_messages")
          .select("id, channel, direction, kind, body_text, attachments, occurred_at, read, read_by_lead_at, connection_id")
          .eq("user_id", ownerId).eq("lead_id", b.lead_id)
          .order("occurred_at", { ascending: true }).limit(500),
        admin.from("lead_channel_identities")
          .select("channel, external_id, consent_source, consent_recorded_at, connection_degree")
          .eq("user_id", ownerId).eq("lead_id", b.lead_id),
        admin.from("channel_actions")
          .select("id, kind, status, body_text, run_after, error_message, source, completed_at")
          .eq("user_id", ownerId).eq("lead_id", b.lead_id)
          .in("status", ["draft", "queued", "claimed", "sending", "failed", "skipped"])
          .order("created_at", { ascending: false }).limit(50),
      ]);
      return json({ messages: messages ?? [], identities: identities ?? [], pending_actions: actions ?? [] });
    }

    const [{ data: sub }, { data: rows, error }] = await Promise.all([
      admin.from("subscriptions").select("plan, status, account_status").eq("user_id", ownerId).maybeSingle(),
      admin.from("channel_connections")
        .select(CONNECTION_PUBLIC_COLUMNS)
        .eq("user_id", ownerId)
        .eq("demo_seed", false)
        .neq("status", "disconnected")
        .order("created_at", { ascending: true }),
    ]);
    if (error) return json({ error: "Connections could not be read" }, 500);
    const plan = effectivePlan(sub as { plan?: string } | null);
    const limit = channelConnectionLimit(plan);
    const list = (rows ?? []) as unknown as Array<{ channel: string }>;
    const used = (c: string) => list.filter((r) => r.channel === c).length;
    return json({
      plan,
      limits: {
        whatsapp: { limit, used: used("whatsapp") },
        linkedin: { limit, used: used("linkedin") },
      },
      connections: list,
      gateway_configured: Boolean(Deno.env.get("CHANNEL_GATEWAY_URL")),
      // The $9 add-on: offered once ProxyWing and Stripe are both set up.
      managed_proxy: {
        available: Boolean(Deno.env.get("PROXYWING_API_KEY") && Deno.env.get("STRIPE_SECRET_KEY")),
        monthly_cents: MANAGED_PROXY_PRICE_CENTS.month,
        yearly_cents: MANAGED_PROXY_PRICE_CENTS.year,
        countries: MANAGED_PROXY_COUNTRIES,
      },
    });
  } catch (e) {
    console.error("[channel-connections] failed:", e instanceof Error ? e.message : e);
    return json({ error: "Something went wrong" }, 500);
  }
});
