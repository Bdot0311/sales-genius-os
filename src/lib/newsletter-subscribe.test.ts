import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import {
  createNewsletterSubscribeHandler,
  ghostFilterPath,
  NEWSLETTER_SUBSCRIBE_LIMIT,
  type NewsletterSubscribeDeps,
} from "../../supabase/functions/newsletter-subscribe/subscribe.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const DUPLICATE_BODY = JSON.stringify({
  errors: [{
    message: "Validation error, cannot save member.",
    context: "Member already exists. Attempting to add member with existing email address",
    type: "ValidationError",
    property: "email",
  }],
});

interface GhostScript {
  newsletters?: { id: string }[];
  members?: unknown[];
  memberLookupStatus?: number;
  postStatus?: number;
  postBody?: string;
  slug?: string | undefined;
  allowed?: boolean;
  keys?: boolean;
}

function harness(script: GhostScript = {}) {
  const calls: { url: string; method: string; body?: string }[] = [];
  const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";
    calls.push({ url, method, body: typeof init?.body === "string" ? init.body : undefined });
    if (url.includes("/newsletters/")) {
      return new Response(JSON.stringify({ newsletters: script.newsletters ?? [{ id: "nl_1" }] }), { status: 200 });
    }
    if (method === "POST") {
      return new Response(script.postBody ?? JSON.stringify({ members: [{ id: "created" }] }), {
        status: script.postStatus ?? 201,
      });
    }
    return new Response(
      script.memberLookupStatus && script.memberLookupStatus >= 400
        ? "lookup failed"
        : JSON.stringify({ members: script.members ?? [] }),
      { status: script.memberLookupStatus ?? 200 },
    );
  });
  const rateLimit = vi.fn(async () => ({
    allowed: script.allowed ?? true,
    retryAfter: script.allowed === false ? NEWSLETTER_SUBSCRIBE_LIMIT.windowSeconds : 0,
  }));
  const rateLimitResponse = vi.fn((retryAfter: number, corsHeaders: Record<string, string>) => new Response(
    JSON.stringify({ error: "Rate limit exceeded. Please slow down." }),
    {
      status: 429,
      headers: { ...corsHeaders, "Content-Type": "application/json", "Retry-After": String(retryAfter) },
    },
  ));
  const deps: NewsletterSubscribeDeps = {
    fetch: fetchImpl as typeof fetch,
    corsHeaders: CORS,
    getEnv: () => ({
      lovableKey: script.keys === false ? undefined : "lovable-test",
      connectionKey: script.keys === false ? undefined : "ghost-test",
      newsletterSlug: script.slug,
    }),
    rateLimit,
    clientIp: () => "203.0.113.8",
    rateLimitResponse,
  };
  return { handler: createNewsletterSubscribeHandler(deps), calls, fetchImpl, rateLimit };
}

function post(body: unknown) {
  return new Request("https://example.test/newsletter-subscribe", {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-forwarded-for": "203.0.113.8" },
    body: JSON.stringify(body),
  });
}

const memberCalls = (calls: { url: string; method: string; body?: string }[], method: string) =>
  calls.filter((call) => call.method === method && call.url.includes("/members/"));

