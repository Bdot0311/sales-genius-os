// agent-skills — the owner's controls for custom agent skills.
//
// list → save → delete. The premade skills are bundled rather than stored, so
// they are returned read-only beside the custom rows.
//
// This exists rather than the page reading the table directly because
// src/integrations/supabase/types.ts is regenerated from the live database: a
// frontend .from("agent_skills") call does not typecheck until the migration
// is published, and hand-editing that file to make it resolve is how three
// earlier tables were silently lost. An edge function needs no client types.
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@^2.76.1";
import { z } from "npm:zod@3.23.8";
import { PREMADE_SLUGS, isPremadeSlug, isValidSlug } from "../_shared/agent-skills.ts";
import { customSkillLimit } from "../_shared/plan-limits.ts";
import { effectivePlan } from "../_shared/paid-access.ts";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

const Body = z.object({
  action: z.enum(["list", "save", "delete"]),
  slug: z.string().max(64).optional(),
  name: z.string().max(120).optional(),
  description: z.string().max(300).optional(),
  body: z.string().max(20000).optional(),
  enabled: z.boolean().optional(),
});

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const admin = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
    auth: { persistSession: false },
  });
  try {
    const token = (req.headers.get("Authorization") ?? "").replace("Bearer ", "");
    if (!token) return json({ error: "Missing authorization header" }, 401);
    const { data: { user }, error: authError } = await admin.auth.getUser(token);
    if (authError || !user) return json({ error: "Unauthorized" }, 401);

    const parsed = Body.safeParse(await req.json().catch(() => ({})));
    if (!parsed.success) return json({ error: "Invalid request", details: parsed.error.flatten().fieldErrors }, 400);
    const b = parsed.data;
    const userId = user.id;

    const allowance = async () => {
      const { data } = await admin.from("subscriptions").select("plan, status, account_status").eq("user_id", userId).maybeSingle();
      return customSkillLimit(effectivePlan(data as { plan?: string } | null));
    };

    if (b.action === "list") {
      const { data, error } = await admin
        .from("agent_skills")
        .select("id,slug,name,description,enabled,created_at,updated_at")
        .eq("user_id", userId)
        .order("slug");
      if (error) return json({ error: error.message }, 500);
      const limit = await allowance();
      const used = (data ?? []).length;
      return json({
        premade: PREMADE_SLUGS.map((slug) => ({ slug, invoke: `/${slug}` })),
        custom: data ?? [],
        limit,
        used,
        // "unlimited" rather than -1 so the page prints it without a branch.
        remaining: limit < 0 ? "unlimited" : Math.max(0, limit - used),
      });
    }

    if (b.action === "save") {
      const slug = (b.slug ?? "").trim().toLowerCase();
      if (!isValidSlug(slug)) {
        return json({ error: "A name is 2 to 64 characters: lower case letters, numbers and hyphens, not starting or ending with a hyphen." }, 400);
      }
      if (isPremadeSlug(slug)) {
        return json({ error: `/${slug} is a premade skill. Pick another name.` }, 409);
      }
      const text = (b.body ?? "").trim();
      if (!text) return json({ error: "A skill needs instructions." }, 400);

      const { error } = await admin.from("agent_skills").upsert({
        user_id: userId,
        slug,
        name: (b.name ?? slug).slice(0, 120),
        description: b.description ? b.description.slice(0, 300) : null,
        body: text,
        enabled: b.enabled !== false,
      }, { onConflict: "user_id,slug" });

      if (error) {
        // P0402 is enforce_custom_skill_limit. The cap is the database's to
        // enforce, so this reports it rather than counting a second time and
        // risking a different answer under a race.
        if (error.code === "P0402" || /CUSTOM_SKILL_LIMIT/.test(error.message ?? "")) {
          const limit = await allowance();
          return json({
            error: limit === 0
              ? "Custom skills are on the paid plans. Every plan can use the premade ones."
              : `Your plan allows ${limit} custom skill${limit === 1 ? "" : "s"}. Delete one or upgrade to write another.`,
            code: "custom_skill_limit",
            limit,
          }, 409);
        }
        return json({ error: error.message }, 500);
      }
      return json({ saved: true, slug, invoke: `/${slug}` });
    }

    // delete
    const slug = (b.slug ?? "").trim().toLowerCase();
    if (isPremadeSlug(slug)) return json({ error: `/${slug} is a premade skill and cannot be deleted.` }, 409);
    const { data, error } = await admin
      .from("agent_skills").delete().eq("user_id", userId).eq("slug", slug).select("slug");
    if (error) return json({ error: error.message }, 500);
    return json({ deleted: (data ?? []).length > 0, slug });
  } catch (err) {
    console.error("agent-skills error:", err);
    return json({ error: err instanceof Error ? err.message : "Unexpected error" }, 500);
  }
});
