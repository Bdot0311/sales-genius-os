import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { corsHeaders, requireInternalOrAdmin } from "../_shared/internal-auth.ts";
import { verifyGoogleCredential } from "../_shared/google-credential-check.ts";

/**
 * Which integration secrets this deployment actually has.
 *
 * Google sending broke and stayed broken for days because nothing could
 * answer one question: are `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET`
 * present in the edge-function environment? `google-oauth-init` knew — it
 * throws when the id is missing — but it turned that into the same opaque 500
 * as every other failure, so the answer existed and nobody could read it.
 * Rotating the credential repeatedly is what you do when you cannot tell
 * whether the last rotation landed.
 *
 * Reports presence, length and a short fingerprint. NEVER the value. A length
 * and a hash prefix are enough to tell "nothing is set" from "something is set
 * but it is not what I just pasted" — which is the distinction that was
 * missing — without putting a credential on a screen or in a log.
 *
 * Admin, or an internal caller. The answer includes lengths and fingerprints
 * of deployment secrets, so a signed-in customer does not get it. System
 * Health is the screen that asks, and that screen is admin-only.
 */

const SECRETS = [
  { key: "GOOGLE_CLIENT_ID", used: "Connecting a Gmail mailbox, refreshing its token, sending, reading replies" },
  { key: "GOOGLE_CLIENT_SECRET", used: "The same, at the token-exchange and refresh steps" },
  { key: "SUPABASE_URL", used: "Every function that talks to the database" },
  { key: "SUPABASE_SERVICE_ROLE_KEY", used: "Every function that reads a row on a user's behalf" },
  { key: "SUPABASE_ANON_KEY", used: "Verifying a caller's session" },
  /*
   * Only `send-seo-digest` reads this. The label said "invites, alerts,
   * password resets", which was wrong and alarming in the one place that must
   * not be: a panel read while something is already broken. Transactional
   * mail — password resets, auth links — goes through Supabase's own mailer
   * via `auth-email-hook`, which needs no key here, so this being unset costs
   * the SEO digest and nothing a customer sees.
   */
  { key: "RESEND_API_KEY", used: "The weekly SEO digest only — not password resets or auth email" },
  { key: "INTERNAL_TRIGGER_SECRET", used: "Letting pg_cron call the scheduled workers" },
  /*
   * The two that decide whether lead sourcing works, and whether it is only
   * us using it.
   *
   * RAILWAY_API_KEY is sent as X-API-Key and Bearer on every search, enrich
   * and verify, and OutReign treats it as optional -- without it the requests
   * still go, unauthenticated. The lead service mirrors that: its
   * require_api_access is documented as "UNSET MEANS OPEN", so its product
   * endpoints are only gated once API_ACCESS_KEYS is set there, and its own
   * docstring states the cost plainly -- "anyone who knows the URL can spend
   * the account's provider credits through /search and /enrich".
   *
   * Turning that gate on safely means knowing this key is set here FIRST,
   * because setting API_ACCESS_KEYS there while this is unset locks out our
   * own app. There was no way to see it, which is the only reason it is here.
   */
  { key: "RAILWAY_LEADS_API_URL", used: "Where lead search, enrich and verify are sent. Unset: search silently finds nothing" },
  { key: "RAILWAY_API_KEY", used: "Authenticates us to the lead service. Unset: requests still go, unauthenticated — set this before enabling API_ACCESS_KEYS there" },
] as const;

/** First 8 hex of SHA-256. Enough to compare two values, useless for recovering one. */
async function fingerprint(value: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(value));
  return [...new Uint8Array(digest)].slice(0, 4).map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Which data providers are out of credit, read from the lead service.
 *
 * The providers are not called from here: the waterfall -- ColdIQ, Fiber,
 * Findymail, GetLeads, Monid, Enrich.so, RouterGrowth and the rest -- lives in
 * the salesos service that RAILWAY_LEADS_API_URL points at, and that service
 * is the only place that knows which of their accounts are empty. It latches
 * each one when a call comes back 402 (or, for GetLeads, a cheerful 200
 * carrying `credits_exhausted`) and skips that leg until a backoff expires.
 *
 * Nothing here duplicates that state. A provider out of balance is otherwise
 * invisible: the search still answers, with fewer or no contacts, and a run
 * reads as a weak ICP rather than an empty wallet.
 *
 * It rides on this probe rather than a function of its own because this is
 * already the System Health screen's question -- "what does this deployment
 * actually have upstream, and is it working" -- and the screen is admin-only,
 * which this answer has to be: it names which suppliers we buy from.
 */
interface ProviderRow {
  provider: string;
  configured: boolean;
  out_of_credits: boolean;
  retry_in_seconds: number;
  consecutive_empty_checks: number;
  since: string | null;
  /** How much is left, for the vendors that publish a balance call. */
  balance?: {
    remaining: number | null;
    limit: number | null;
    resets_on: string | null;
    unit: string;
    breakdown: Record<string, number> | null;
    unlimited?: boolean;
    /** Set only when the latest read failed and this is the last good one. */
    read_at?: string | null;
  };
  /** Why a vendor with a balance call gave no number (never a key). */
  balance_note?: string | null;
  /** Set when this vendor is paid through another vendor's wallet. */
  balance_via?: string | null;
}

