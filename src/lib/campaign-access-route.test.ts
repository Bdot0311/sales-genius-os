import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { CAMPAIGN_ACCESS_SEARCH, settingsLocationFromLegacy } from "./legacy-settings-route";

const APP = readFileSync("src/App.tsx", "utf8");
const TOML = readFileSync("netlify.toml", "utf8");
const EMAIL = readFileSync(
  "supabase/functions/_shared/transactional-email-templates/campaign-setup-access-request.tsx",
  "utf8",
);
const CARD = readFileSync("src/components/settings/SupportAccessCard.tsx", "utf8");

describe("campaign access lands on Settings", () => {
  it("keeps the grant tab when the old path is opened", () => {
    expect(settingsLocationFromLegacy(CAMPAIGN_ACCESS_SEARCH)).toBe("/settings?tab=support-access");
    expect(settingsLocationFromLegacy("")).toBe("/settings");
    expect(settingsLocationFromLegacy("?tab=support-access", "#done")).toBe("/settings?tab=support-access#done");
  });

  it("the SPA route redirects and keeps the query", () => {
    expect(APP).toContain('path="/dashboard/settings"');
    expect(APP).toContain("LegacySettingsRedirect");
    expect(APP).toContain("settingsLocationFromLegacy(search, hash)");
  });

  it("Netlify redirects the same path before the SPA fallback, without swallowing the query", () => {
    const rule = TOML.indexOf('from = "/dashboard/settings"');
    const fallback = TOML.lastIndexOf('from = "/*"');
    expect(rule).toBeGreaterThan(-1);
    expect(rule).toBeLessThan(fallback);
    const block = TOML.slice(rule, TOML.indexOf("[[", rule + 5));
    expect(block).toContain('to = "/settings"');
    expect(block).not.toContain("?");
  });

  it("the access email links the live page, and a granted account shows success", () => {
    expect(EMAIL).toContain("const APP_URL = 'https://outreign.io'");
    expect(EMAIL).toContain("const GRANT_URL = `${APP_URL}/settings?tab=support-access`");
    expect(EMAIL).not.toContain("/dashboard/settings");
    expect(CARD).toContain("Access granted.");
  });
});
