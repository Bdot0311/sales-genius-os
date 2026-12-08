import { ArrowRight } from "lucide-react";
import { useNavigate } from "react-router-dom";
import { motion } from "motion/react";

const ease = [0.16, 1, 0.3, 1] as const;

const rows = [
  {
    legacy: "1,000 raw contacts and a spreadsheet",
    truth: "Ranked prospects scored by ICP fit",
  },
  {
    legacy: "Boolean queries before you see a single name",
    truth: "Plain English. Names back in a few minutes.",
  },
  {
    legacy: "A data tool that stops at the export",
    truth: "Search to sent email in one workflow",
  },
  {
    legacy: "$500/mo for data you still qualify by hand",
    truth: "Scoring, verification and outreach included, from $39",
  },
];

export const DifferentiationSection = () => {
  const navigate = useNavigate();

  return (
    <section
      className="relative py-24 md:py-32 overflow-hidden"
      style={{ background: "transparent" }}
      aria-labelledby="differentiation-heading"
    >
      <div className="absolute top-0 left-0 right-0 h-px" style={{ background: "hsl(261 75% 50% / 0.18)" }} />

      <div className="container relative z-10 mx-auto px-6">
        <div className="max-w-3xl mx-auto">

          <motion.p
            className="font-serif italic font-thin text-base text-center text-purple-500 mb-5"
            initial={{ opacity: 0, y: 12 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-10% 0px" }}
            transition={{ duration: 0.6, ease }}
          >
            The difference
          </motion.p>

          <motion.h2
            id="differentiation-heading"
            className="font-display mb-14"
            style={{
              fontSize: "clamp(2.4rem, 5vw, 4rem)",
              fontWeight: 800,
              lineHeight: 1.08,
              letterSpacing: "-0.02em",
              color: "hsl(var(--foreground))",
            }}
            initial={{ opacity: 0, y: 24 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-10% 0px" }}
            transition={{ type: "spring", stiffness: 60, damping: 18, delay: 0.08 }}
          >
            Apollo sells you contacts.
            <br />
            <span
              className="italic animate-shiny"
              style={{
                backgroundImage: "linear-gradient(to right, #a78bfa 0%, #8b5cf6 15%, #c4b5fd 35%, #e9d5ff 50%, #c4b5fd 65%, #8b5cf6 85%, #a78bfa 100%)",
                backgroundSize: "200% auto",
                WebkitBackgroundClip: "text",
                WebkitTextFillColor: "transparent",
                backgroundClip: "text",
                filter: "url(#c3-noise)",
              }}
            >
              We tell you who to email next.
            </span>
          </motion.h2>

          {/* Rows — staggered */}
          <motion.div
            className="flex flex-col"
            initial="hidden"
            whileInView="show"
            viewport={{ once: true, margin: "-10% 0px" }}
            variants={{
              hidden: {},
              show: { transition: { staggerChildren: 0.08, delayChildren: 0.1 } },
            }}
          >
            {rows.map((row, index) => (
              <motion.div
                key={index}
                className="flex items-center gap-6 py-5 border-b"
                style={{ borderColor: "hsl(261 75% 50% / 0.14)" }}
                variants={{
                  hidden: { opacity: 0, y: 16 },
                  show: { opacity: 1, y: 0, transition: { duration: 0.55, ease } },
                }}
              >
                <span className="flex-1 text-sm line-through leading-relaxed" style={{ color: "hsl(var(--foreground) / 0.22)" }}>
                  {row.legacy}
                </span>

                <ArrowRight
                  className="flex-shrink-0 w-4 h-4"
                  style={{ color: "hsl(261 75% 50% / 0.5)" }}
                  aria-hidden="true"
                />

                <span
                  className="flex-1 text-sm font-medium leading-relaxed"
                  style={{ color: "hsl(261 75% 72%)" }}
                >
                  {row.truth}
                </span>
              </motion.div>
            ))}
          </motion.div>

          {/* CTA */}
          <motion.div
            className="mt-12 flex flex-col items-start gap-3"
            initial={{ opacity: 0, y: 16 }}
            whileInView={{ opacity: 1, y: 0 }}
            viewport={{ once: true, margin: "-10% 0px" }}
            transition={{ duration: 0.55, ease, delay: 0.38 }}
          >
            <motion.a
              href="/auth"
              onClick={(e) => { e.preventDefault(); navigate("/auth?mode=signup"); }}
              className="inline-flex items-center gap-1.5 text-sm font-medium group min-h-[40px]"
              style={{ color: "hsl(261 75% 65%)" }}
              whileHover={{ x: 3, color: "hsl(261 75% 80%)" }}
              transition={{ type: "spring", stiffness: 400, damping: 20 }}
            >
              Start free, then pick your plan
              <ArrowRight className="w-3.5 h-3.5 transition-transform duration-200 group-hover:translate-x-0.5" />
            </motion.a>
            <p className="text-xs" style={{ color: "hsl(var(--foreground) / 0.25)" }}>
              Free plan · 14-day trial on paid plans · Cancel anytime
            </p>
          </motion.div>
        </div>
      </div>

      <div className="absolute bottom-0 left-0 right-0 h-px" style={{ background: "hsl(261 75% 50% / 0.18)" }} />
    </section>
  );
};
