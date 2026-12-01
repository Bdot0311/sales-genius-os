import { Navbar } from "@/components/Navbar";
import { SEOHead, BreadcrumbSchema, FAQSchema } from "@/components/seo";
import { Link } from "react-router-dom";
import { lazy, Suspense } from "react";
import { ArrowRight } from "lucide-react";

const FooterSection = lazy(() =>
  import("@/components/landing/FooterSection").then((m) => ({ default: m.FooterSection }))
);

const SectionLoader = () => (
  <div className="py-16 flex items-center justify-center">
    <div className="w-6 h-6 rounded-full border-2 animate-spin border-primary/30 border-t-primary" />
  </div>
);

/**
 * The page for one buyer question, written because nobody answers it.
 *
 * The AI-search audit on 2026-12-01 asked ChatGPT and Perplexity 24 buyer
 * questions. "i'm one person, i can't spend all day researching each company
 * before i email them" was one of two that neither engine answered with any
 * vendor at all -- not OutReign, not Apollo, not anyone. Thirteen of the 47
 * answers recommended nobody, and that share was far higher when the question
 * was asked in a buyer's words than in the category's.
 *
 * So this is not a feature page. It is the clearest answer to that exact
 * question, which is the page type AI traffic lands on: the title is the
 * question, the first two sentences answer it, and the rest is how, what it
 * costs and where it stops. Nothing here is a claim the repository cannot
 * support, and the data sourcing is described the way the site describes it
 * everywhere else.
 */
const faqs: { question: string; answer: string }[] = [
  {
    question: "How long does researching one prospect actually take?",
    answer: "By hand, the usual estimate people give is ten to twenty minutes per account: open the site, read the about page, check recent news, find the right person, work out what to say. OutReign does the reading and hands you a draft, so your time goes on judging the draft rather than gathering the facts.",
  },
  {
    question: "Does it make things up about the company?",
    answer: "No. A fact only reaches the email if it came from a source the research actually read, and it is quoted rather than paraphrased, because paraphrasing is what reverses a number or an actor. Lines that are not the quoted fact have to pass a grounding check: no new numbers, names or results, and ideas framed as possibilities rather than assertions.",
  },
  {
    question: "Do I still get to read it before it sends?",
    answer: "Yes. Every draft is saved for you to review, edit or discard. Nothing is sent because the research finished.",
  },
  {
    question: "What does it cost to try?",
    answer: "The Explore plan is free: 100 lead searches a month, up to 25 results per search, and 100 emails a month. Searching does not cost a credit; saving and enriching a lead does. Paid plans start at $39 a month for 1,000 prospects.",
  },
  {
    question: "What if the company has almost nothing public?",
    answer: "Then the research says so rather than inventing something. A thin company produces a shorter, plainer email instead of a confident one built on a guess, which is the honest outcome and the one that does not embarrass you.",
  },
];

