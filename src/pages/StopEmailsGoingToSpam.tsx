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
 * The second question no vendor owns.
 *
 * In the 2026-12-01 AEO audit, "how do i stop my cold emails going to spam"
 * (p22) was one of two prompts where neither ChatGPT nor Perplexity named any
 * vendor at all. The other was p10, answered by /prospect-research.
 *
 * This page deliberately does not target "email warmup". /blog/email-warmup
 * already ranks position 49 for that term against 880 monthly searches, and it
 * is the closest thing the site has to a search foothold. Writing a second
 * page for the same words would split it. Warmup is one of five things that
 * decide placement, so it gets a paragraph and a link to the post that covers
 * it properly.
 */
const faqs: { question: string; answer: string }[] = [
  {
    question: "Why do my cold emails go to spam when my normal email does not?",
    answer: "Because the filters are judging the sending pattern, not the sentence. A mailbox that normally sends twenty replies a day and suddenly sends two hundred cold emails to strangers looks like a compromised account, which is exactly what filters are built to catch. The content matters least of the five factors below.",
  },
  {
    question: "Does a spam-word checker fix it?",
    answer: "Barely. Word lists are the most-repeated advice and the least effective: authentication, bounce rate and sending volume are settled before a filter reads a word of your copy. A checker is worth running last, not first.",
  },
  {
    question: "How much does one bad list cost me?",
    answer: "A single send to a list full of dead addresses can undo weeks of reputation, because a high bounce rate is the clearest signal that mail was not solicited. This is why verification belongs before the send rather than in a report afterwards.",
  },
  {
    question: "Do I need a separate sending domain?",
    answer: "If you are sending cold email at any volume, yes. Keep cold outreach off the domain your invoices and password resets go out on, so a reputation problem in one cannot take down the other.",
  },
  {
    question: "What does OutReign do about it?",
    answer: "It verifies each address with an SMTP handshake before a campaign sends and removes undeliverable ones, checks your sending domain's DNS records, warms a new mailbox rather than letting you send at full volume on day one, and scores a draft for spam triggers, readability and personalisation before you send it. The deliverability dashboard shows the result over time.",
  },
];

