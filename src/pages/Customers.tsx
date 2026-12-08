import { Link } from "react-router-dom";
import { Navbar } from "@/components/Navbar";
import { Footer } from "@/components/Footer";
import { Star, Quote } from "lucide-react";
import { SEOHead, BreadcrumbSchema } from "@/components/seo";
import { CUSTOMER_RATING, CUSTOMER_STORIES } from "@/data/customer-proof";

const iconWrap = {
  background: "hsl(261 75% 50% / 0.1)",
  border: "1px solid hsl(261 75% 50% / 0.2)",
} as const;

const cardStyle = {
  background: "hsl(0 0% 100% / 0.03)",
  border: "1px solid hsl(0 0% 100% / 0.08)",
} as const;

const textMuted = { color: "hsl(0 0% 100% / 0.72)" } as const;

/**
 * Named customers with the result each got, and an outside rating with its
 * source and review count. The facts live in src/data/customer-proof.ts and are
 * rendered as plain text so a reader, a crawler or an agent can quote them.
 */
const Customers = () => {
  const rating = CUSTOMER_RATING;
  const ratingLinks = Boolean(rating && /^https:\/\//.test(rating.url));

  return (
    <>
      <SEOHead
        title="OutReign Customers and Their Results"
        description="Named OutReign customers and the results each one got from outbound with OutReign, plus OutReign's rating, its source and the number of reviews."
      />
      <BreadcrumbSchema
        items={[
          { name: "Home", url: "https://outreign.io" },
          { name: "Customers", url: "https://outreign.io/customers" },
        ]}
      />

      <div className="min-h-screen overflow-x-hidden" style={{ background: "hsl(261 75% 2%)" }}>
        <Navbar />

        <main>
          <section
            className="relative overflow-hidden pt-[calc(env(safe-area-inset-top)+6.5rem)] pb-12 sm:pt-[calc(env(safe-area-inset-top)+7rem)] sm:pb-16"
            aria-labelledby="customers-heading"
          >
            <div className="relative z-10 container mx-auto px-5 sm:px-6 max-w-4xl">
              <h1
                id="customers-heading"
                className="text-3xl sm:text-4xl md:text-5xl font-bold mb-4 leading-tight"
                style={{ color: "hsl(0 0% 98%)" }}
              >
                Customers and their results
              </h1>
              <p className="text-base sm:text-lg leading-relaxed" style={textMuted}>
                The people below run outbound with OutReign. Each entry names the customer and the result they
                got.
              </p>
            </div>
          </section>

          <section className="pb-14 sm:pb-20">
            <div className="container mx-auto px-5 sm:px-6 max-w-4xl space-y-5">
              {rating && (
                <article className="rounded-2xl p-6 sm:p-7" style={cardStyle} aria-labelledby="rating-heading">
                  <div className="flex items-start gap-4">
                    <span
                      className="inline-flex items-center justify-center h-10 w-10 rounded-lg flex-shrink-0"
                      style={iconWrap}
                    >
                      <Star className="h-5 w-5" style={{ color: "hsl(261 75% 72%)" }} aria-hidden="true" />
                    </span>
                    <div>
                      <h2
                        id="rating-heading"
                        className="text-lg sm:text-xl font-semibold mb-2"
                        style={{ color: "hsl(0 0% 96%)" }}
                      >
                        Rated {rating.score} out of {rating.outOf} on {rating.source}
                      </h2>
                      <p className="text-sm sm:text-base leading-relaxed" style={textMuted}>
                        Based on {rating.reviewCount} reviews on{" "}
                        {ratingLinks ? (
                          <a
                            href={rating.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="underline"
                            style={{ color: "hsl(261 75% 72%)" }}
                          >
                            {rating.source}
                          </a>
                        ) : (
                          rating.source
                        )}
                        .
                      </p>
                    </div>
                  </div>
                </article>
              )}

              {CUSTOMER_STORIES.map((story) => (
                <article
                  key={`${story.name}-${story.company}`}
                  className="rounded-2xl p-6 sm:p-7"
                  style={cardStyle}
                >
                  <h2 className="text-lg sm:text-xl font-semibold" style={{ color: "hsl(0 0% 96%)" }}>
                    {story.name}, {story.role} at {story.company}
                  </h2>
                  <p className="mt-2 text-sm sm:text-base leading-relaxed" style={{ color: "hsl(0 0% 96%)" }}>
                    <strong>Result:</strong> {story.result}
                  </p>
                  {story.quote && (
                    <blockquote className="mt-4 flex gap-3 text-sm sm:text-base leading-relaxed" style={textMuted}>
                      <Quote className="h-4 w-4 mt-1 flex-shrink-0" aria-hidden="true" />
                      <span>{story.quote}</span>
                    </blockquote>
                  )}
                </article>
              ))}

              <p className="pt-4 text-sm sm:text-base" style={textMuted}>
                Want results like these?{" "}
                <Link to="/pricing" className="underline" style={{ color: "hsl(261 75% 72%)" }}>
                  See plans and start free
                </Link>
                .
              </p>
            </div>
          </section>
        </main>

        <Footer />
      </div>
    </>
  );
};

export default Customers;
