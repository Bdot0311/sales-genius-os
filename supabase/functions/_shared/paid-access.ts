// The plan an account may use right now. A paid plan only counts while the
// subscription is current and the account is not locked, paused or cancelled.
export interface SubscriptionAccessRow {
  plan?: string | null;
  status?: string | null;
  account_status?: string | null;
}

const RESTRICTED_ACCOUNT = new Set(["locked", "paused", "cancelled"]);
const ENDED_STATUS = new Set(["cancelled", "canceled", "unpaid", "incomplete_expired"]);

export function effectivePlan(row: SubscriptionAccessRow | null | undefined): string {
  if (!row?.plan) return "free";
  if (RESTRICTED_ACCOUNT.has(String(row.account_status ?? ""))) return "free";
  if (ENDED_STATUS.has(String(row.status ?? ""))) return "free";
  return row.plan;
}

export function isAccountLocked(row: SubscriptionAccessRow | null | undefined): boolean {
  return row?.account_status === "locked";
}
