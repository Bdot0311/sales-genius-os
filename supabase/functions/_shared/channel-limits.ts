/**
 * Daily caps for LinkedIn and WhatsApp actions (MULTICHANNEL_SPEC.md §4.3).
 *
 * The database enforces these in channel_action_limit() (drizzle 0145), which
 * is what the gateway's claim reads. This copy is for channel-connect, which
 * clamps what a user asks for, and for the UI. src/lib/multichannel.test.ts
 * checks that the two lists agree.
 */

export const CHANNEL_ACTION_KINDS = [
  "linkedin_connect",
  "linkedin_dm",
  "linkedin_profile_view",
  "whatsapp_message",
] as const;
export type ChannelActionKind = (typeof CHANNEL_ACTION_KINDS)[number];

export const CHANNEL_ACTION_LIMITS: Record<ChannelActionKind, { default: number; max: number }> = {
  linkedin_connect: { default: 15, max: 25 },
  linkedin_dm: { default: 40, max: 70 },
  linkedin_profile_view: { default: 50, max: 80 },
  whatsapp_message: { default: 15, max: 30 },
};

/** LinkedIn's own ceiling on invitations per rolling week. */
export const LINKEDIN_WEEKLY_INVITES = 100;

export function isChannelActionKind(value: unknown): value is ChannelActionKind {
  return typeof value === "string" && (CHANNEL_ACTION_KINDS as readonly string[]).includes(value);
}

/**
 * The daily_limits a user asked for, clamped to 0..max and stripped of
 * anything that isn't an action kind. Never raises a limit past its maximum.
 */
export function clampDailyLimits(input: unknown): Partial<Record<ChannelActionKind, number>> {
  const out: Partial<Record<ChannelActionKind, number>> = {};
  if (!input || typeof input !== "object") return out;
  for (const [key, raw] of Object.entries(input as Record<string, unknown>)) {
    if (!isChannelActionKind(key)) continue;
    const n = Math.floor(Number(raw));
    if (!Number.isFinite(n)) continue;
    out[key] = Math.min(CHANNEL_ACTION_LIMITS[key].max, Math.max(0, n));
  }
  return out;
}

/**
 * Today's effective cap with warm-up: 30% on the first day, +10% a day, full
 * after a week. Same arithmetic as channel_action_limit() in SQL.
 *
 * An explicit 0 stays 0. The minimum of 1 applies only when the wanted limit
 * is positive, so warm-up cannot round a real allowance down to nothing.
 */
export function effectiveDailyLimit(
  kind: ChannelActionKind,
  wanted: number | undefined,
  warmupStartedAt: Date | null,
  now: Date = new Date(),
): number {
  const { default: def, max } = CHANNEL_ACTION_LIMITS[kind];
  const target = Math.min(max, Math.max(0, wanted ?? def));
  if (target <= 0) return 0;
  const days = warmupStartedAt
    ? Math.max(0, Math.floor((now.getTime() - warmupStartedAt.getTime()) / 86_400_000))
    : 0;
  const ramp = Math.min(1, 0.3 + 0.1 * days);
  return Math.max(1, Math.floor(target * ramp));
}
