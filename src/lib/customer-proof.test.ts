import { describe, expect, it } from "vitest";
import { CUSTOMER_RATING, CUSTOMER_STORIES } from "@/data/customer-proof";

/**
 * /customers states facts about real people and a real rating. The data file
 * ships with [bracketed] placeholders for the owner to fill in, and a
 * placeholder must never reach the live page, so this fails until every one of
 * them is replaced.
 */
describe("customer proof on /customers", () => {
  const values = [
    ...CUSTOMER_STORIES.flatMap((story) => Object.values(story)),
    ...(CUSTOMER_RATING ? Object.values(CUSTOMER_RATING).map(String) : []),
  ];

  it("has no unfilled [placeholder] left", () => {
    const unfilled = values.filter((value) => /\[[^\]]*\]/.test(String(value)));
    expect(unfilled, "fill these in src/data/customer-proof.ts before merging").toEqual([]);
  });

  it("names at least one customer with a result, or gives a rating with its source and count", () => {
    const hasStory = CUSTOMER_STORIES.some((story) => story.name && story.company && story.result);
    const hasRating = Boolean(
      CUSTOMER_RATING?.source && CUSTOMER_RATING.score && CUSTOMER_RATING.reviewCount && CUSTOMER_RATING.url,
    );
    expect(hasStory || hasRating).toBe(true);
  });

  it("links the rating to its source over https", () => {
    if (CUSTOMER_RATING) expect(CUSTOMER_RATING.url).toMatch(/^https:\/\//);
  });
});
