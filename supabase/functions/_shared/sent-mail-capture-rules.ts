/**
 * Which emails in a user's Gmail Sent folder count as outreach OutReign should
 * log. Pure functions, no Deno or network, so vitest can check them.
 *
 * The aim: every email the user sends to a prospect is logged as a lead and a
 * sent email, whatever wrote it (OutReign, Claude, another AI, by hand), so a
 * reply is never missed. The rules keep out what is not outreach: mail to
 * yourself or your own team, personal mailboxes, robots and help desks, bulk
 * sends, calendar notices, and conversations someone else started.
 */

/** Consumer mailbox domains. Prospects are written to at a company domain. */
export const FREE_MAIL_DOMAINS = new Set([
  "gmail.com", "googlemail.com", "yahoo.com", "ymail.com", "rocketmail.com",
  "hotmail.com", "outlook.com", "live.com", "msn.com", "icloud.com", "me.com",
  "mac.com", "aol.com", "proton.me", "protonmail.com", "pm.me", "gmx.com",
  "gmx.net", "mail.com", "zoho.com", "yandex.com", "yandex.ru", "qq.com",
  "163.com", "126.com", "hey.com", "fastmail.com", "tutanota.com", "duck.com",
  "comcast.net", "verizon.net", "att.net", "sbcglobal.net", "bellsouth.net",
]);

/** Local parts that are a robot, a help desk or a billing inbox, not a person. */
const ROLE_LOCAL_PART =
  /^(no-?reply|do-?not-?reply|donotreply|notifications?|notify|alerts?|mailer-daemon|postmaster|bounces?|support|help|helpdesk|billing|invoices?|receipts?|accounts?-?payable|ap|privacy|legal|abuse|security|unsubscribe|feedback|newsletter|updates?)$/i;

/** Subjects of calendar notices and auto-generated mail sent from Gmail. */
const NOTICE_SUBJECT =
  /^(invitation|updated invitation|accepted|declined|tentatively accepted|canceled event|cancelled event|new event|out of office|automatic reply)\b/i;

/** More To/Cc than this reads as a group or bulk send, not one prospect. */
export const MAX_RECIPIENTS = 5;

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

export function domainOf(email: string): string {
  return email.split("@")[1]?.toLowerCase() ?? "";
}

/** "acme.co.uk" -> "Acme", "getinlet.com" -> "Getinlet". Good enough until enrichment. */
export function companyFromDomain(domain: string): string {
  const labels = domain.toLowerCase().split(".").filter(Boolean);
  if (labels.length === 0) return "Unknown";
  const secondLevel = new Set(["co", "com", "org", "net", "ac", "gov"]);
  let core = labels[0];
  if (labels.length >= 3 && secondLevel.has(labels[labels.length - 2])) core = labels[labels.length - 3];
  else if (labels.length >= 2) core = labels[labels.length - 2];
  return core.charAt(0).toUpperCase() + core.slice(1);
}

/** Display name, or "jane.smith" -> "Jane Smith". */
export function contactNameFor(addr: Address): string {
  const name = addr.name.replace(/["']/g, "").trim();
  if (name && !name.includes("@")) return name;
  const local = addr.email.split("@")[0] ?? addr.email;
  const words = local.split(/[._-]+/).filter(Boolean);
  if (words.length === 0) return addr.email;
  return words.map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
}

export type CaptureContext = {
  /** Every mailbox address the user has connected, lower-cased. */
  ownAddresses: Set<string>;
  /** Domains of those mailboxes that are company domains (not free mail). */
  ownDomains: Set<string>;
  /** Addresses of warm-up accounts anywhere in OutReign, lower-cased. */
  warmupAddresses: Set<string>;
};

export type Verdict =
  | { log: true; prospects: Address[] }
  | { log: false; reason: string };

/**
 * Decide whether one sent message is outreach, and to whom. `startedByUser`
 * is whether the thread's first message is one the user sent: a reply in a
 * conversation someone else started is not outreach.
 */
export function judgeSentMessage(
  msg: { to: string; cc?: string; subject: string; startedByUser: boolean },
  ctx: CaptureContext,
): Verdict {
  if (!msg.startedByUser) return { log: false, reason: "reply in a conversation someone else started" };
  if (NOTICE_SUBJECT.test(msg.subject.trim())) return { log: false, reason: "calendar or auto notice" };

  const to = parseAddressList(msg.to);
  const cc = parseAddressList(msg.cc);
  if (to.length === 0) return { log: false, reason: "no recipient" };
  if (to.length + cc.length > MAX_RECIPIENTS) return { log: false, reason: "group or bulk send" };

  const prospects = to.filter((a) => {
    const domain = domainOf(a.email);
    const local = a.email.split("@")[0] ?? "";
    if (ctx.ownAddresses.has(a.email)) return false;
    if (ctx.warmupAddresses.has(a.email)) return false;
    if (ctx.ownDomains.has(domain)) return false;
    if (FREE_MAIL_DOMAINS.has(domain)) return false;
    if (ROLE_LOCAL_PART.test(local)) return false;
    return true;
  });
  if (prospects.length === 0) return { log: false, reason: "no prospect among recipients" };
  return { log: true, prospects };
}
