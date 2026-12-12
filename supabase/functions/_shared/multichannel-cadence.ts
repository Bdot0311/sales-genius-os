/**
 * Which touches a generated sequence has, on which day, on which channel.
 *
 * The user picks any mix of email, LinkedIn and WhatsApp, or one alone. Email
 * keeps its cadence (sequence-context CADENCE). LinkedIn opens with a profile
 * visit and an invite note, then messages once they accept (the sender's DM
 * gate waits for that). WhatsApp gets an opener and follow-ups; mixed with
 * other channels it gets fewer, because it is the most personal one.
 *
 * No Deno globals: tested under Node.
 */
import type { ChannelCopyGoal } from "./channel-copy.ts";

export type OutreachChannel = "email" | "linkedin" | "whatsapp";
export const OUTREACH_CHANNELS: OutreachChannel[] = ["email", "linkedin", "whatsapp"];

export type PlannedTouchChannel = "email" | "linkedin_profile_view" | "linkedin_connect" | "linkedin_dm" | "whatsapp";

export interface PlannedTouch {
  day: number;
  channel: PlannedTouchChannel;
  purpose: string;
  /** For email: its position among email touches (1-based). For text channels: the goal. */
  emailTouch?: number;
  goal?: ChannelCopyGoal;
  /** Position among this channel's written touches (1-based). */
  channelTouch?: number;
}

export function normalizeChannels(raw: unknown): OutreachChannel[] {
  const list = Array.isArray(raw) ? raw.map(String) : [];
  const picked = OUTREACH_CHANNELS.filter((c) => list.includes(c));
  return picked.length ? picked : ["email"];
}

export function planTouches(channels: OutreachChannel[], emailCadence: { day: number; purpose: string }[]): PlannedTouch[] {
  const has = (c: OutreachChannel) => channels.includes(c);
  const solo = channels.length === 1;
  const touches: PlannedTouch[] = [];

  if (has("email")) {
    emailCadence.forEach((step, i) => touches.push({ day: step.day, channel: "email", purpose: step.purpose, emailTouch: i + 1 }));
  }
  const start = touches.length ? Math.min(...touches.map((t) => t.day)) : 1;

  if (has("linkedin")) {
    touches.push({ day: start, channel: "linkedin_profile_view", purpose: "Visit their LinkedIn profile" });
    touches.push({ day: start + 1, channel: "linkedin_connect", purpose: "LinkedIn invite with a short note", goal: "introduction", channelTouch: 1 });
    touches.push({ day: start + 5, channel: "linkedin_dm", purpose: "LinkedIn message after they accept", goal: "after_accept", channelTouch: 2 });
    if (solo) {
      touches.push({ day: start + 10, channel: "linkedin_dm", purpose: "LinkedIn follow-up", goal: "follow_up", channelTouch: 3 });
      touches.push({ day: start + 17, channel: "linkedin_dm", purpose: "Last LinkedIn message", goal: "follow_up", channelTouch: 4 });
    }
  }

  if (has("whatsapp")) {
    const days = solo ? [0, 3, 8, 15] : [2, 10];
    days.forEach((offset, i) => touches.push({
      day: start + offset,
      channel: "whatsapp",
      purpose: i === 0 ? "WhatsApp opener" : i === days.length - 1 && solo ? "Last WhatsApp message" : "WhatsApp follow-up",
      goal: i === 0 ? "introduction" : "follow_up",
      channelTouch: i + 1,
    }));
  }

  // Stable by day; on a shared day the order above holds (email, then LinkedIn, then WhatsApp).
  return touches
    .map((t, i) => ({ t, i }))
    .sort((a, b) => a.t.day - b.t.day || a.i - b.i)
    .map(({ t }) => t);
}

/** Touches that carry text the writer has to produce. */
export function needsCopy(touch: PlannedTouch): boolean {
  return touch.channel !== "linkedin_profile_view";
}
