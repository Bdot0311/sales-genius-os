import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CONSENT_VERSION, VENDORS, vendorsFor } from "./consent-vendors";

const TRACKERS = readFileSync("src/lib/consent-trackers.ts", "utf8");
const CONSENT = readFileSync("src/lib/consent.ts", "utf8");
const PANEL = readFileSync("src/components/landing/CookieConsentBanner.tsx", "utf8");

/**
 * The disclosure has to describe what the site actually loads.
 *
 * It used to be a sentence typed into the panel, and it had already drifted:
 * it named Lovable and Google, which this codebase does not load, and that
 * is a specific claim about where personal data goes.
 */
describe("every script that loads has a vendor declared", () => {
  const loaderIds = [...TRACKERS.matchAll(/\bid:\s*"([a-z0-9-]+)"/g)].map((m) => m[1]);

  it("finds the loaders at all", () => {
    expect(loaderIds.length).toBeGreaterThan(3);
  });

  it("names a declared vendor for each one", () => {
    const declared = new Set(VENDORS.map((v) => v.id));
    const undisclosed = loaderIds.filter((id) => !declared.has(id));
    expect(
      undisclosed,
      `loaded but not disclosed to the visitor: ${undisclosed.join(", ")}`,
    ).toEqual([]);
  });

  it("files each one under the purpose its loader is gated on", () => {
    // A vendor disclosed under Analytics but loaded on the advertising
    // consent would be gated by a choice the visitor did not make for it.
    for (const m of TRACKERS.matchAll(/\bid:\s*"([a-z0-9-]+)",\s*\n?\s*purpose:\s*"(\w+)"/g)) {
      const vendor = VENDORS.find((v) => v.id === m[1]);
      expect(vendor, m[1]).toBeTruthy();
      expect(vendor!.purpose, `${m[1]} is gated on ${m[2]}`).toBe(m[2]);
    }
  });

  it("marks anything with no loader as loaded by the platform", () => {
    // Honest in both directions: a vendor the host injects is still disclosed,
    // and saying so is what keeps the check above strict.
    const loaded = new Set(loaderIds);
    for (const v of VENDORS) {
      if (!loaded.has(v.id)) expect(v.loadedBy, v.id).toBe("platform");
      else expect(v.loadedBy, v.id).toBe("app");
    }
  });

  it("gives every vendor somewhere to read the detail", () => {
    for (const v of VENDORS) {
      expect(v.policy, v.id).toMatch(/^https:\/\//);
      expect(v.what.length, v.id).toBeGreaterThan(10);
    }
  });
});

/**
 * An answer given about one set of recipients is not an answer about a
 * different set. This is the part a hand-written list cannot do.
 */
describe("the stored answer is tied to the list it was given about", () => {
  it("derives a version from the ids", () => {
    expect(CONSENT_VERSION).toMatch(/^[a-z0-9]+$/);
  });

  it("changes when a vendor is added or removed, and not otherwise", async () => {
    // Recomputed the same way the module does, so this tests the property
    // rather than restating the constant.
    const fp = (ids: string[]) => {
      let h = 0x811c9dc5;
      for (const c of ids.slice().sort().join(",")) {
        h ^= c.charCodeAt(0);
        h = Math.imul(h, 0x01000193) >>> 0;
      }
      return h.toString(36);
    };
    const ids = VENDORS.map((v) => v.id);
    expect(fp(ids)).toBe(CONSENT_VERSION);
    expect(fp([...ids].reverse()), "order must not matter").toBe(CONSENT_VERSION);
    expect(fp([...ids, "newvendor"]), "adding one must change it").not.toBe(CONSENT_VERSION);
    expect(fp(ids.slice(1)), "removing one must change it").not.toBe(CONSENT_VERSION);
  });

  it("stores the version with the choice and re-asks when it differs", () => {
    expect(CONSENT).toContain("v: CONSENT_VERSION");
    expect(CONSENT).toContain("saved.v !== CONSENT_VERSION");
  });
});

/**
 * The disclosure lives in the privacy policy, not in the consent dialog.
 *
 * A consent panel is for deciding, and a list of supplier names is not what
 * the decision turns on. It still has to be findable, though, so it renders
 * on the policy page from the same registry -- which is what stops it going
 * stale the way the hand-typed sentence did.
 */
describe("the names are in the policy, not the dialog", () => {
  const PRIVACY = readFileSync("src/pages/Privacy.tsx", "utf8");

  it("renders them on the privacy page from the registry", () => {
    expect(PRIVACY).toContain("consent-vendors");
    expect(PRIVACY).toContain("VENDORS.filter");
    expect(PRIVACY).toContain("vendor.policy");
  });

  it("names no vendor in the consent dialog", () => {
    for (const name of ["PostHog", "Ahrefs", "Opinly", "RB2B", "GetLeads", "HeyCatch", "Firebase"]) {
      expect(PANEL, `${name} must not appear in the consent UI`).not.toContain(name);
    }
  });

  it("points the dialog at the policy, so the list is still reachable", () => {
    // Removing the names without leaving a route to them would be the one
    // version of this that is worse than the sentence it replaced.
    expect(PANEL).toContain("/privacy");
  });

  it("hard-codes no vendor name on the policy page either", () => {
    const body = PRIVACY.slice(PRIVACY.indexOf('id: "cookies"'), PRIVACY.indexOf('id: "gmail-data-use"'));
    for (const name of ["PostHog", "Ahrefs", "RB2B", "GetLeads"]) {
      expect(body, `${name} should come from the registry`).not.toContain(name);
    }
  });

  it("covers both purposes", () => {
    expect(vendorsFor("analytics").length).toBeGreaterThan(0);
    expect(vendorsFor("advertising").length).toBeGreaterThan(0);
  });
});
