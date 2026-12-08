/**
 * Named customers and the result each got, plus an outside rating, for
 * /customers.
 *
 * Every value in [square brackets] is a fact only the owner has: a real
 * customer's name, what OutReign did for them, and a rating with the site it
 * comes from and how many reviews it counts. Nothing here may be invented, so
 * src/lib/customer-proof.test.ts fails while any bracket is left. Fill them in
 * (with the customer's permission to be named) before this ships: the page goes
 * live on the merge that carries it.
 *
 * Keep the stories you have and delete the rest. If there is no outside rating
 * yet, set CUSTOMER_RATING to null; if there are no stories yet but there is a
 * rating, empty the array. One of the two is enough, but not neither.
 */

export interface CustomerStory {
  /** Full name, as the customer agreed to be named. */
  name: string;
  role: string;
  company: string;
  /** What they got, with a number and a time frame. */
  result: string;
  /** Their own words. Optional. */
  quote?: string;
}

export interface CustomerRating {
  /** The review site, e.g. the name of the marketplace or directory. */
  source: string;
  /** The listing's own page, so a reader can check the figures. */
  url: string;
  /** Average score as the source shows it, e.g. "4.8". */
  score: string;
  /** The scale the source uses. */
  outOf: number;
  /** Number of reviews the score is based on. */
  reviewCount: string;
}

export const CUSTOMER_STORIES: CustomerStory[] = [
  {
    name: "[Customer 1 full name]",
    role: "[Customer 1 job title]",
    company: "[Customer 1 company]",
    result: "[Customer 1 result with OutReign, with a number and a time frame]",
    quote: "[Customer 1 quote, in their own words]",
  },
  {
    name: "[Customer 2 full name]",
    role: "[Customer 2 job title]",
    company: "[Customer 2 company]",
    result: "[Customer 2 result with OutReign, with a number and a time frame]",
    quote: "[Customer 2 quote, in their own words]",
  },
  {
    name: "[Customer 3 full name]",
    role: "[Customer 3 job title]",
    company: "[Customer 3 company]",
    result: "[Customer 3 result with OutReign, with a number and a time frame]",
    quote: "[Customer 3 quote, in their own words]",
  },
];

export const CUSTOMER_RATING: CustomerRating | null = {
  source: "[Review site name]",
  url: "[Link to OutReign's page on that review site]",
  score: "[Average score]",
  outOf: 5,
  reviewCount: "[Number of reviews]",
};
