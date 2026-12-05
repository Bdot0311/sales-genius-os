import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  LOW_ABSOLUTE,
  balanceLine,
  formatAmount,
  noBalanceText,
  percentLeft,
  vendorName,
  vendorState,
  vendorsToShow,
  type VendorRow,
} from "./vendor-credits";

/**
 * Brandon asked for one card in the admin panel listing every data vendor and
 * its credits, so he knows when to top up. The earlier work only said which
 * vendor was already out, inside the secrets check on System Health, and
 * dropped the Fiber balance the lead service already sent.
 */
const row = (provider: string, extra: Partial<VendorRow> = {}): VendorRow => ({
  provider,
  configured: true,
  out_of_credits: false,
  retry_in_seconds: 0,
  consecutive_empty_checks: 0,
  since: null,
  ...extra,
});

describe("vendor credit states", () => {
  it("is empty when latched or at zero", () => {
    expect(vendorState(row("coldiq", { out_of_credits: true }))).toBe("empty");
    expect(vendorState(row("wiza", { balance: { remaining: 0, limit: null, resets_on: null, breakdown: null } }))).toBe("empty");
  });

  it("is low under 15% of the allowance, or at a small count with no allowance", () => {
    expect(vendorState(row("fiber", { balance: { remaining: 20, limit: 5000, resets_on: null, breakdown: null } }))).toBe("low");
    expect(vendorState(row("fiber", { balance: { remaining: 4000, limit: 5000, resets_on: null, breakdown: null } }))).toBe("ok");
    expect(vendorState(row("enrichso", { balance: { remaining: LOW_ABSOLUTE, limit: null, resets_on: null, breakdown: null } }))).toBe("low");
    expect(vendorState(row("enrichso", { balance: { remaining: 840, limit: null, resets_on: null, breakdown: null } }))).toBe("ok");
  });

  it("does not call an unlimited plan or a vendor without a balance call low", () => {
    expect(vendorState(row("moltsets", { balance: { remaining: null, limit: null, resets_on: null, breakdown: null, unlimited: true } }))).toBe("ok");
    expect(vendorState(row("getleads"))).toBe("unknown");
  });

  it("lists empty, then low, then the rest, and leaves out vendors with no key", () => {
    const shown = vendorsToShow([
      row("wiza", { balance: { remaining: 900, limit: null, resets_on: null, breakdown: null } }),
      row("treg", { configured: false }),
      row("fiber", { balance: { remaining: 20, limit: 5000, resets_on: null, breakdown: null } }),
      row("coldiq", { out_of_credits: true }),
    ]).map((r) => r.provider);
    expect(shown).toEqual(["coldiq", "fiber", "wiza"]);
  });

  it("gives a bar only when there is an allowance", () => {
    expect(percentLeft({ remaining: 20, limit: 5000, resets_on: null, breakdown: null })).toBe(0);
    expect(percentLeft({ remaining: 2500, limit: 5000, resets_on: null, breakdown: null })).toBe(50);
    expect(percentLeft({ remaining: 2500, limit: null, resets_on: null, breakdown: null })).toBeNull();
  });

  it("uses the vendors' own names", () => {
    expect(vendorName("enrichso")).toBe("Enrich.so");
    expect(vendorName("somethingnew")).toBe("somethingnew");
  });
});

describe("the card on the admin dashboard", () => {
  const CARD = readFileSync("src/components/admin/VendorCreditsCard.tsx", "utf8");
  const DASH = readFileSync("src/components/admin/AdminDashboard.tsx", "utf8");
  const PROBE = readFileSync("supabase/functions/integration-secrets-probe/index.ts", "utf8");

  it("is on the dashboard and loads by itself", () => {
    expect(DASH).toContain("<VendorCreditsCard />");
    expect(CARD).toMatch(/useEffect\(\(\) => \{\s*void load\(\);\s*\}, \[\]\)/);
  });

  it("asks the probe for the providers alone, which skips the secrets list and Google", () => {
    expect(CARD).toContain('body: { only: "providers" }');
    const fast = PROBE.slice(PROBE.indexOf('.only === "providers"'), PROBE.indexOf("const secrets = []"));
    expect(fast).toContain("providerStatus()");
    expect(fast).not.toContain("verifyGoogleCredential");
    // Still behind the admin check, which runs first.
    expect(PROBE.indexOf("requireInternalOrAdmin(req)")).toBeLessThan(PROBE.indexOf('.only === "providers"'));
  });

  it("never shows a zero it did not read", () => {
    expect(CARD).toContain("b && b.remaining !== null");
    expect(CARD).toContain("noBalanceText(r)");
  });
});

describe("a vendor whose balance could not be read says why", () => {
  it("shows the lead service's reason when it gives one", () => {
    expect(noBalanceText(row("enrichso", { balance_note: "balance call answered 403" }))).toBe(
      "Balance not read: balance call answered 403.",
    );
  });

  it("keeps the old line when there is no reason", () => {
    expect(noBalanceText(row("coldiq"))).toBe(
      "No balance reading from this vendor. It shows here once it runs out.",
    );
    expect(noBalanceText(row("coldiq", { balance_note: "  " }))).toContain("No balance reading");
  });
});

describe("a balance kept from an earlier read says how old it is", () => {
  it("shows when it was last read", () => {
    const card = readFileSync("src/components/admin/VendorCreditsCard.tsx", "utf8");
    expect(card).toContain("b.read_at ? ` · last read ");
  });
});

describe("wallets in dollars and vendors paid through another", () => {
  it("writes a dollar wallet as money, with its own low mark", () => {
    const b = { remaining: 24.25, limit: null, resets_on: null, unit: "usd", breakdown: null };
    expect(balanceLine(b)).toBe("$24.25 left");
    expect(vendorState(row("routergrowth", { balance: b }))).toBe("ok");
    expect(vendorState(row("routergrowth", { balance: { ...b, remaining: 6 } }))).toBe("low");
    expect(formatAmount(0.72, "usd")).toBe("$0.72");
  });

  it("keeps credits and tokens as counts", () => {
    expect(balanceLine({ remaining: 1240, limit: 5000, resets_on: null, unit: "credits", breakdown: null })).toBe(
      "1,240 of 5,000 credits left",
    );
    expect(balanceLine({ remaining: 640, limit: null, resets_on: null, unit: "tokens", breakdown: null })).toBe(
      "640 tokens left",
    );
  });

  it("says when a vendor is paid from another wallet", () => {
    expect(noBalanceText(row("contactout", { balance_via: "monid" }))).toBe(
      "Paid from your Monid wallet, shown under Monid.",
    );
  });
});
