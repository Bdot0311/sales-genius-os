/** "15551234567:12@s.whatsapp.net" -> "15551234567". */
export function jidDigits(jid: string | null | undefined): string | null {
  const m = jid?.match(/^(\d{6,15})(?::\d+)?@s\.whatsapp\.net$/);
  return m ? m[1] : null;
}

/** Only one-to-one chats become messages; groups, broadcasts and status are ignored. */
export function isDirectChat(jid: string | null | undefined): boolean {
  return !!jid && jid.endsWith("@s.whatsapp.net");
}
