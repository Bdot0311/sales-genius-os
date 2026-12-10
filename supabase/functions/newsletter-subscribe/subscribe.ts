// Public landing-page signup with double opt-in. A new address gets Ghost's
// signup confirmation email and becomes a member only after clicking it, so
// nobody can subscribe someone else. A new member and an existing one get the
// same { success: true }, so the response never reveals membership.
//
// Filter values stay inside quoted NQL and are percent-encoded. The email
// check allows +, &, # and other query characters; a raw + is decoded as a
// space, so the lookup misses and Ghost then rejects the create.

export const NEWSLETTER_SUBSCRIBE_LIMIT = { max: 10, windowSeconds: 3600 } as const;

const GHOST_GATEWAY = "https://connector-gateway.lovable.dev/ghost";
export const DEFAULT_GHOST_SITE_URL = "https://thesignalstandard.app";
// Quotes and whitespace stay rejected. They would break the quoted NQL value
// after the gateway decodes the query string.
const EMAIL_RE = /^[^\s@'"]+@[^\s@'"]+\.[^\s@'"]+$/;

export interface NewsletterSubscribeEnv {
  lovableKey: string | undefined;
  connectionKey: string | undefined;
  newsletterSlug: string | undefined;
  siteUrl?: string | undefined;
}

export interface NewsletterSubscribeDeps {
  fetch: typeof fetch;
  corsHeaders: Record<string, string>;
  getEnv: () => NewsletterSubscribeEnv;
  rateLimit: (
    key: string,
    max: number,
    windowSeconds: number,
  ) => Promise<{ allowed: boolean; retryAfter: number }>;
  clientIp: (req: Request) => string;
  rateLimitResponse: (retryAfter: number, corsHeaders: Record<string, string>) => Response;
}

class GhostRequestError extends Error {
  constructor(readonly status: number, readonly responseBody: string) {
    super(`Ghost [${status}]`);
  }
}

/** Quoted NQL filter, with the value percent-encoded via URLSearchParams. */
export function ghostFilterPath(resource: "members" | "newsletters", field: "email" | "slug", value: string): string {
  const params = new URLSearchParams();
  params.set("filter", `${field}:'${value}'`);
  params.set("limit", "1");
  return `/${resource}/?${params.toString()}`;
}

export function createNewsletterSubscribeHandler(deps: NewsletterSubscribeDeps) {
  const json = (data: unknown, status = 200) => new Response(JSON.stringify(data), {
    status,
    headers: { ...deps.corsHeaders, "Content-Type": "application/json" },
  });

  return async (req: Request): Promise<Response> => {
    if (req.method === "OPTIONS") return new Response("ok", { headers: deps.corsHeaders });
    if (req.method !== "POST") return json({ success: false, error: "POST required" }, 405);

    const limit = await deps.rateLimit(
      `newsletter-subscribe:${deps.clientIp(req)}`,
      NEWSLETTER_SUBSCRIBE_LIMIT.max,
      NEWSLETTER_SUBSCRIBE_LIMIT.windowSeconds,
    );
    if (!limit.allowed) return deps.rateLimitResponse(limit.retryAfter, deps.corsHeaders);

    const body = await req.json().catch(() => null) as { email?: unknown; website?: unknown } | null;
    if (body?.website) return json({ success: true });

    const email = typeof body?.email === "string" ? body.email.trim().toLowerCase() : "";
    if (email.length > 254 || !EMAIL_RE.test(email)) {
      return json({ success: false, error: "Enter a valid email address." });
    }

    const env = deps.getEnv();
    const slug = env.newsletterSlug ?? "default-newsletter";
    const lovableKey = env.lovableKey;
    const connectionKey = env.connectionKey;
    if (!lovableKey || !connectionKey) {
      return json({ success: false, error: "Signup is unavailable right now." });
    }

    const ghost = async <T>(path: string, method = "GET", payload?: unknown): Promise<T> => {
      const response = await deps.fetch(`${GHOST_GATEWAY}${path}`, {
        method,
        headers: {
          Authorization: `Bearer ${lovableKey}`,
          "X-Connection-Api-Key": connectionKey,
          "Content-Type": "application/json",
        },
        ...(payload === undefined ? {} : { body: JSON.stringify(payload) }),
      });
      const text = await response.text();
      if (!response.ok) throw new GhostRequestError(response.status, text);
      return JSON.parse(text) as T;
    };

    const siteUrl = (env.siteUrl || DEFAULT_GHOST_SITE_URL).replace(/\/+$/, "");

    try {
      const { newsletters } = await ghost<{ newsletters: { id: string; name?: string }[] }>(ghostFilterPath("newsletters", "slug", slug));
      const newsletter = newsletters?.[0];
      if (!newsletter?.id) throw new Error("newsletter missing");
      // Existing members keep their own subscription choices and get no email.
      const found = await ghost<{ members: unknown[] }>(ghostFilterPath("members", "email", email));
      if (!found.members?.length) {
        // Recent Ghost versions require an integrity token for public signups;
        // older ones do not issue one, so a missing token is not fatal.
        let integrityToken: string | undefined;
        try {
          const tokenResponse = await deps.fetch(`${siteUrl}/members/api/integrity-token/`);
          if (tokenResponse.ok) integrityToken = (await tokenResponse.text()).trim() || undefined;
        } catch { /* optional */ }
        const sent = await deps.fetch(`${siteUrl}/members/api/send-magic-link/`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email,
            emailType: "signup",
            labels: ["outreign-landing"],
            ...(newsletter.name ? { newsletters: [{ name: newsletter.name }] } : {}),
            ...(integrityToken ? { integrityToken } : {}),
          }),
        });
        if (!sent.ok) throw new GhostRequestError(sent.status, await sent.text());
      }
      return json({ success: true });
    } catch (error) {
      console.error("newsletter-subscribe failed", error instanceof Error ? error.message : error);
      return json({ success: false, error: "Could not subscribe right now. Try again shortly." });
    }
  };
}
