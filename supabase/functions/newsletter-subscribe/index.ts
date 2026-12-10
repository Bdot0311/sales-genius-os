import { corsHeaders } from "npm:@supabase/supabase-js@2/cors";
import { clientIp, rateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";
import { createNewsletterSubscribeHandler } from "./subscribe.ts";

Deno.serve(createNewsletterSubscribeHandler({
  // Call fetch as a function. Passing globalThis.fetch unbound throws in runtimes
  // that require the window/global receiver.
  fetch: (input: RequestInfo | URL, init?: RequestInit) => globalThis.fetch(input, init),
  corsHeaders,
  getEnv: () => ({
    lovableKey: Deno.env.get("LOVABLE_API_KEY"),
    connectionKey: Deno.env.get("GHOST_API_KEY"),
    newsletterSlug: Deno.env.get("GHOST_NEWSLETTER_SLUG"),
    siteUrl: Deno.env.get("GHOST_SITE_URL"),
  }),
  rateLimit,
  clientIp,
  rateLimitResponse,
}));
