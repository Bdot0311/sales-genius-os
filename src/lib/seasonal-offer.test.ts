import { describe, expect, it } from "vitest";
import { BLACK_FRIDAY_OFFER, isSeasonalOfferActive } from "./seasonal-offer";

describe("approved Black Friday / Cyber Monday offer", () => {
  it("uses the owner's BF26 checkout code", () => {
    expect(BLACK_FRIDAY_OFFER.code).toBe("BF26");
  });

  it("offers one free month across every paid plan", () => {
    expect(BLACK_FRIDAY_OFFER.freeMonths).toBe(1);
    expect(BLACK_FRIDAY_OFFER.plans).toEqual(["starter", "growth", "pro", "agency"]);
  });

  it("lasts through Tuesday 11:59 PM Eastern, not Monday", () => {
    expect(isSeasonalOfferActive(Date.parse("2026-12-01T04:59:59Z"))).toBe(true);
    expect(isSeasonalOfferActive(Date.parse("2026-12-02T04:59:59Z"))).toBe(true);
    expect(isSeasonalOfferActive(Date.parse("2026-12-02T05:00:00Z"))).toBe(false);
  });
});