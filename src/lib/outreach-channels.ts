/**
 * Which channels a piece of outreach goes out on: email, LinkedIn, WhatsApp,
 * any mix of them, or one alone. Shared by the AI sequence builder, Outreach
 * Studio and the agents, so all three offer the same choice the same way.
 */
export type OutreachChannel = "email" | "linkedin" | "whatsapp";

export const OUTREACH_CHANNELS: OutreachChannel[] = ["email", "linkedin", "whatsapp"];

export const OUTREACH_CHANNEL_LABEL: Record<OutreachChannel, string> = {
  email: "Email",
  linkedin: "LinkedIn",
  whatsapp: "WhatsApp",
};

/** At least one channel, in a fixed order, no repeats. */
export function normalizeOutreachChannels(input: unknown): OutreachChannel[] {
  const picked = Array.isArray(input) ? input.map(String) : [];
  const out = OUTREACH_CHANNELS.filter((c) => picked.includes(c));
  return out.length ? out : ["email"];
}

/** Flip one channel on or off, never leaving none picked. */
export function toggleOutreachChannel(current: OutreachChannel[], channel: OutreachChannel): OutreachChannel[] {
  const next = current.includes(channel) ? current.filter((c) => c !== channel) : [...current, channel];
  return next.length ? normalizeOutreachChannels(next) : current;
}

/** Channels picked that have no active account to send from (email is never counted). */
export function channelsMissingAccount(
  picked: OutreachChannel[],
  connections: Array<{ channel: string; status: string }>,
): OutreachChannel[] {
  return picked.filter((c) => c !== "email" && !connections.some((k) => k.channel === c && k.status === "active"));
}