async function providerStatus(): Promise<{
  available: boolean;
  note: string;
  providers: ProviderRow[];
  out_of_credits: string[];
}> {
  const unavailable = (note: string) => ({ available: false, note, providers: [], out_of_credits: [] });

  const base = Deno.env.get("RAILWAY_LEADS_API_URL");
  if (!base) return unavailable("RAILWAY_LEADS_API_URL is not set, so the lead service cannot be reached.");

  // The operator key, which is NOT RAILWAY_API_KEY. That one is the product
  // key every search already sends; this endpoint is behind the service's
  // operator gate and fails closed, so a product key gets a 401 from it.
  const adminKey = Deno.env.get("SALESOS_ADMIN_KEY");
  if (!adminKey) {
    return unavailable(
      "SALESOS_ADMIN_KEY is not set. Add it as an edge function secret, matching ADMIN_API_KEY on the lead service, to see which providers are out of credit.",
    );
  }

  // The same base is configured with a verb already on it in some
  // deployments, so strip one before appending ours.
  const url = base.replace(/\/+$/, "").replace(/\/(search|docs|health|verify|enrich)$/, "") + "/providers/status";
  try {
    const res = await fetch(url, {
      headers: { "X-Admin-Key": adminKey },
      signal: AbortSignal.timeout(10_000),
    });
    if (res.status === 401) return unavailable("The lead service rejected SALESOS_ADMIN_KEY.");
    if (res.status === 503) {
      // The service's operator gate fails closed: with neither ADMIN_API_KEY
      // nor BILLING_ADMIN_KEY set there, every operator endpoint answers 503.
      // That is a configuration state, not an outage, and "answered 503" reads
      // like the service is down when it is running perfectly well.
      return unavailable(
        "The lead service has no operator key configured. Set ADMIN_API_KEY on that service and the same value as SALESOS_ADMIN_KEY here.",
      );
    }
    if (res.status === 404) {
      return unavailable("The lead service has not deployed /providers/status yet.");
    }
    if (!res.ok) return unavailable(`The lead service answered ${res.status}.`);
    const body = await res.json();
    const providers: ProviderRow[] = Array.isArray(body?.providers) ? body.providers : [];
    const empty = providers.filter((p) => p.out_of_credits).map((p) => p.provider);
    return {
      available: true,
      note: empty.length === 0
        ? "Every provider has credit."
        : `${empty.length} provider${empty.length === 1 ? " is" : "s are"} out of credit and being skipped.`,
      providers,
      out_of_credits: empty,
    };
  } catch (err) {
    return unavailable(`The lead service could not be reached: ${err instanceof Error ? err.message : "unknown error"}`);
  }
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });

  const unauth = await requireInternalOrAdmin(req);
  if (unauth) return unauth;

  // The admin dashboard's vendor credits card asks for the providers alone,
  // on every load, so it skips the secrets list and the call to Google.
  const body = await req.json().catch(() => ({}));
  if (body && typeof body === "object" && (body as { only?: unknown }).only === "providers") {
    return new Response(JSON.stringify({ providers: await providerStatus() }), {
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const secrets = [];
  for (const { key, used } of SECRETS) {
    const value = Deno.env.get(key) ?? "";
    secrets.push({
      key,
      used,
      present: value.length > 0,
      length: value.length,
      fingerprint: value ? await fingerprint(value) : null,
      /*
       * A value that is only whitespace, or that still has quotes around it,
       * is set as far as `Deno.env.get` is concerned and wrong everywhere it
       * is used. Pasting into a secrets box is exactly where that happens.
       */
      suspicious: value.length > 0 && (value.trim().length !== value.length || /^["']|["']$/.test(value)),
    });
  }

  const missing = secrets.filter((s) => !s.present).map((s) => s.key);
  const suspicious = secrets.filter((s) => s.suspicious).map((s) => s.key);

  /*
   * Presence is not correctness, and the gap between the two is where Google
   * sign-in lived for days: the secret was set, the right length, and wrong.
   * So the pair is put to Google itself.
   *
   * Scope, stated because it is the part that misleads: this reads the EDGE
   * FUNCTION secret. The auth provider keeps its own separate copy of the
   * same credential, and that copy is what signs users in. A "valid" verdict
   * here therefore proves the secret exists in a working form and narrows a
   * sign-in failure to the auth provider's copy being a different, older one.
   */
  const providers = await providerStatus();

  const google = await verifyGoogleCredential(
    Deno.env.get("GOOGLE_CLIENT_ID") ?? "",
    Deno.env.get("GOOGLE_CLIENT_SECRET") ?? "",
  );

  return new Response(
    JSON.stringify({
      ok: missing.length === 0 && suspicious.length === 0,
      missing,
      suspicious,
      secrets,
      providers,
      google: {
        ...google,
        scope:
          "Checked against Google. This is the copy the edge functions use for Gmail. The auth provider keeps a separate copy for sign-in, which this cannot read.",
      },
      note:
        missing.length === 0 && suspicious.length === 0
          ? "Every secret these functions read is set."
          : "A missing or padded secret fails at runtime, usually as a generic error.",
    }),
    { headers: { ...corsHeaders, "Content-Type": "application/json" } },
  );
});
