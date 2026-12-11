/** How many of our own send ids to remember. A server echo can arrive after the send returns. */
const OWN_SEND_MEMORY = 500;

/**
 * Baileys 6.7.9 defaults emitOwnEvents to true, and 6.7.24 still does.
 * sendMessage then emits messages.upsert type 'append' with fromMe for the
 * message it just handed to WhatsApp. The socket is opened with
 * emitOwnEvents false so that local echo does not race the action result; a
 * later server echo of the same id is tagged with the outbox action instead
 * of stored as an unlinked message.
 */
export function rememberOwnSend(
  sent: Map<string, string>,
  externalId: string | null | undefined,
  actionId: string,
  max = OWN_SEND_MEMORY,
): void {
  if (!externalId) return;
  if (sent.has(externalId)) sent.delete(externalId);
  sent.set(externalId, actionId);
  while (sent.size > max) {
    const oldest = sent.keys().next().value;
    if (oldest === undefined) break;
    sent.delete(oldest);
  }
}

/** The outbox action for a fromMe echo of a message this adapter just sent, or null. */
export function ownSendActionId(
  sent: ReadonlyMap<string, string>,
  fromMe: boolean | null | undefined,
  externalId: string | null | undefined,
): string | null {
  if (fromMe !== true || !externalId) return null;
  return sent.get(externalId) ?? null;
}
