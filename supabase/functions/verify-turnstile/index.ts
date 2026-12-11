// Verifies a Cloudflare Turnstile token server-side.
// Public endpoint (called before an account exists). When the token is good and
// an email is given, it writes a short-lived pass for that address; the
// database refuses an email sign-up without one (guard_bot_signup, 0152), so a
// script posting straight to the auth API can't open an account.
import { createClient } from "npm:@supabase/supabase-js@^2.76.1";

const PASS_MINUTES = 15;

async function grantPass(email: string): Promise<boolean> {
  const e = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return false;
  const db = createClient(
    Deno.env.get("SUPABASE_URL") ?? "",
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    { auth: { persistSession: false } },
  );
  const { error } = await db.from("signup_human_passes").upsert({
    email: e,
    expires_at: new Date(Date.now() + PASS_MINUTES * 60_000).toISOString(),
  });
  if (error) {
    console.error("[VERIFY-TURNSTILE] Could not write sign-up pass:", error.message);
    return false;
  }
  return true;
}
const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
      status,
    });

  try {
    const secret = Deno.env.get("TURNSTILE_SECRET_KEY");
    if (!secret) {
      // No secret, no pass: handing out passes unchecked would let any script
      // through the database guard. Google sign-in still works meanwhile.
      console.error("[VERIFY-TURNSTILE] TURNSTILE_SECRET_KEY not set - no sign-up pass issued");
      return json({ success: false, reason: "not_configured" });
    }

    const body = await req.json().catch(() => ({}));
    const token = typeof body?.token === "string" ? body.token : "";
    const email = typeof body?.email === "string" ? body.email : "";
    if (!token) {
      return json({ success: false, reason: "missing_token" });
    }

    const form = new FormData();
    form.append("secret", secret);
    form.append("response", token);
    const ip = req.headers.get("cf-connecting-ip") ?? req.headers.get("x-forwarded-for")?.split(",")[0]?.trim();
    if (ip) form.append("remoteip", ip);

    const res = await fetch("https://challenges.cloudflare.com/turnstile/v0/siteverify", {
      method: "POST",
      body: form,
    });
    const result = await res.json();

    if (!result.success) {
      console.log("[VERIFY-TURNSTILE] Rejected:", result["error-codes"]);
      return json({ success: false, reason: "failed", codes: result["error-codes"] ?? [] });
    }

    return json({ success: true, pass: email ? await grantPass(email) : false });
  } catch (error) {
    console.error("[VERIFY-TURNSTILE] Error:", error);
    // Cloudflare unreachable / transient failure: no pass, the person can retry.
    return json({ success: false, reason: "verifier_unreachable" });
  }
});
