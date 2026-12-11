/**
 * Timing rules that make sends look like a person and keep sessions safe
 * (MULTICHANNEL_SPEC.md §1.6, §4.3). Pure, so the tests cover them.
 */

export interface Debounced {
  (): void;
  cancel(): void;
  pending(): boolean;
}

/** Trailing debounce: many calls within `ms` run `fn` once, `ms` after the last call. */
export function debounce(fn: () => void, ms: number, timers = { setTimeout, clearTimeout }): Debounced {
  let handle: ReturnType<typeof setTimeout> | null = null;
  const d = (() => {
    if (handle) timers.clearTimeout(handle);
    handle = timers.setTimeout(() => {
      handle = null;
      fn();
    }, ms);
  }) as Debounced;
  d.cancel = () => {
    if (handle) timers.clearTimeout(handle);
    handle = null;
  };
  d.pending = () => handle !== null;
  return d;
}

/** Spacing between two sends on one account: 2 to 9 minutes, as a person would. */
export const SEND_SPACING_MS = { min: 2 * 60_000, max: 9 * 60_000 };

export function randomBetween(min: number, max: number, rnd: () => number = Math.random): number {
  return Math.round(min + (max - min) * rnd());
}

/**
 * When the next send on an account may start: never earlier than the spacing
 * after the previous one. The first send of a session still waits a short
 * moment so a burst of claims doesn't go out in the same second.
 */
export function nextSendAt(lastSendAt: number | null, now: number, rnd: () => number = Math.random): number {
  if (lastSendAt == null) return now + randomBetween(15_000, 60_000, rnd);
  return Math.max(now, lastSendAt + randomBetween(SEND_SPACING_MS.min, SEND_SPACING_MS.max, rnd));
}

/** How long a person takes to type a message: about 5 characters a second, 2 to 25 s. */
export function typingDelayMs(text: string | null | undefined, rnd: () => number = Math.random): number {
  const chars = (text ?? "").length;
  return Math.min(25_000, Math.max(2_000, Math.round((chars / 5) * 1000 * (0.8 + 0.4 * rnd()))));
}

/** LinkedIn inbox polling: every 2 to 4 minutes. */
export function inboxPollDelayMs(rnd: () => number = Math.random): number {
  return randomBetween(120_000, 240_000, rnd);
}

/** Reconnect backoff for a dropped WhatsApp socket: 2 s doubling to 5 min. */
export function reconnectDelayMs(attempt: number): number {
  return Math.min(300_000, 2_000 * 2 ** Math.max(0, attempt));
}

export const sleep = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
