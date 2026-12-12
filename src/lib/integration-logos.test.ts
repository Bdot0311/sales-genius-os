import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { BRAND_LOGOS, isBrandLogoId } from "@/lib/brand-logos";

describe("integration brand logos", () => {
  it("has a real mark for every integration on the page", () => {
    for (const id of ["google", "calendly", "slack", "whatsapp", "linkedin", "zapier", "hubspot", "salesforce"]) {
      expect(isBrandLogoId(id)).toBe(true);
      expect(BRAND_LOGOS[id as keyof typeof BRAND_LOGOS].path.length).toBeGreaterThan(100);
      expect(BRAND_LOGOS[id as keyof typeof BRAND_LOGOS].color).toMatch(/^#[0-9A-F]{6}$/);
    }
    expect(isBrandLogoId("unknown")).toBe(false);
  });
  it("is used on the Integrations page and the channel account rows", () => {
    expect(readFileSync("src/pages/DashboardIntegrations.tsx", "utf8")).toContain("<BrandLogo id={integration.id} />");
    expect(readFileSync("src/components/channels/ChannelAccountsPanel.tsx", "utf8")).toContain("<BrandLogo id={conn.channel}");
  });
});