describe("newsletter subscribe", () => {
  it("percent-encodes plus, ampersand and hash in the member lookup filter", async () => {
    for (const email of ["jane+news@example.com", "jane&news@example.com", "jane#news@example.com"]) {
      const { handler, calls } = harness();
      const response = await handler(post({ email: `  ${email.toUpperCase()}  ` }));
      expect(response.status).toBe(200);
      expect(await response.json()).toEqual({ success: true });
      const lookup = memberCalls(calls, "GET")[0];
      const url = new URL(lookup.url);
      const special = email.match(/[+&#]/)![0];
      expect(url.origin + url.pathname).toBe("https://connector-gateway.lovable.dev/ghost/members/");
      expect([...url.searchParams.keys()]).toEqual(["filter", "limit"]);
      // A raw + would decode as a space here, and a raw & or # would drop the rest of the filter.
      expect(url.searchParams.get("filter")).toBe(`email:'${email}'`);
      expect(url.searchParams.get("limit")).toBe("1");
      expect(url.hash).toBe("");
      expect(lookup.url).toContain(encodeURIComponent(special));
      expect(lookup.url).toBe(`https://connector-gateway.lovable.dev/ghost${ghostFilterPath("members", "email", email)}`);
    }
  });

  it("encodes the newsletter slug the same way", async () => {
    const { handler, calls } = harness({ slug: "signal+weekly" });
    await handler(post({ email: "jane@example.com" }));
    const lookup = calls.find((call) => call.url.includes("/newsletters/"));
    const url = new URL(lookup!.url);
    expect(url.searchParams.get("filter")).toBe("slug:'signal+weekly'");
    expect(lookup!.url).toContain(encodeURIComponent("+"));
    expect(url.hash).toBe("");
  });

  it("does not create a member who is already on the list", async () => {
    const { handler, calls } = harness({ members: [{ id: "already", email: "jane+news@example.com" }] });
    const response = await handler(post({ email: "jane+news@example.com" }));
    const existingBody = await response.json();
    expect(existingBody).toEqual({ success: true });
    expect(memberCalls(calls, "POST")).toEqual([]);
    const created = harness();
    const createdResponse = await created.handler(post({ email: "jane+news@example.com" }));
    expect(await createdResponse.json()).toEqual(existingBody);
    expect(JSON.parse(memberCalls(created.calls, "POST")[0].body!)).toEqual({
      members: [{
        email: "jane+news@example.com",
        labels: ["outreign-landing"],
        newsletters: [{ id: "nl_1" }],
      }],
    });
  });

  it("answers success when Ghost rejects the create as a duplicate member", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const { handler, calls } = harness({ postStatus: 422, postBody: DUPLICATE_BODY });
    const response = await handler(post({ email: "jane+news@example.com" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(memberCalls(calls, "POST")).toHaveLength(1);
    expect(logged).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  it("keeps other Ghost failures generic", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => {});
    const duplicateWordedDifferently = harness({
      postStatus: 422,
      postBody: JSON.stringify({ errors: [{ message: "Invalid email address" }] }),
    });
    const rejected = await duplicateWordedDifferently.handler(post({ email: "jane@example.com" }));
    expect(rejected.status).toBe(200);
    expect(await rejected.json()).toEqual({ success: false, error: "Could not subscribe right now. Try again shortly." });

    const serverError = harness({ postStatus: 500, postBody: "Member already exists" });
    const failed = await serverError.handler(post({ email: "jane@example.com" }));
    expect(await failed.json()).toEqual({ success: false, error: "Could not subscribe right now. Try again shortly." });

    const lookupDown = harness({ memberLookupStatus: 422, members: [] });
    const missed = await lookupDown.handler(post({ email: "jane@example.com" }));
    expect(await missed.json()).toEqual({ success: false, error: "Could not subscribe right now. Try again shortly." });
    expect(memberCalls(lookupDown.calls, "POST")).toEqual([]);
    logged.mockRestore();
  });

  it("short-circuits the honeypot before calling Ghost", async () => {
    const { handler, fetchImpl } = harness();
    const response = await handler(post({ email: "jane+news@example.com", website: "https://spam.test" }));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ success: true });
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("rejects quotes, whitespace and other invalid addresses before lookup", async () => {
    const { handler, fetchImpl } = harness();
    for (const email of ["", "not-an-email", "jane doe@example.com", "o'hara@example.com", 'jane"x@example.com', "a@b", `${"a".repeat(250)}@b.co`]) {
      const response = await handler(post({ email }));
      expect(response.status, email).toBe(200);
      expect(await response.json(), email).toEqual({ success: false, error: "Enter a valid email address." });
    }
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("limits each IP to ten POSTs an hour and does not call Ghost when the limit is spent", async () => {
    const { handler, fetchImpl, rateLimit } = harness({ allowed: false });
    const response = await handler(post({ email: "jane@example.com" }));
    expect(NEWSLETTER_SUBSCRIBE_LIMIT).toEqual({ max: 10, windowSeconds: 3600 });
    expect(rateLimit).toHaveBeenCalledWith("newsletter-subscribe:203.0.113.8", 10, 3600);
    expect(response.status).toBe(429);
    expect(response.headers.get("Retry-After")).toBe("3600");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("returns 405 for non-POST and still answers the CORS preflight", async () => {
    const { handler, fetchImpl } = harness();
    const get = await handler(new Request("https://example.test/newsletter-subscribe", { method: "GET" }));
    expect(get.status).toBe(405);
    expect(await get.json()).toEqual({ success: false, error: "POST required" });
    const preflight = await handler(new Request("https://example.test/newsletter-subscribe", { method: "OPTIONS" }));
    expect(preflight.status).toBe(200);
    expect(await preflight.text()).toBe("ok");
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it("wires the Deno entry to the shared limiter and the testable handler", () => {
    const index = readFileSync("supabase/functions/newsletter-subscribe/index.ts", "utf8");
    const logic = readFileSync("supabase/functions/newsletter-subscribe/subscribe.ts", "utf8");
    expect(index).toContain("createNewsletterSubscribeHandler");
    expect(index).toContain('from "../_shared/rate-limit.ts"');
    expect(index).toContain("Deno.serve");
    expect(index).not.toMatch(/filter=(email|slug):/);
    expect(logic).not.toMatch(/filter=\$\{|filter=(email|slug):'\$\{/);
    expect(readFileSync("src/components/landing/NewsletterSignup.tsx", "utf8"))
      .toContain('supabase.functions.invoke("newsletter-subscribe"');
    expect(readFileSync("supabase/config.toml", "utf8")).not.toContain("[functions.newsletter-subscribe]");
  });
});
