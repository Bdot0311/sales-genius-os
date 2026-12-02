import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const PROBE = readFileSync("supabase/functions/integration-secrets-probe/index.ts", "utf8");
const PANEL = readFileSync("src/pages/admin/SystemHealth.tsx", "utf8");

/**
 * Which data providers are out of credit, on the admin screen.
 *
 * A provider with an empty balance is skipped by the lead service, enrichment
 * does not run, every lead loses the data-freshness points it would have
 * earned, and the run reads as "nothing matched your ICP". A customer reported
 * exactly that, and the only way to find the real cause was to read the lead
 * service's log.
 */
describe("the provider-credit probe", () => {
  it("uses the operator key, not the product key", () => {
    // RAILWAY_API_KEY is the key every search already sends. /providers/status
    // is behind the service's operator gate, which fails closed, so a product
    // key gets a 401 from it.
    expect(PROBE).toContain('Deno.env.get("SALESOS_ADMIN_KEY")');
    expect(PROBE).toContain('"X-Admin-Key"');
    const fn = PROBE.slice(PROBE.indexOf("async function providerStatus"), PROBE.indexOf("serve(async (req)"));
    // The read, not the prose: the comment above it explains why the product
    // key is wrong here, and naming it is the point of that comment.
    expect(fn, "the operator endpoint must not be called with the product key")
      .not.toContain('Deno.env.get("RAILWAY_API_KEY")');
  });

  it("says what to do when the key is not set, instead of failing silently", () => {
    expect(PROBE).toMatch(/SALESOS_ADMIN_KEY is not set/);
    expect(PROBE).toMatch(/edge function secret/i);
  });

  it("names each reachability failure separately", () => {
    // "unavailable" with no reason is what this panel exists to replace.
    // 503 is its own case: the service's operator gate fails closed, so an
    // unset ADMIN_API_KEY there answers 503 on every operator endpoint. That
    // is configuration, not an outage, and it is the state a fresh install is
    // in -- reporting it as "answered 503" sends you looking for a dead
    // service that is running fine.
    for (const needle of [
      "RAILWAY_LEADS_API_URL is not set",
      "rejected SALESOS_ADMIN_KEY",
      "has no operator key configured",
      "has not deployed",
      "could not be reached",
    ]) {
      expect(PROBE, needle).toContain(needle);
    }
  });

  it("never returns a credential", () => {
    const fn = PROBE.slice(PROBE.indexOf("async function providerStatus"), PROBE.indexOf("serve(async (req)"));
    // The only use of the key is the header it is sent in.
    expect(fn.match(/adminKey/g)?.length).toBeLessThanOrEqual(4);
    expect(fn).not.toMatch(/note:.*adminKey|providers:.*adminKey/);
  });

  it("strips a verb already on the configured base url", () => {
    // The same base is configured with /search or /verify on it in some
    // deployments, exactly as email-verify.ts has to handle.
    expect(PROBE).toContain("/(search|docs|health|verify|enrich)$/");
    expect(PROBE).toContain("/providers/status");
  });

  it("does not block the rest of the probe", () => {
    // The secrets answer is the reason this endpoint exists; a lead service
    // that is down must not take it with it.
    const fn = PROBE.slice(PROBE.indexOf("async function providerStatus"), PROBE.indexOf("serve(async (req)"));
    expect(fn).toContain("try {");
    expect(fn).toContain("catch (err)");
    expect(fn).toContain("AbortSignal.timeout");
  });
});

describe("the admin panel that renders it", () => {
  it("reads the probe response rather than the typed client", () => {
    // src/integrations/supabase/types.ts is generated from the live database,
    // so a new RPC does not resolve until it is published, and hand-editing
    // that file is how three earlier objects were silently lost. An edge
    // function needs no client types at all.
    expect(PANEL).toContain("data?.providers");
    expect(PANEL, "no direct rpc for this").not.toContain('rpc("admin_provider_status"');
  });

  it("puts the empty accounts first and tells the operator what to do", () => {
    expect(PANEL).toContain("Number(b.out_of_credits) - Number(a.out_of_credits)");
    expect(PANEL).toContain("Top up this account");
  });

  it("shows how long it has been empty, not just the retry", () => {
    // _exhausted_until is monotonic and answers only "how much longer".
    expect(PANEL).toContain("p.since");
    expect(PANEL).toContain("consecutive_empty_checks");
  });
});