const ProspectResearch = () => (
  <>
    <SEOHead
      title="Research Every Prospect Without Spending 20 Minutes Each | OutReign"
      description="One person cannot hand-research every account. Here is how to get a researched, personalised first email for each lead without doing the reading yourself, what it costs, and where it stops."
      canonicalUrl="https://outreign.io/prospect-research"
    />
    <BreadcrumbSchema items={[{ name: "Home", url: "https://outreign.io/" }, { name: "Prospect research", url: "https://outreign.io/prospect-research" }]} />
    <FAQSchema faqs={faqs} />

    <div className="min-h-screen" style={{ background: "hsl(261 75% 2%)", color: "hsl(0 0% 92%)" }}>
      <Navbar />

      <div className="max-w-3xl mx-auto px-6 pt-24 pb-16">
        <p className="font-serif italic text-base mb-4" style={{ color: "hsl(261 75% 65%)" }}>
          For one-person outbound
        </p>
        <h1
          className="font-display font-bold mb-6"
          style={{ fontSize: "clamp(2rem, 5vw, 3.25rem)", lineHeight: 1.08, letterSpacing: "-0.02em" }}
        >
          You cannot spend all day researching every company before you email it
        </h1>

        {/* The first two sentences answer the question. Everything after is detail. */}
        <p className="text-lg font-light leading-relaxed mb-5" style={{ color: "hsl(0 0% 100% / 0.78)" }}>
          So do not do the reading. Have the research done for every lead on your list, then spend
          your time judging the draft that comes back instead of gathering the facts that went
          into it.
        </p>
        <p className="text-base font-light leading-relaxed mb-10" style={{ color: "hsl(0 0% 100% / 0.6)" }}>
          That is the whole of what OutReign does for a solo founder: it reads the company, pulls
          out what is actually true about it, writes a first email built on that, and leaves it in
          your drafts for you to approve. You still decide what goes out.
        </p>

        <Link
          to="/auth"
          className="inline-flex items-center gap-2 rounded-full px-8 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-90"
          style={{ background: "linear-gradient(135deg, hsl(261 75% 60%), hsl(261 75% 50%))" }}
        >
          Start free <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </Link>
      </div>

      <section className="max-w-3xl mx-auto px-6 pb-16" aria-labelledby="how-heading">
        <h2 id="how-heading" className="font-display text-2xl font-bold mb-6">How it works</h2>
        <ol className="space-y-5 text-base font-light leading-relaxed" style={{ color: "hsl(0 0% 100% / 0.72)" }}>
          <li>
            <strong className="font-medium" style={{ color: "hsl(0 0% 95%)" }}>Describe who you sell to in plain English.</strong>{" "}
            No boolean strings and no filter dropdowns. You get back verified contacts from public
            records and licensed data partnerships, ranked by how well each one fits what you
            described.
          </li>
          <li>
            <strong className="font-medium" style={{ color: "hsl(0 0% 95%)" }}>The research runs per lead.</strong>{" "}
            It reads the company's own site and other public sources and keeps the facts it can
            attribute, discarding what it cannot. A company with little public information produces
            a short answer, not a confident one.
          </li>
          <li>
            <strong className="font-medium" style={{ color: "hsl(0 0% 95%)" }}>The email is drafted on those facts.</strong>{" "}
            The fact is quoted rather than reworded, because rewording is how a number or an actor
            gets reversed. The lines around it cannot introduce new numbers, names or results.
          </li>
          <li>
            <strong className="font-medium" style={{ color: "hsl(0 0% 95%)" }}>The address is checked before anything sends.</strong>{" "}
            An SMTP handshake confirms the mailbox accepts mail, so a bounce is caught before it
            costs you reputation rather than after.
          </li>
          <li>
            <strong className="font-medium" style={{ color: "hsl(0 0% 95%)" }}>You review the draft.</strong>{" "}
            It waits in your drafts. Nothing leaves because the research finished.
          </li>
        </ol>
      </section>

      <section className="max-w-3xl mx-auto px-6 pb-16" aria-labelledby="limits-heading">
        <h2 id="limits-heading" className="font-display text-2xl font-bold mb-6">Where it stops</h2>
        <ul className="space-y-3 text-base font-light leading-relaxed list-disc pl-5" style={{ color: "hsl(0 0% 100% / 0.7)" }}>
          <li>It can only use what is public. A company with a one-page site gives you a thin draft, and it will read as one.</li>
          <li>It writes the first email. Judging whether that email is worth sending is still yours.</li>
          <li>It is built for one person and small teams doing their own outbound, not for a twenty-seat sales floor with its own data contract.</li>
        </ul>
      </section>

      <section className="max-w-3xl mx-auto px-6 pb-16" aria-labelledby="price-heading">
        <h2 id="price-heading" className="font-display text-2xl font-bold mb-6">What it costs</h2>
        <p className="text-base font-light leading-relaxed mb-4" style={{ color: "hsl(0 0% 100% / 0.72)" }}>
          Explore is free: 100 lead searches a month, up to 25 results a search, 100 emails a month.
          Searching costs nothing; saving and enriching a lead is what spends a credit. Paid plans
          are $39 a month for 1,000 prospects, $89 for 2,500, $179 for 5,000 and $249 for 15,000,
          with unlimited seats on every paid plan.
        </p>
        <Link to="/pricing" className="text-sm font-medium underline underline-offset-4" style={{ color: "hsl(261 75% 70%)" }}>
          Full pricing
        </Link>
      </section>

      <section className="max-w-3xl mx-auto px-6 pb-16" aria-labelledby="faq-heading">
        <h2 id="faq-heading" className="font-display text-2xl font-bold mb-6">Questions</h2>
        <dl className="space-y-6">
          {faqs.map(({ question, answer }) => (
            <div key={question}>
              <dt className="text-base font-medium mb-2" style={{ color: "hsl(0 0% 95%)" }}>{question}</dt>
              <dd className="text-base font-light leading-relaxed" style={{ color: "hsl(0 0% 100% / 0.68)" }}>{answer}</dd>
            </div>
          ))}
        </dl>
      </section>

      <section className="max-w-3xl mx-auto px-6 pb-20 text-sm" style={{ color: "hsl(240 10% 70%)" }}>
        <p>
          Comparing tools instead?{" "}
          <Link to="/vs-apollo" className="underline underline-offset-4">OutReign vs Apollo</Link>,{" "}
          <Link to="/vs-instantly" className="underline underline-offset-4">vs Instantly</Link>, or the{" "}
          <Link to="/alternatives" className="underline underline-offset-4">full list of alternatives</Link>.
        </p>
      </section>

      <Suspense fallback={<SectionLoader />}>
        <FooterSection />
      </Suspense>
    </div>
  </>
);

export default ProspectResearch;
