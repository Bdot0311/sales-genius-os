import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";

const json = (data: unknown) => new Response(JSON.stringify(data), { headers: { ...corsHeaders, "Content-Type": "application/json" } });

// Public landing-page signup: adds the visitor to the Ghost newsletter. Same reply
// whether or not they were already a member, so membership is never revealed.
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ success: false, error: "POST required" });
  const body = await req.json().catch(() => null) as { email?: unknown; website?: unknown } | null;
  if (body?.website) return json({ success: true }); // honeypot
  const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
  if (email.length > 254 || !/^[^\s@'"]+@[^\s@'"]+\.[^\s@'"]+$/.test(email)) return json({ success: false, error: "Enter a valid email address." });
  const lovableKey = Deno.env.get("LOVABLE_API_KEY");
  const connectionKey = Deno.env.get("GHOST_API_KEY");
  const slug = Deno.env.get("GHOST_NEWSLETTER_SLUG") ?? "default-newsletter";
  if (!lovableKey || !connectionKey) return json({ success: false, error: "Signup is unavailable right now." });
  const ghost = async <T>(path: string, method = "GET", payload?: unknown): Promise<T> => {
    const r = await fetch(`https://connector-gateway.lovable.dev/ghost${path}`, {
      method,
      headers: { Authorization: `Bearer ${lovableKey}`, "X-Connection-Api-Key": connectionKey, "Content-Type": "application/json" },
      ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
    });
    if (!r.ok) throw new Error(`Ghost [${r.status}]`);
    return await r.json() as T;
  };
  try {
    const { newsletters } = await ghost<{ newsletters: { id: string }[] }>(`/newsletters/?filter=slug:'${slug}'&limit=1`);
    if (!newsletters?.[0]) throw new Error("newsletter missing");
    // Existing members keep their own subscription choices.
    const found = await ghost<{ members: unknown[] }>(`/members/?filter=email:'${email}'&limit=1`);
    if (!found.members?.length) {
      await ghost("/members/", "POST", { members: [{ email, labels: ["outreign-landing"], newsletters: [{ id: newsletters[0].id }] }] });
    }
    return json({ success: true });
  } catch (e) {
    console.error("newsletter-subscribe failed", e instanceof Error ? e.message : e);
    return json({ success: false, error: "Could not subscribe right now. Try again shortly." });
  }
});
