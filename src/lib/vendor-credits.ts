/**
 * The data vendor credits card on the admin dashboard: which vendor accounts
 * need topping up.
 *
 * The lead service (salesos) is the only place that talks to the vendors. Its
 * /providers/status reports, for each one, whether it is out of credit (a 402
 * latch) and, for the vendors that publish a balance call, how much is left.
 * This file turns those rows into what the card shows, and is kept free of
 * React so it can be tested.
 */

export interface VendorBalance {
  remaining: number | null;
  limit: number | null;
  resets_on: string | null;
  unit?: string;
  breakdown: Record<string, number> | null;
  unlimited?: boolean;
  /** Set only when the latest read failed and this is the last good one. */
  read_at?: string | null;
}

export interface VendorRow {
  provider: string;
  configured: boolean;
  out_of_credits: boolean;
  retry_in_seconds: number;
  consecutive_empty_checks: number;
  since: string | null;
  balance?: VendorBalance;
  /** Why a vendor with a balance call gave no number: a status code or the
   * reply's field names, never a key. */
  balance_note?: string | null;
  /** Set when this vendor is paid through another vendor's wallet. */
  balance_via?: string | null;
}

/** What the card says for a vendor with no balance and not out of credit. */
export function noBalanceText(row: VendorRow): string {
  if (row.balance_via) return `Paid from your ${vendorName(row.balance_via)} wallet, shown under ${vendorName(row.balance_via)}.`;
  const note = row.balance_note?.trim();
  if (note) return `Balance not read: ${note.replace(/\.$/, "")}.`;
  return "No balance reading from this vendor. It shows here once it runs out.";
}

export type VendorState = "empty" | "low" | "ok" | "unknown";

/** Below this share of the plan's allowance, a vendor is shown as low. */
export const LOW_SHARE = 0.15;
/** With no allowance to compare against, this many or fewer is low. */
export const LOW_ABSOLUTE = 100;
/** For a wallet in dollars with no allowance, this many dollars or fewer is low. */
export const LOW_USD = 10;

/** The names people know the vendors by, rather than the service's ids. */
export const VENDOR_NAMES: Record<string, string> = {
  bytemine: "Bytemine",
  coldiq: "ColdIQ",
  contactout: "ContactOut",
  crustdata: "Crustdata",
  enrichso: "Enrich.so",
  fiber: "Fiber",
  findymail: "Findymail",
  getleads: "GetLeads",
  hunter: "Hunter",
  moltsets: "MoltSets",
  monid: "Monid",
  routergrowth: "RouterGrowth",
  treg: "Treg",
  wiza: "Wiza",
};

export function vendorName(id: string): string {
  return VENDOR_NAMES[id] ?? id;
}

export function vendorState(row: VendorRow): VendorState {
  if (row.out_of_credits) return "empty";
  const b = row.balance;
  if (!b) return "unknown";
  if (b.unlimited) return "ok";
  if (b.remaining === null) return "unknown";
  if (b.remaining <= 0) return "empty";
  if (b.limit && b.limit > 0) return b.remaining / b.limit <= LOW_SHARE ? "low" : "ok";
  return b.remaining <= (b.unit === "usd" ? LOW_USD : LOW_ABSOLUTE) ? "low" : "ok";
}

const ORDER: Record<VendorState, number> = { empty: 0, low: 1, ok: 2, unknown: 3 };

/**
 * The vendors worth listing, the ones to top up first: every vendor with a key
 * or a reading, empty accounts first, then low, then the rest by name.
 */
export function vendorsToShow(rows: VendorRow[]): VendorRow[] {
  return rows
    .filter((r) => r.configured || r.out_of_credits || r.balance)
    .sort((a, b) => ORDER[vendorState(a)] - ORDER[vendorState(b)] || vendorName(a.provider).localeCompare(vendorName(b.provider)));
}

/** The share of the allowance left, 0 to 100, when there is an allowance. */
export function percentLeft(b: VendorBalance | undefined): number | null {
  if (!b || b.remaining === null || !b.limit || b.limit <= 0) return null;
  return Math.max(0, Math.min(100, Math.round((b.remaining / b.limit) * 100)));
}

export function formatCredits(n: number): string {
  return n.toLocaleString("en-US", { maximumFractionDigits: 0 });
}

/** An amount in the balance's own unit: dollars for a wallet, else a count. */
export function formatAmount(n: number, unit?: string): string {
  if (unit === "usd") return n.toLocaleString("en-US", { style: "currency", currency: "USD" });
  return formatCredits(n);
}

/** "1,240 of 5,000 credits left", "640 tokens left" or "$24.25 left". */
export function balanceLine(b: VendorBalance): string {
  if (b.remaining === null) return "";
  const of = b.limit ? ` of ${formatAmount(b.limit, b.unit)}` : "";
  const noun = b.unit === "usd" ? "" : b.unit === "tokens" ? " tokens" : " credits";
  return `${formatAmount(b.remaining, b.unit)}${of}${noun} left`;
}
