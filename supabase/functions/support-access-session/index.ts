import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";

/**
 * Lets an admin sign in as a customer who has granted support access.
 *
 * Campaign Setup used to show a read-only summary of the customer's data,
 * which is not what "Open account" means: the admin has to build the
 * sequences inside the customer's own workspace. This returns a one-time
 * magic-link token for the customer's account, which the admin's browser
 * exchanges for a session (the admin's own session is stashed and restored
 * from the support banner).
 *
 * Only for an admin, only while the customer's grant is live (not revoked,
 * not completed, not expired), and every sign-in is written to
 * support_access_events, which the customer sees in Settings.
 * generateLink sends no email.
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "Unauthorized" }, 401);

    const url = Deno.env.get("SUPABASE_URL") ?? "";
    const admin = createClient(url, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "");
    const caller = createClient(url, Deno.env.get("SUPABASE_ANON_KEY") ?? "", {
      global: { headers: { Authorization: authHeader } },
    });

    const { data: { user }, error: authError } = await caller.auth.getUser();
    if (authError || !user) return json({ error: "Unauthorized" }, 401);

    const { data: role } = await admin
      .from("user_roles")
      .select("role")
      .eq("user_id", user.id)
      .eq("role", "admin")
      .maybeSingle();
    if (!role) return json({ error: "Forbidden — admin only" }, 403);

    const body = await req.json().catch(() => ({}));
    const grantId = typeof body?.grantId === "string" ? body.grantId : "";
    if (!grantId) return json({ error: "grantId is required" }, 400);

    const { data: grant, error: grantError } = await admin
      .from("support_access_grants")
      .select("id, user_id, expires_at, revoked_at, completed_at")
      .eq("id", grantId)
      .maybeSingle();
    if (grantError || !grant) return json({ error: "Access grant not found" }, 404);

    const live =
      !grant.revoked_at &&
      !grant.completed_at &&
      Date.parse(grant.expires_at) > Date.now();
    if (!live) return json({ error: "This customer's access has ended" }, 403);
    if (grant.user_id === user.id) return json({ error: "That is your own account" }, 400);

    const { data: target, error: userError } = await admin.auth.admin.getUserById(grant.user_id);
    const email = target?.user?.email;
    if (userError || !email) return json({ error: "Customer account not found" }, 404);

    // Log first and refuse if the log can't be written: no sign-in without a record.
    const { error: logError } = await admin.from("support_access_events").insert({
      grant_id: grant.id,
      user_id: grant.user_id,
      admin_id: user.id,
      action: "OutReign team signed in to your account to set up your campaign",
    });
    if (logError) {
      console.error("support-access-session: could not log the sign-in", logError);
      return json({ error: "Could not open this account" }, 500);
    }

    const { data: link, error: linkError } = await admin.auth.admin.generateLink({
      type: "magiclink",
      email,
    });
    const tokenHash = link?.properties?.hashed_token;
    if (linkError || !tokenHash) {
      console.error("support-access-session: generateLink failed", linkError);
      return json({ error: "Could not open this account" }, 500);
    }

    return json({
      tokenHash,
      email,
      userId: grant.user_id,
      expiresAt: grant.expires_at,
    });
  } catch (err) {
    console.error("support-access-session failed", err);
    return json({ error: "Could not open this account" }, 500);
  }
});
