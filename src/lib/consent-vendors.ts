import type { Purpose } from "./consent";

/**
 * Who actually receives data, in one place.
 *
 * The banner used to name its vendors in a sentence typed into the JSX, and
 * that sentence had already drifted: it listed Lovable and Google, which this
 * codebase does not load, while the loader registry carried Ahrefs, Opinly,
 * PostHog, Firebase, HeyCatch, GetLeads and RB2B. A disclosure maintained by
 * hand is a disclosure that goes stale the first time somebody adds a script,
 * and a stale one is worse than none: it is a specific claim about where
 * personal data goes, and it was wrong.
 *
 * So the list lives here, the loaders key off it, the panel renders from it,
 * and consent-vendors.test.ts fails when a script loads for a purpose with no
 * vendor declared for it.
 *
 * CONSENT_VERSION is derived from the ids. Add or remove a vendor and it
 * changes, which makes every stored answer stale and asks again -- because an
 * answer given about one set of recipients is not an answer about a different
 * set. That is the part a hand-written list cannot do at all.
 */
export interface Vendor {
  /** Stable, and the key a loader is registered under. Never reuse one. */
  id: string;
  name: string;
  purpose: Purpose;
  /** One plain line. This is read by someone deciding, not by a lawyer. */
  what: string;
  policy: string;
  /**
   * "app": loaded by consent-trackers.ts, and gated by a choice here.
   *
   * "platform": loaded by the host rather than this code, so it is disclosed
   * but has no loader to match. Declaring the difference keeps the drift
   * guard honest -- without it, either the guard breaks or the vendor quietly
   * disappears from the disclosure.
   */
  loadedBy: "app" | "platform";
}

export const VENDORS: readonly Vendor[] = [
  {
    id: "ahrefs",
    name: "Ahrefs Analytics",
    purpose: "analytics",
    what: "Counts page views and where visits came from.",
    policy: "https://ahrefs.com/privacy",
    loadedBy: "app",
  },
  {
    id: "opinly",
    name: "Opinly",
    purpose: "analytics",
    what: "Measures how pages perform against competitors.",
    policy: "https://opinly.ai/privacy",
    loadedBy: "app",
  },
  {
    id: "posthog",
    name: "PostHog",
    purpose: "analytics",
    what: "Records which features and buttons get used, so we know what to fix.",
    policy: "https://posthog.com/privacy",
    loadedBy: "app",
  },
  {
    id: "firebase",
    name: "Firebase",
    purpose: "analytics",
    what: "Delivers browser notifications you have asked for.",
    policy: "https://firebase.google.com/support/privacy",
    loadedBy: "app",
  },
  {
    id: "heycatch",
    name: "HeyCatch",
    purpose: "advertising",
    what: "Measures which ads led to a signup.",
    policy: "https://heycatch.com/privacy",
    loadedBy: "app",
  },
  {
    id: "getleads",
    name: "GetLeads",
    purpose: "advertising",
    what: "Identifies the company a visit came from, not the person.",
    policy: "https://getleads.io/privacy-policy",
    loadedBy: "app",
  },
  {
    id: "rb2b",
    name: "RB2B",
    purpose: "advertising",
    what: "Identifies the company a visit came from, not the person.",
    policy: "https://www.rb2b.com/privacy-policy",
    loadedBy: "app",
  },
] as const;

export function vendorsFor(purpose: Purpose): Vendor[] {
  return VENDORS.filter((v) => v.purpose === purpose);
}

/**
 * A short, deterministic fingerprint of the vendor list.
 *
 * FNV-1a over the sorted ids: same list, same value, on every build and in
 * every browser, with no dependency and no build step. It only has to detect
 * change, not resist an attacker.
 */
function fingerprint(ids: string[]): string {
  let hash = 0x811c9dc5;
  for (const char of ids.slice().sort().join(",")) {
    hash ^= char.charCodeAt(0);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

/** Bump automatically whenever the recipients change. */
export const CONSENT_VERSION = fingerprint(VENDORS.map((v) => v.id));
