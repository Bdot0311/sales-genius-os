import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import {
  CHANNEL_MESSAGE_MAX,
  LINKEDIN_NOTE_MAX,
  LINKEDIN_RISK_TERMS_VERSION,
  STEP_CHANNELS,
  accountChannelFor,
  hasWhatsAppConsent,
  isSigningIn,
  leadReachableOn,
  matchesChannelFilter,
  qrImageSrc,
  stepChannelOf,
  stepFormProblem,
  usageToday,
} from "./channels";
import { STEP_CHANNELS as SERVER_STEP_CHANNELS } from "../../supabase/functions/_shared/sequence-steps.ts";

const form = (over: Partial<Parameters<typeof stepFormProblem>[0]>) => ({
  channel: "email" as const,
  subject_template: "",
  body_template: "",
  channel_config: {},
  ...over,
});

describe("channels (part 4 screens)", () => {
  it("matches the server's step channels, limits and risk wording version", () => {
    expect([...STEP_CHANNELS]).toEqual([...SERVER_STEP_CHANNELS]);
    const shared = readFileSync("supabase/functions/_shared/channel-steps.ts", "utf8");
    expect(shared).toContain(`RISK_TERMS_VERSION = "${LINKEDIN_RISK_TERMS_VERSION}"`);
    expect(shared).toContain(`LINKEDIN_NOTE_MAX = ${LINKEDIN_NOTE_MAX}`);
    expect(shared).toContain(`CHANNEL_MESSAGE_MAX = ${CHANNEL_MESSAGE_MAX}`);
  });

  it("reads older steps with no channel as email", () => {
    expect(stepChannelOf({})).toBe("email");
    expect(stepChannelOf({ channel: null })).toBe("email");
    expect(stepChannelOf({ channel: "fax" })).toBe("email");
    expect(stepChannelOf({ channel: "whatsapp" })).toBe("whatsapp");
    expect(accountChannelFor("linkedin_dm")).toBe("linkedin");
    expect(accountChannelFor("email")).toBeNull();
  });

  it("keeps email's old rule and checks each channel's own", () => {
    expect(stepFormProblem(form({ subject_template: "Hi", body_template: "" }))).not.toBeNull();
    expect(stepFormProblem(form({ subject_template: "Hi", body_template: "Body" }))).toBeNull();
    expect(stepFormProblem(form({ channel: "linkedin_profile_view" }))).toBeNull();
    expect(stepFormProblem(form({ channel: "linkedin_connect" }))).not.toBeNull();
    expect(stepFormProblem(form({ channel: "linkedin_connect", channel_config: { send_without_note: true } }))).toBeNull();
    expect(stepFormProblem(form({ channel: "linkedin_connect", body_template: "x".repeat(301) }))).toMatch(/300/);
    expect(stepFormProblem(form({ channel: "whatsapp", body_template: "Hi {{first_name}}" }))).toBeNull();
    expect(stepFormProblem(form({ channel: "linkedin_dm", body_template: "x".repeat(4001) }))).toMatch(/4000/);
  });

  it("asks for a subject when a channel step falls back to email", () => {
    expect(stepFormProblem(form({ channel: "whatsapp", body_template: "Hi", channel_config: { fallback_channel: "email" } })))
      .toMatch(/subject/);
    expect(stepFormProblem(form({ channel: "whatsapp", body_template: "Hi", subject_template: "S", channel_config: { fallback_channel: "email" } })))
      .toBeNull();
  });

  it("uses the lead's existing phone and LinkedIn URL", () => {
    expect(leadReachableOn("whatsapp", { contact_phone: "+1 (555) 010-2030" })).toBe(true);
    expect(leadReachableOn("whatsapp", { contact_phone: "n/a" })).toBe(false);
    expect(leadReachableOn("linkedin", { linkedin_url: "https://www.linkedin.com/in/jane-doe" })).toBe(true);
    expect(leadReachableOn("linkedin", { linkedin_url: "https://www.linkedin.com/company/acme" })).toBe(false);
  });

  it("needs recorded consent for WhatsApp", () => {
    expect(hasWhatsAppConsent([])).toBe(false);
    expect(hasWhatsAppConsent([{ channel: "whatsapp", external_id: "1", consent_source: null, consent_recorded_at: null, connection_degree: null }])).toBe(false);
    expect(hasWhatsAppConsent([{ channel: "whatsapp", external_id: "1", consent_source: "manual_approval", consent_recorded_at: "x", connection_degree: null }])).toBe(true);
  });

  it("only shows a QR image the gateway drew", () => {
    expect(qrImageSrc("data:image/png;base64,iVBORw0KGgo=")).toBe("data:image/png;base64,iVBORw0KGgo=");
    expect(qrImageSrc("2@abc,def")).toBeNull();
    expect(qrImageSrc("javascript:alert(1)")).toBeNull();
    expect(qrImageSrc(null)).toBeNull();
  });

  it("counts today's sends only for today", () => {
    const conn = { counters_date: "2026-12-11", counters: { linkedin_connect: 4 }, daily_limits: { linkedin_connect: 15 } };
    expect(usageToday(conn, "linkedin_connect", "2026-12-11")).toEqual({ used: 4, limit: 15 });
    expect(usageToday(conn, "linkedin_connect", "2026-12-12")).toEqual({ used: 0, limit: 15 });
  });

  it("filters the inbox by channel and polls while signing in", () => {
    expect(matchesChannelFilter("all", "whatsapp")).toBe(true);
    expect(matchesChannelFilter("email", "linkedin")).toBe(false);
    expect(isSigningIn("awaiting_qr")).toBe(true);
    expect(isSigningIn("active")).toBe(false);
  });
});
