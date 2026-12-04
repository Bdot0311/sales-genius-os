import { PUBLIC_DOCS_URL } from "@/lib/public-api";
import { Navbar } from "@/components/Navbar";
import { Pricing } from "@/components/Pricing";
import { SeasonalOffer } from "@/components/landing/SeasonalOffer";
import { SEOHead, BreadcrumbSchema, FAQSchema, SoftwareApplicationSchema } from "@/components/seo";
import { Link } from "react-router-dom";
import { lazy, Suspense } from "react";
import { Check, Shield, Zap, Users, Headphones } from "lucide-react";

const FooterSection = lazy(() =>
  import("@/components/landing/FooterSection").then((m) => ({ default: m.FooterSection }))
);

const SectionLoader = () => (
  <div className="py-16 flex items-center justify-center">
    <div className="w-6 h-6 border-2 border-primary border-t-transparent rounded-full animate-spin" />
  </div>
);

const PricingPage = () => {
  const pricingFAQs = [
    { question: "What are verified prospects?", answer: "Verified prospects are contacts with confirmed, up-to-date data including verified email addresses, job titles, and company information." },
    { question: "Are you charging for searches?", answer: "Not on a paid plan: searching is free, and your monthly allowance is spent when you reveal a prospect's verified details. The free Explore plan works the other way round. It cannot reveal contacts at all, so metering it per reveal would meter nothing, and its allowance of 100 lead searches a month is counted per search instead." },
    { question: "Do you offer yearly billing?", answer: "Yes! Save ~20% with annual billing. Your full annual credit pool is granted upfront: Starter gets 12,000, Growth gets 30,000, Pro gets 60,000, and Agency gets 180,000 prospects." },
    { question: "What happens when I reach my limit?", answer: "You can still access saved prospects and pipeline features. Purchase a one-time credit pack or upgrade your plan to continue contacting new prospects." },
    { question: "Can I purchase more verified prospects?", answer: "Yes. Purchase one-time credit packs anytime: 200 prospects ($37.50), 400 prospects ($67.50), or 600 prospects ($90). No recurring commitment." },
    { question: "Do unused credits roll over?", answer: "On monthly plans, Starter credits reset each cycle, while Growth, Pro and Agency credits roll over to the next month. Yearly plans grant the full annual pool upfront." },
    { question: "Is there a free plan?", answer: "Yes. The Explore plan includes 100 lead searches per month, up to 25 results per search, and 100 emails per month — enough to genuinely stress-test the platform before you upgrade." },
    { question: "Can I upgrade, downgrade, or cancel anytime?", answer: "Yes. Upgrades are instant. Downgrades apply at end of billing cycle." },
    { question: "Is there a free trial?", answer: "Yes. All four paid plans start with a 14-day free trial. You add a card at signup, explore the full plan, and you are not charged until day 15. Cancel before then and you pay nothing. The Explore plan is free forever and needs no trial." },
    { question: "Is there a money-back guarantee?", answer: "Yes, 30-day money-back guarantee on all paid plans. The trial and the guarantee work together: 14 days to try a plan before your first charge, then 30 days after it to request a full refund." },
  ];

  const valueProps = [
    {
      icon: Zap,
      title: "Lead intelligence",
      description: "Rank saved leads by fit, intent, priority and confidence, then use the recommended next step to guide outreach."
    },
    {
      icon: Users,
      title: "Unified reply inbox",
      description: "Connected inboxes are checked automatically, replies are classified by intent, and mobile alerts keep you informed."
    },
    {
      icon: Shield,
      title: "Deliverability suite",
      description: "Mailbox warmup, DNS health checks, and smart sending rules protect your sender reputation."
    },
    {
      icon: Headphones,
      title: "Pre-send quality checks",
      description: "Every email scanned for spam triggers, readability, and personalization before it leaves your outbox."
    }
  ];

  return (
    <>
      <SEOHead
        title="OutReign Pricing — Outbound Plans for Founders & SDR Teams"
        description="OutReign plans from $0 to $249/month. Find B2B leads, verify emails, and draft outreach without the tool sprawl. 14-day free trial on paid plans."
        keywords="OutReign pricing, outbound sales software pricing, lead generation pricing, B2B prospecting tool cost, Apollo alternative pricing, cold email tool pricing"
      />
      <BreadcrumbSchema items={[
        { name: "Home", url: "https://outreign.io" },
        { name: "Pricing", url: "https://outreign.io/pricing" }
      ]} />
      <FAQSchema faqs={pricingFAQs} />
      <SoftwareApplicationSchema />

      <div
        className="min-h-screen text-foreground overflow-x-hidden"
        style={{ background: "hsl(261 75% 2%)" }}
      >
        <Navbar />
        <main>
          {/* Hero — matches landing page aesthetic */}
          <section
            className="relative overflow-hidden pt-[calc(env(safe-area-inset-top)+6.5rem)] pb-10 sm:pt-[calc(env(safe-area-inset-top)+7rem)] sm:pb-14"
            aria-labelledby="pricing-heading"
          >
            {/* Dot grid */}
            <div
              className="absolute inset-0 pointer-events-none"
              style={{
                backgroundImage:
                  "radial-gradient(circle, hsl(0 0% 100% / 0.06) 1px, transparent 1px)",
                backgroundSize: "32px 32px",
              }}
              aria-hidden="true"
            />
            {/* Orbs */}
            <div
              className="absolute top-[-120px] left-[-100px] h-[420px] w-[420px] rounded-full hero-orb pointer-events-none sm:h-[560px] sm:w-[560px]"
              style={{
                background:
                  "radial-gradient(ellipse at center, hsl(261 75% 55% / 0.16) 0%, hsl(261 75% 55% / 0.04) 50%, transparent 70%)",
                filter: "blur(40px)",
              }}
              aria-hidden="true"
            />
            <div
              className="absolute top-[-80px] right-[-120px] h-[380px] w-[380px] rounded-full hero-orb pointer-events-none sm:h-[500px] sm:w-[500px]"
              style={{
                background:
                  "radial-gradient(ellipse at center, hsl(280 70% 60% / 0.12) 0%, transparent 70%)",
                filter: "blur(50px)",
                animationDelay: "6s",
              }}
              aria-hidden="true"
            />

            <div className="noise-texture" aria-hidden="true" />

            <div className="relative z-10 container mx-auto px-5 sm:px-6">
              <div className="mx-auto flex max-w-3xl flex-col items-center text-center">
                <SeasonalOffer pricing />
                <span className="mb-6 inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-3 py-1.5 text-[11px] font-medium text-white/70 backdrop-blur-sm sm:text-xs">
                  <span className="h-1.5 w-1.5 rounded-full bg-violet-400" />
                  Pricing · 14-day free trial on paid plans · 30-day money-back guarantee
                </span>

                <h1
                  id="pricing-heading"
                  className="font-display mb-5 text-4xl leading-[1.05] sm:text-5xl md:text-6xl"
                  style={{ color: "hsl(0 0% 95%)", fontWeight: 800, letterSpacing: "-0.02em" }}
                >
                  Pick the plan that fits your{" "}
                  <span
                    className="font-display italic animate-shiny"
                    style={{
                      backgroundImage: "linear-gradient(to right, #a78bfa 0%, #8b5cf6 15%, #c4b5fd 35%, #e9d5ff 50%, #c4b5fd 65%, #8b5cf6 85%, #a78bfa 100%)",
                      backgroundSize: "200% auto",
                      WebkitBackgroundClip: "text",
                      WebkitTextFillColor: "transparent",
                      backgroundClip: "text",
                      filter: "url(#c3-noise)",
                    }}
                  >
                    outbound motion
                  </span>
                </h1>

                <p className="mb-4 max-w-2xl text-base leading-relaxed text-white/80 sm:text-lg">
                  OutReign is built for founder-led teams, outbound agencies, and
                  B2B sales teams that want a faster path from ICP definition to
                  live outreach.
                </p>

                <p className="text-xs uppercase tracking-[0.22em] text-white/75">
                  Free plan, paid plans from $39 / month · Upgrade anytime
                </p>
              </div>
            </div>
          </section>

          {/* Why buy now — pulled into the dark canvas */}
          <section className="relative container mx-auto px-5 pb-4 sm:px-6">
            <div
              className="max-w-3xl mx-auto rounded-2xl p-6 sm:p-7 text-center"
              style={{
                background: "hsl(261 75% 50% / 0.05)",
                border: "1px solid hsl(261 75% 50% / 0.15)",
              }}
            >
              <h2 className="font-display text-xl sm:text-2xl font-bold mb-2" style={{ color: "hsl(0 0% 92%)", letterSpacing: "-0.01em" }}>
                Why buy now?
              </h2>
              <p className="text-white/80 leading-relaxed text-sm sm:text-base">
                If OutReign saves your team even a few hours a week on list
                building, lead prioritization, and first-touch drafting, it pays
                for itself fast. The right plan is about how much prospecting
                volume and workflow support you need.
              </p>
            </div>
          </section>

          {/* Pricing Component */}
          <Pricing />

          {/* Value Props — dark canvas */}
          <section
            className="relative overflow-hidden py-16 sm:py-20"
            style={{ background: "hsl(261 75% 2%)" }}
          >
            <div className="container mx-auto px-5 sm:px-6 relative z-10">
              <p className="font-serif italic font-thin text-base text-center text-purple-500 mb-5">
                Why teams pick OutReign
              </p>
              <h2
                className="font-display text-center mb-10 sm:mb-12"
                style={{
                  fontSize: "clamp(1.8rem, 4vw, 2.8rem)",
                  fontWeight: 800,
                  letterSpacing: "-0.02em",
                  color: "hsl(0 0% 95%)",
                }}
              >
                Everything you need for modern outbound
              </h2>
              <div className="grid gap-6 sm:gap-8 md:grid-cols-2 lg:grid-cols-4">
                {valueProps.map((prop) => (
                  <div
                    key={prop.title}
                    className="group relative rounded-2xl p-6 transition-colors duration-300"
                    style={{
                      background: "hsl(261 75% 50% / 0.04)",
                      border: "1px solid hsl(261 75% 50% / 0.14)",
                    }}
                  >
                    <div
                      className="inline-flex items-center justify-center w-11 h-11 rounded-xl mb-4"
                      style={{ background: "hsl(261 75% 55% / 0.12)", color: "hsl(261 75% 65%)" }}
                    >
                      <prop.icon className="w-5 h-5" />
                    </div>
                    <h3 className="font-semibold mb-2" style={{ color: "hsl(0 0% 90%)" }}>{prop.title}</h3>
                    <p className="text-sm leading-relaxed" style={{ color: "hsl(0 0% 100% / 0.7)" }}>
                      {prop.description}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </section>

          {/* All plans include */}
          <section className="py-16 sm:py-20 container mx-auto px-5 sm:px-6">
            <h2
              className="font-display text-center mb-10"
              style={{
                fontSize: "clamp(1.8rem, 4vw, 2.8rem)",
                fontWeight: 800,
                letterSpacing: "-0.02em",
                color: "hsl(0 0% 95%)",
              }}
            >
              The OutReign platform
            </h2>
            <div className="max-w-3xl mx-auto">
              <p className="text-center text-sm mb-6" style={{ color: "hsl(0 0% 100% / 0.6)" }}>
                Availability by tier. See the comparison table above for the full breakdown.
              </p>
              <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-3">
                {[
                  "ICP Builder with fit and intent scoring · Starter and up",
                  "Email quality pre-send checker · Starter and up",
                  "AI email generator · Starter and up",
                  "Unified reply inbox with AI drafts · Growth and up",
                  "Deliverability dashboard and warmup · Growth and up",
                  "ICP lookalike discovery · Growth and up",
                  "Why-now account research · Growth and up",
                  "On-demand fit, intent and priority evaluation · Growth and up",
                  "Buying committee mapping · Pro and up",
                  "AI Sales Coach on your live pipeline · all plans (5 to unlimited messages/month)",
                  "Live call coaching and custom playbooks · Pro and up",
                  "Sequence branching and A/B testing · Pro and up",
                  "Integrations including CRMs · all plans",
                  "REST API, MCP server and webhooks · Starter and up (higher rate limits on each tier)",
                  "White-label client portal and branded reports · Agency",
                  "Visual pipeline · view-only on Explore, full on paid",
                  "Real-time analytics dashboard · all plans",
                  "Secure data encryption · all plans",
                  "Help center access · all plans",
                ].map((feature) => (
                  <li key={feature} className="flex items-start gap-3 text-sm">
                    <span
                      className="mt-0.5 flex h-5 w-5 flex-shrink-0 items-center justify-center rounded-full"
                      style={{ background: "hsl(261 75% 55% / 0.12)", color: "hsl(261 75% 65%)" }}
                    >
                      <Check className="w-3 h-3" />
                    </span>
                    <span className="text-white/75">{feature}</span>
                  </li>
                ))}
              </ul>
            </div>
          </section>

          {/* Related pages */}
          <section
            className="py-12 border-t"
            style={{ borderColor: "hsl(261 75% 50% / 0.18)" }}
          >
            <div className="container mx-auto px-5 sm:px-6">
              <p className="mb-5 text-center text-[10px] uppercase tracking-[0.25em] text-white/70">
                Learn more about OutReign
              </p>
              <nav aria-label="Related pages">
                <ul className="flex flex-wrap justify-center gap-x-8 gap-y-3 text-sm">
                  {[
                    { to: "/", label: "Features" },
                    { to: "/help", label: "Help Center" },
                    { to: PUBLIC_DOCS_URL, label: "API Docs" },
                    { to: "/security", label: "Security" },
                    { to: "/terms", label: "Terms" },
                    { to: "/privacy", label: "Privacy" },
                  ].map((item) => (
                    <li key={item.to}>
                      <Link
                        to={item.to}
                        className="text-white/80 hover:text-white transition-colors"
                      >
                        {item.label}
                      </Link>
                    </li>
                  ))}
                </ul>
              </nav>
            </div>
          </section>
        </main>
        <Suspense fallback={<SectionLoader />}>
          <FooterSection />
        </Suspense>
      </div>
    </>
  );
};

export default PricingPage;
