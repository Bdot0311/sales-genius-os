// Pure helpers for the channel-admin function (MULTICHANNEL_SPEC.md §4.2,
// §4.5), kept apart so the tests can run them without Deno.

/** A dedicated gateway pool name: lowercase letters, digits and hyphens, 3 to 40 long, not "shared". */
export const POOL_PATTERN = /^[a-z0-9][a-z0-9-]{2,39}$/;

export function normalizePool(input: string | null | undefined): { pool: string | null } | { error: string } {
  const pool = (input ?? "").trim().toLowerCase();
  if (!pool || pool === "shared") return { pool: null };
  if (!POOL_PATTERN.test(pool)) {
    return { error: "A pool name is 3 to 40 lowercase letters, digits or hyphens, starting with a letter or digit." };
  }
  return { pool };
}

/** The pool name a workspace gets when an admin grants dedicated gateway access. */
export function suggestedPool(ownerId: string): string {
  return `dedicated-${ownerId.replace(/-/g, "").slice(0, 8).toLowerCase()}`;
}

export interface KeyCount {
  table: "channel_sessions" | "channel_proxies";
  key_version: number;
  rows: number;
}

/**
 * Where a rotation stands: how many rows are already under the current KEK,
 * how many the current keyring can still re-wrap, and how many are wrapped by
 * a version no configured key opens (those need the old key put back).
 */
export function rotationStatus(
  counts: KeyCount[],
  current: number,
  previous: number | null,
): { current: number; rewrappable: number; unreadable: number } {
  let cur = 0, rewrap = 0, lost = 0;
  for (const c of counts) {
    if (c.key_version === current) cur += c.rows;
    else if (previous != null && c.key_version === previous) rewrap += c.rows;
    else lost += c.rows;
  }
  return { current: cur, rewrappable: rewrap, unreadable: lost };
}
