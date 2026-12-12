import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

const read = (p: string) => readFileSync(new URL(`../../${p}`, import.meta.url), "utf8");

describe("WhatsApp sign-in", () => {
  const src = read("services/channel-gateway/src/whatsapp/baileys.ts");
  it("announces a real platform, which linking by code needs", () => {
    expect(src).toContain('browser: Browsers.macOS("Chrome")');
    expect(src).not.toContain('"Outreign", "Chrome"');
  });
  it("uses WhatsApp's current web version instead of the one baked into Baileys", () => {
    expect(src).toContain("fetchLatestBaileysVersion");
    expect(src).toContain("...(version ? { version } : {})");
  });
  it("asks for the pairing code once the socket is ready, and never swaps codes silently", () => {
    expect(src).toContain("u.qr && pairingPhone && !askedForCode");
    expect(src).toContain("The pairing code expired");
  });
  it("logs why a socket closed", () => {
    expect(src).toContain("close_code: code ?? null");
  });
});

describe("LinkedIn sign-in", () => {
  const src = read("services/channel-gateway/src/linkedin/playwright.ts");
  it("does not tell LinkedIn it is headless", () => {
    expect(src).toContain("userAgent: desktopUserAgent(this.browser.version())");
    expect(src).toContain("--disable-blink-features=AutomationControlled");
  });
  it("finds the form by more than one selector and fails with a plain message", () => {
    expect(src).toContain('input[name="session_key"]');
    expect(src).toContain("class SignInFormMissing");
    expect(read("services/channel-gateway/src/index.ts")).toContain("e instanceof SignInFormMissing");
  });
});
