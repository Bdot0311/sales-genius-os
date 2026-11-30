import { Link } from "react-router-dom";

/**
 * The date these comparison pages were last reviewed.
 *
 * A comparison with no date is a comparison a reader cannot weigh: rivals
 * change their pricing and packaging, and a page that might be two years old
 * reads as stale whether it is or not. One constant, bumped when the pages are
 * reviewed, so thirteen pages cannot drift into claiming different dates.
 */
export const COMPARISON_REVIEWED = "2026-11-30";

const REVIEWED_LABEL = new Date(COMPARISON_REVIEWED).toLocaleDateString("en-US", {
  year: "numeric",
  month: "long",
  day: "numeric",
  timeZone: "UTC",
});

export interface RelatedLink {
  href: string;
  label: string;
}

/**
 * Last-reviewed date, the pricing link and two or three neighbouring
 * comparisons.
 *
 * The /vs- pages had none of the three. A reader who got to the bottom of one
 * had nowhere to go but back, and the pages did not link to each other at all
 * -- thirteen comparisons of the same product, each a dead end.
 */
export const ComparisonPageFooter = ({ related }: { related: RelatedLink[] }) => (
  <section
    aria-label="About this comparison"
    className="mx-auto max-w-3xl px-4 pb-16 text-sm"
    style={{ color: "hsl(240 10% 70%)" }}
  >
    <p>
      Last reviewed{" "}
      <time dateTime={COMPARISON_REVIEWED}>{REVIEWED_LABEL}</time>. Everything here
      about OutReign comes from{" "}
      <Link to="/pricing" className="underline" style={{ color: "hsl(261 75% 72%)" }}>
        our pricing page
      </Link>
      . Figures for other tools change without notice — check theirs before deciding.
    </p>
    {related.length > 0 && (
      <nav aria-label="Related comparisons" className="mt-4">
        <span>Compare something else: </span>
        {related.map((link, i) => (
          <span key={link.href}>
            {i > 0 && <span aria-hidden="true"> · </span>}
            <Link to={link.href} className="underline" style={{ color: "hsl(261 75% 72%)" }}>
              {link.label}
            </Link>
          </span>
        ))}
      </nav>
    )}
  </section>
);