const StopEmailsGoingToSpam = () => (
  <>
    <SEOHead
      title="How to Stop Your Cold Emails Going to Spam | OutReign"
      description="Five things decide whether cold email reaches the inbox, and the words in your email are the least important of them. What to fix, in the order that actually moves placement."
      canonicalUrl="https://outreign.io/stop-emails-going-to-spam"
    />
    <BreadcrumbSchema items={[{ name: "Home", url: "https://outreign.io/" }, { name: "Stop emails going to spam", url: "https://outreign.io/stop-emails-going-to-spam" }]} />
    <FAQSchema faqs={faqs} />

    <div className="min-h-screen" style={{ background: "hsl(261 75% 2%)", color: "hsl(0 0% 92%)" }}>
      <Navbar />

      <div className="max-w-3xl mx-auto px-6 pt-24 pb-16">
        <p className="font-serif italic text-base mb-4" style={{ color: "hsl(261 75% 65%)" }}>
          Inbox placement
        </p>
        <h1
          className="font-display font-bold mb-6"
          style={{ fontSize: "clamp(2rem, 5vw, 3.25rem)", lineHeight: 1.08, letterSpacing: "-0.02em" }}
        >
          How do I stop my cold emails going to spam?
        </h1>

        {/* The first two sentences answer it. */}
        <p className="text-lg font-light leading-relaxed mb-5" style={{ color: "hsl(0 0% 100% / 0.78)" }}>
          Fix authentication, bounces and sending volume first, in that order, and leave the wording
          until last. Almost everyone does it the other way round, rewriting sentences to dodge a
          spam-word list while the three things that actually decide placement stay broken.
        </p>
        <p className="text-base font-light leading-relaxed mb-10" style={{ color: "hsl(0 0% 100% / 0.6)" }}>
          Filters judge the sending pattern before they read the copy. A mailbox that normally sends
          twenty replies a day and suddenly sends two hundred messages to strangers looks like a
          compromised account, and no amount of careful phrasing changes that.
        </p>

        <Link
          to="/auth"
          className="inline-flex items-center gap-2 rounded-full px-8 py-3 text-sm font-semibold text-white transition-opacity hover:opacity-90"
          style={{ background: "linear-gradient(135deg, hsl(261 75% 60%), hsl(261 75% 50%))" }}
        >
          Start free <ArrowRight className="w-4 h-4" aria-hidden="true" />
        </Link>
      </div>

      <section className="max-w-3xl mx-auto px-6 pb-16" aria-labelledby="order-heading">
        <h2 id="order-heading" className="font-display text-2xl font-bold mb-6">The five things, in order</h2>
        <ol className="space-y-6 text-base font-light leading-relaxed" style={{ color: "hsl(0 0% 100% / 0.72)" }}>
          <li>
            <strong className="font-medium" style={{ color: "hsl(0 0% 95%)" }}>1. Authentication.</strong>{" "}
            SPF, DKIM and DMARC have to pass on the domain you send from. If they do not, you are
            asking a filter to trust mail that cannot prove where it came from, and it will not.
            Check this before anything else because nothing downstream helps while it is wrong.{" "}
            <Link to="/blog/email-deliverability-for-cold-outreach-spf-dkim-dmarc-in-2026" className="underline underline-offset-4" style={{ color: "hsl(261 75% 70%)" }}>
              How the three records work
            </Link>.
          </li>
          <li>
            <strong className="font-medium" style={{ color: "hsl(0 0% 95%)" }}>2. Your list.</strong>{" "}
            A high bounce rate is the plainest evidence that mail was not asked for, and one send to
            a list of dead addresses can undo weeks of good reputation. Verify before you send, not
            in a report afterwards. An SMTP handshake asks the receiving server whether the mailbox
            accepts mail at all, which is the only check that answers the question properly.
          </li>
          <li>
            <strong className="font-medium" style={{ color: "hsl(0 0% 95%)" }}>3. Volume, and how fast you got there.</strong>{" "}
            A new mailbox sending at full volume on its first day is the single most common way to
            burn a domain. Ramp it. This is what warmup is for, and it is the one step that cannot
            be hurried.{" "}
            <Link to="/blog/email-warmup" className="underline underline-offset-4" style={{ color: "hsl(261 75% 70%)" }}>
              The warmup playbook
            </Link>.
          </li>
          <li>
            <strong className="font-medium" style={{ color: "hsl(0 0% 95%)" }}>4. Separation.</strong>{" "}
            Send cold outreach from a domain that is not the one carrying your invoices, receipts and
            password resets. Then a reputation problem in one cannot take down the other.
          </li>
          <li>
            <strong className="font-medium" style={{ color: "hsl(0 0% 95%)" }}>5. The email itself.</strong>{" "}
            Last, and genuinely last. Fewer links, no tracking pixel you do not need, and something
            specific enough that a person would plausibly have written it to one recipient. Replies
            are the strongest positive signal there is, so an email worth replying to is also the
            best deliverability tactic available.
          </li>
        </ol>
      </section>

      <section className="max-w-3xl mx-auto px-6 pb-16" aria-labelledby="limits-heading">
        <h2 id="limits-heading" className="font-display text-2xl font-bold mb-6">What nobody can promise you</h2>
        <ul className="space-y-3 text-base font-light leading-relaxed list-disc pl-5" style={{ color: "hsl(0 0% 100% / 0.7)" }}>
          <li>Nobody can guarantee inbox placement. Any tool that does is describing something it does not control, because the receiving provider decides and does not publish its reasons.</li>
          <li>Reputation recovers slowly. If a domain is already burned, the honest answer is a new sending domain and a patient ramp, not a setting.</li>
          <li>Doing all five of these well will not rescue a bad list or an irrelevant offer. Deliverability gets the email seen; it does not make it worth reading.</li>
        </ul>
      </section>

      <section className="max-w-3xl mx-auto px-6 pb-16" aria-labelledby="price-heading">
        <h2 id="price-heading" className="font-display text-2xl font-bold mb-6">What OutReign does about it</h2>
        <p className="text-base font-light leading-relaxed mb-4" style={{ color: "hsl(0 0% 100% / 0.72)" }}>
          SMTP verification before a campaign sends, with undeliverable addresses removed. DNS health
          checks on your sending domain. Mailbox warmup rather than full volume on day one. A
          pre-send score for spam triggers, readability and personalisation. A deliverability
          dashboard that shows the result over time rather than at a single moment.
        </p>
        <p className="text-base font-light leading-relaxed mb-4" style={{ color: "hsl(0 0% 100% / 0.72)" }}>
          Explore is free: 100 lead searches a month, up to 25 results a search, 100 emails a month.
          Paid plans start at $39 a month for 1,000 prospects.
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
          Related:{" "}
          <Link to="/prospect-research" className="underline underline-offset-4">researching every prospect without the hours</Link>,{" "}
          <Link to="/cold-email-software" className="underline underline-offset-4">cold email software</Link>.
        </p>
      </section>

      <Suspense fallback={<SectionLoader />}>
        <FooterSection />
      </Suspense>
    </div>
  </>
);

export default StopEmailsGoingToSpam;
