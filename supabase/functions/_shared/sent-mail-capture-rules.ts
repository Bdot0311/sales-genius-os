/**
 * Which emails in a user's Gmail Sent folder OutReign should log. Pure
 * functions, no Deno or network, so vitest can check them.
 *
 * The rule is the user's saved leads: an email sent from anywhere (by hand,
 * from Claude, another AI tool) to someone already saved as a lead is logged
 * against that lead, so a reply to it is never missed. Nobody else is logged,
 * and no lead is ever created from sent mail.
 */

/** Subjects of calendar notices and auto-generated mail sent from Gmail. */
const NOTICE_SUBJECT =
  /^(invitation|updated invitation|accepted|declined|tentatively accepted|canceled event|cancelled event|new event|out of office|automatic reply)\b/i;

export type Address = { email: string; name: string };

/** Parse a To/Cc header into addresses. Handles quoted names with commas. */
export function parseAddressList(header: string | undefined | null): Address[] {
  if (!header) return [];
  const out: Address[] = [];
  const parts: string[] = [];
  let buf = "";
  let quoted = false;
  let angle = 0;
  for (const ch of header) {
    if (ch === '"') quoted = !quoted;
    else if (ch === "<") angle++;
    else if (ch === ">") angle = Math.max(0, angle - 1);
    if (ch === "," && !quoted && angle === 0) {
      parts.push(buf);
      buf = "";
    } else buf += ch;
  }
  if (buf.trim()) parts.push(buf);
  for (const raw of parts) {
    const part = raw.trim();
    if (!part) continue;
    const m = part.match(/^(.*)<\s*([^<>\s]+@[^<>\s]+)\s*>\s*$/);
    const email = (m ? m[2] : part).trim().replace(/^mailto:/i, "").toLowerCase();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) continue;
    const name = (m ? m[1] : "").trim().replace(/^"(.*)"$/, "$1").trim();
    out.push({ email, name });
  }
  return out;
}

/** Every recipient address on a message, lower-cased and de-duplicated. */
export function recipientEmails(to: string, cc?: string): string[] {
  return [...new Set([...parseAddressList(to), ...parseAddressList(cc)].map((a) => a.email))];
}

export type Verdict =
  | { log: true; leadEmails: string[] }
  | { log: false; reason: string };

/**
 * Log a sent message only for recipients who are saved leads. `savedLeadEmails`
 * holds the lower-cased emails of this user's leads among the recipients.
 */
export function judgeSentMessage(
  msg: { to: string; cc?: string; subject: string },
  savedLeadEmails: Set<string>,
  ownAddresses: Set<string>,
): Verdict {
  if (NOTICE_SUBJECT.test(msg.subject.trim())) return { log: false, reason: "calendar or auto notice" };
  const leadEmails = recipientEmails(msg.to, msg.cc).filter(
    (e) => savedLeadEmails.has(e) && !ownAddresses.has(e),
  );
  if (leadEmails.length === 0) return { log: false, reason: "no saved lead among recipients" };
  return { log: true, leadEmails };
}
