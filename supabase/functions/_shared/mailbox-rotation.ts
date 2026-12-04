/**
 * Which connected mailbox a scheduled email goes out from.
 *
 * The agent's outbox used to take the oldest active mailbox every time, so a
 * user who connected three inboxes to spread volume still sent everything
 * from the first one, and that one hit its daily cap while the others sat
 * idle. Now each email goes to the mailbox with the fewest emails already
 * waiting to send, and ties rotate by the email's place in its batch, so a
 * batch spreads across inboxes even when nothing is queued yet.
 *
 * Each mailbox's own daily cap is still enforced where it always was, by
 * process-scheduled-emails at send time.
 */
export function pickMailbox<T extends { id: string }>(
  mailboxes: readonly T[],
  pending: ReadonlyArray<{ sending_account_id?: string | null }>,
  seed: number,
): T | undefined {
  if (!mailboxes.length) return undefined;
  const load = new Map<string, number>(mailboxes.map((m) => [m.id, 0]));
  for (const row of pending) {
    const id = row.sending_account_id;
    if (id && load.has(id)) load.set(id, (load.get(id) ?? 0) + 1);
  }
  const least = Math.min(...load.values());
  const tied = mailboxes.filter((m) => load.get(m.id) === least);
  const index = Math.abs(Math.floor(Number.isFinite(seed) ? seed : 0)) % tied.length;
  return tied[index];
}
