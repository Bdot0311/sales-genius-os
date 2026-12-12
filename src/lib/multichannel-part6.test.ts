import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { stepsFromTouches, withLinkedInTouches, firstActionAt } from "@/lib/sequence-from-touches";
import { emailTouchPosition } from "../../supabase/functions/_shared/channel-steps";

const emails = [
  { day: 0, subject: "a", body: "one" },
  { day: 3, subject: "b", body: "two" },
  { day: 7, subject: "c", body: "three" },
];

describe("LinkedIn touches from the AI sequence builder", () => {
  it("visits on the day of the first email and invites the day after", () => {
    const mixed = withLinkedInTouches(emails);
    expect(mixed.map((t) => `${t.day}:${t.channel ?? "email"}`)).toEqual([
      "0:linkedin_profile_view", "0:email", "1:linkedin_connect", "3:email", "7:email",
    ]);
  });

  it("keeps the cadence: each step's delay is the gap to the next touch", () => {
    const steps = stepsFromTouches(withLinkedInTouches(emails));
    expect(steps.map((s) => s.delay_days)).toEqual([0, 1, 2, 4, 0]);
    expect(steps[0].channel).toBe("linkedin_profile_view");
    expect(steps[2]).toMatchObject({ channel: "linkedin_connect", channel_config: { send_without_note: true } });
    expect(steps[1].channel).toBeUndefined();
    expect(steps[0].trigger_condition).toBe("on_enroll");
  });

  it("starts on the same day as the emails alone", () => {
    const from = new Date("2026-12-11T15:00:00Z");
    expect(firstActionAt(withLinkedInTouches(emails), from)).toBe(firstActionAt(emails, from));
  });

  it("leaves an empty build alone", () => {
    expect(withLinkedInTouches([])).toEqual([]);
  });

  it("is picked with the channel picker, which says when no account is connected", () => {
    const builder = readFileSync("src/components/sequences/AiSequenceBuilder.tsx", "utf8");
    expect(builder).toContain("<OutreachChannelPicker value={channels} onChange={setChannels} />");
    const picker = readFileSync("src/components/channels/OutreachChannelPicker.tsx", "utf8");
    expect(picker).toContain("channelsMissingAccount(value");
  });
});

describe("which email a step is", () => {
  const steps = [
    { step_number: 1, channel: "linkedin_profile_view" },
    { step_number: 2, channel: "email" },
    { step_number: 3, channel: "linkedin_connect" },
    { step_number: 4, channel: null },
  ];
  it("counts email steps only, so an email after a LinkedIn visit is still the first", () => {
    expect(emailTouchPosition(steps, 2)).toEqual({ touch: 1, total: 2 });
    expect(emailTouchPosition(steps, 4)).toEqual({ touch: 2, total: 2 });
  });
  it("reads a non-email step as touch 0 so the sender falls back to the step number", () => {
    expect(emailTouchPosition(steps, 3).touch).toBe(0);
  });
  it("matches an all-email sequence to its step numbers", () => {
    const plain = [{ step_number: 1 }, { step_number: 2 }, { step_number: 3 }];
    expect(emailTouchPosition(plain, 3)).toEqual({ touch: 3, total: 3 });
  });
});
