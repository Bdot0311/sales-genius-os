import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const CSS = readFileSync("src/index.css", "utf8");
const BANNER = readFileSync("src/components/landing/CookieConsentBanner.tsx", "utf8");

/**
 * The consent surface is the one piece of chrome that appears over any page,
 * so it has to look like the site rather than like a browser dialog -- and it
 * must not reach anything else while doing so.
 */
describe("the consent styling stays on the landing side", () => {
  it("is written as its own classes, not as overrides of shared ones", () => {
    // AGENTS.md: landing contrast work is scoped to landing selectors because
    // overriding shared utilities changes the dashboard too.
    expect(CSS).toContain(".consent-sheet");
    for (const shared of [".btn ", "button {", ".card {", "[role=\"switch\"] {"]) {
      const bare = CSS.includes(`\n${shared}`);
      expect(bare, `${shared} must not be restyled globally`).toBe(false);
    }
  });

  it("styles the switch only inside the sheet", () => {
    // shadcn's Switch is used across the dashboard; this must not follow it there.
    // Only where the switch is the SUBJECT of the selector. An existing
    // dashboard rule excludes switches with :not([role="switch"]), which is
    // correctly scoped to body.dashboard-active and is not this.
    const subjects = [...CSS.matchAll(/\[role="switch"\]/g)].filter(
      (m) => !CSS.slice(Math.max(0, m.index! - 6), m.index!).includes(":not("),
    );
    //
    // The dashboard styles its own switches under body.dashboard-active, which
    // is correct and not ours. What must never exist is a BARE rule: the
    // switch is a shared control, so an unscoped selector would follow it
    // into every form in the product.
    expect(subjects.length).toBeGreaterThan(0);
    const scopes = [".consent-sheet", "body.dashboard-active"];
    for (const m of subjects) {
      const line = CSS.slice(CSS.lastIndexOf("\n", m.index!) + 1, m.index! + 20).trimStart();
      expect(scopes.some((s) => line.startsWith(s)), `unscoped switch rule: ${line}`).toBe(true);
    }
  });

  it("uses the landing tokens so both themes get their own values", () => {
    const block = CSS.slice(CSS.indexOf(".consent-sheet"), CSS.indexOf(".consent-muted"));
    expect(block).toContain("--landing-surface");
    expect(block).toContain("--landing-line");
    expect(block).toContain("--landing-copy");
  });
});

/**
 * Withdrawing consent has to be as easy as giving it. The settings dialog
 * previously offered only "Save choices", so someone who opened it from the
 * footer to turn things off had the longest path on the page.
 */
describe("refusing is as easy as accepting", () => {
  it("offers both on the banner", () => {
    const banner = BANNER.slice(BANNER.indexOf('aria-label="Cookie choices"'), BANNER.indexOf("<Dialog"));
    expect(banner).toContain("Reject all");
    expect(banner).toContain("Accept all");
  });

  it("offers both in the settings dialog too", () => {
    const dialog = BANNER.slice(BANNER.indexOf("<Dialog"));
    expect(dialog).toContain("Reject all");
    expect(dialog).toContain("Accept all");
    expect(dialog).toContain("Save choices");
  });
});
