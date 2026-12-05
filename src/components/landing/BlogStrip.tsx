import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { motion } from "motion/react";

const featured = [
  {
    slug: "apollo-vs-instantly-vs-salesloft",
    eyebrow: "Comparison",
    title: "Apollo vs Instantly vs Salesloft: which one should you actually use?",
    blurb: "Side-by-side breakdown of pricing, data quality, and deliverability across the three most-asked alternatives.",
  },
  {
    slug: "7-best-apollo-io-alternatives-for-2026-outbound-tools-ranked",
    eyebrow: "Guide",
    title: "7 Apollo.io alternatives for small B2B teams",
    blurb: "Seven Apollo alternatives compared by workflow, pricing and limitations, with the prices dated and sourced.",
  },
  {
    slug: "how-to-find-b2b-leads-without-boolean-search",
    eyebrow: "How-to",
    title: "How to find B2B leads without boolean search",
    blurb: "Describe your ICP in plain English and skip the filter-stacking. A 3-minute walkthrough.",
  },
];

export const BlogStrip = () => {
  return (
    <section
      className="relative px-5 py-20 sm:px-6 sm:py-28 overflow-hidden"
      style={{
        background: "transparent",
        borderTop: "1px solid hsl(261 75% 50% / 0.18)",
        borderBottom: "1px solid hsl(261 75% 50% / 0.18)",
      }}
      aria-labelledby="resources-heading"
    >
      <div className="mx-auto max-w-6xl relative z-10">
        <div className="mb-10 sm:mb-14">
          <p className="font-serif italic font-thin text-base text-center text-purple-500 mb-5">
            Resources
          </p>
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto_1fr] gap-4 items-end">
            <div className="hidden sm:block" aria-hidden="true" />
            <h2
              id="resources-heading"
              className="font-display text-center"
              style={{
                fontSize: "clamp(2.4rem, 5vw, 4rem)",
                fontWeight: 800,
                lineHeight: 1.06,
                letterSpacing: "-0.02em",
                color: "hsl(var(--foreground))",
              }}
            >
              Picking the right
              <br />
              <span
                className="italic animate-shiny"
                style={{
                  backgroundImage: "linear-gradient(to right, #a78bfa 0%, #8b5cf6 15%, #c4b5fd 35%, #e9d5ff 50%, #c4b5fd 65%, #8b5cf6 85%, #a78bfa 100%)",
                  backgroundSize: "200% auto",
                  WebkitBackgroundClip: "text",
                  WebkitTextFillColor: "transparent",
                  backgroundClip: "text",
                }}
              >
                outbound stack?
              </span>
            </h2>
            <div className="text-center sm:text-right">
              <Link
                to="/blog"
                className="group inline-flex items-center gap-1.5 text-sm transition-colors shrink-0 min-h-[40px] px-2"
                style={{ color: "hsl(261 75% 65%)" }}
              >
                All articles
                <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
              </Link>
            </div>
          </div>
        </div>

        <div className="grid gap-5 sm:grid-cols-3">
          {featured.map((post, i) => (
            <motion.div
              key={post.slug}
              initial={{ opacity: 0, y: 20 }}
              whileInView={{ opacity: 1, y: 0 }}
              viewport={{ once: true, margin: "-80px" }}
              transition={{ duration: 0.5, delay: i * 0.08, ease: [0.16, 1, 0.3, 1] }}
            >
              <Link
                to={`/blog/${post.slug}`}
                className="group flex h-full flex-col rounded-2xl p-6 transition-all duration-300"
                style={{
                  border: "1px solid hsl(261 75% 50% / 0.12)",
                  background: "hsl(261 75% 50% / 0.04)",
                }}
                onMouseEnter={(e) => {
                  (e.currentTarget as HTMLElement).style.borderColor = "hsl(261 75% 55% / 0.3)";
                  (e.currentTarget as HTMLElement).style.background = "hsl(261 75% 50% / 0.07)";
                }}
                onMouseLeave={(e) => {
                  (e.currentTarget as HTMLElement).style.borderColor = "hsl(261 75% 50% / 0.12)";
                  (e.currentTarget as HTMLElement).style.background = "hsl(261 75% 50% / 0.04)";
                }}
              >
                <p
                  className="mb-3 text-[11px] font-medium uppercase tracking-[0.16em]"
                  style={{ color: "hsl(261 75% 65% / 0.7)" }}
                >
                  {post.eyebrow}
                </p>
                <h3
                  className="mb-3 font-display text-lg font-semibold leading-snug"
                  style={{ color: "hsl(var(--foreground))" }}
                >
                  {post.title}
                </h3>
                <p
                  className="mb-6 flex-1 text-sm leading-relaxed"
                  style={{ color: "hsl(var(--foreground) / 0.7)" }}
                >
                  {post.blurb}
                </p>
                <span
                  className="inline-flex items-center gap-1.5 text-sm font-medium"
                  style={{ color: "hsl(261 75% 65%)" }}
                >
                  Read
                  <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-0.5" />
                </span>
              </Link>
            </motion.div>
          ))}
        </div>
      </div>
    </section>
  );
};
