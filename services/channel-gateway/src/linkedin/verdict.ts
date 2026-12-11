export type StoredLinkedIn =
  | { kind: "li_at"; li_at: string }
  | { kind: "storage_state"; state: unknown };

export function parseStored(raw: string | null): StoredLinkedIn | null {
  if (!raw) return null;
  try {
    const v = JSON.parse(raw) as StoredLinkedIn;
    if (v?.kind === "li_at" && typeof v.li_at === "string") return v;
    if (v?.kind === "storage_state" && v.state) return v;
  } catch { /* ignore */ }
  return null;
}

/** Where LinkedIn sent us after a sign-in step. */
export type PageVerdict =
  | { status: "active" }
  | { status: "pending_verification"; verification_kind: "email_pin" | "sms_pin" | "app_approval" | "captcha" }
  | { status: "restricted" }
  | { status: "logged_out" }
  | { status: "unknown" };

export function verdictFromUrl(url: string, hasPinInput = false, hasCaptcha = false): PageVerdict {
  const u = url.toLowerCase();
  if (/\/checkpoint\/challenge/.test(u) || /\/checkpoint\/lg\//.test(u) || hasPinInput || hasCaptcha) {
    if (hasCaptcha || /captcha/.test(u)) return { status: "pending_verification", verification_kind: "captcha" };
    if (hasPinInput) return { status: "pending_verification", verification_kind: /sms|phone/.test(u) ? "sms_pin" : "email_pin" };
    return { status: "pending_verification", verification_kind: "app_approval" };
  }
  if (/\/checkpoint\/(rm|restricted)|accountrestricted|\/restricted/.test(u)) return { status: "restricted" };
  if (/\/(login|uas\/login|authwall|signup)/.test(u)) return { status: "logged_out" };
  if (/\/(feed|mynetwork|in\/|messaging|search)/.test(u)) return { status: "active" };
  return { status: "unknown" };
}

/** The profile slug from https://www.linkedin.com/in/<slug>/ */
export function slugOf(url: string | null | undefined): string | null {
  const m = url?.match(/linkedin\.com\/in\/([^/?#]+)/i);
  return m ? decodeURIComponent(m[1]).toLowerCase() : null;
}

