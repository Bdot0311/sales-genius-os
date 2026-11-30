export const BLACK_FRIDAY_OFFER = {
  code: "BF26",
  freeMonths: 1,
  plans: ["starter", "growth", "pro", "agency"],
  // Tuesday December 1, 11:59 PM ET is the final redeemable minute.
  endsAt: "2026-12-02T05:00:00Z",
  deadlineLabel: "Tuesday, Dec 1 · 11:59 PM ET",
} as const;

export function isSeasonalOfferActive(now: number = Date.now()): boolean {
  return now < Date.parse(BLACK_FRIDAY_OFFER.endsAt);
}