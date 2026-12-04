import { Navbar } from "@/components/Navbar";
import { SEOHead, BreadcrumbSchema, FAQSchema } from "@/components/seo";
import { Link } from "react-router-dom";
import { lazy, Suspense } from "react";
import { ArrowRight } from "lucide-react";
import { PLAN_FEATURES } from "@/lib/plan-features";
import { MAX_SKILLS_PER_MESSAGE, MAX_SKILL_BODY_CHARS, PREMADE_SKILL_SLUGS } from "@/lib/premade-skills";

const FooterSection = lazy(() =>
  import("@/components/landing/FooterSection").then((m) => ({ default: m.FooterSection }))
);

const SectionLoader = () => (
  <div className="py-16 flex items-center justify-center">
    <div className="w-6 h-6 rounded-full border-2 animate-spin border-primary/30 border-t-primary" />
  </div>
);

/**
 * The public page for Agent Skills.
 *
 * The numbers are read from PLAN_FEATURES and PREMADE_SLUGS rather than typed
 * here, which is the point: the AI-search audit on 2026-12-01 found that
 * engines quote a product's own pages back at buyers, so a count that drifts
 * out of date is a wrong fact an engine then repeats. The caps and the premade
 * list cannot go stale while they are rendered from the source of truth.
 */
const capLabel = (n: number) => (n < 0 ? "Unlimited" : n === 0 ? "Premade only" : String(n));

const PLAN_ROWS: { plan: string; cap: number }[] = [
  { plan: "Explore (free)", cap: PLAN_FEATURES.free.customSkills },
  { plan: "Starter", cap: PLAN_FEATURES.starter.customSkills },
  { plan: "Growth", cap: PLAN_FEATURES.growth.customSkills },
  { plan: "Pro", cap: PLAN_FEATURES.pro.customSkills },
  { plan: "Agency", cap: PLAN_FEATURES.agency.customSkills },
];

const faqs: { question: string; answer: string }[] = [
  {
    question: "How do I use a skill?",
    answer: "Write its name with a slash in your message to the agent, then say what you want. “/six-email-sequence for the leads I saved today” applies that skill to that request. Nothing to switch on first.",
  },
  {
    question: "What is the difference between a premade and a custom skill?",
    answer: `A premade skill ships with the product and is the same for everyone: there are ${PREMADE_SKILL_SLUGS.length} of them, covering cold email copywriting, four- and six-touch sequences, objection replies, messaging frameworks and an anti-AI-slop editing pass. They are on every plan, including the free one. A custom skill is one you write yourself and reuse. Nobody else can see, edit or use it, not even teammates in your workspace, and the number you can keep depends on your plan.`,
  },
  {
    question: "Can a skill make the agent do something it otherwise could not?",
    answer: "No, and this is deliberate. A skill changes how the agent does the work, never what it is allowed to do. The agent's tool scope decides that, and the scope limit is restated after any skill text, so a skill cannot talk an agent into sending mail it was not granted the ability to send.",
  },
  {
    question: "Can I name a skill anything?",
    answer: "Almost. Two to sixty-four characters, lower case letters, numbers and hyphens. The premade names are reserved, so a custom skill cannot quietly replace a built-in framework.",
  },
  {
    question: "Are there limits on a skill itself?",
    answer: `A skill body is up to ${MAX_SKILL_BODY_CHARS.toLocaleString()} characters, and a single message can invoke at most ${MAX_SKILLS_PER_MESSAGE}. Past that the instructions start crowding out the lead data the request is actually about.`,
  },
  {
    question: "Does invoking a skill cost anything?",
    answer: "No. It uses no credits and sends nothing. Writing and invoking skills is free on any plan that has them.",
  },
];

const AgentSkills = () => (
  <>
    <SEOHead
      title="Agent Skills: Teach Your AI SDR How You Work | OutReign"
      description="Write a skill once, then invoke it by name. '/our-icp draft these' applies your own instructions to that request. Premade skills on every plan, custom ones on paid plans."
      canonicalUrl="https://outreign.io/ai-agent-skills"
    />
    <BreadcrumbSchema items={[{ name: "Home", url: "https://outreign.io/" }, { name: "Agent Skills", url: "https://outreign.io/ai-agent-skills" }]} />
    <FAQSchema faqs={faqs} />

    <div className="min-h-screen" style={{ background: "hsl(261 75% 2%)", color: "hsl(0 0% 92%)" }}>
      <Navbar />

      <div className="max-w-3xl mx-auto px-6 pt-24 pb-16">
        <p className="font-serif italic text-base mb-4" style={{ color: "hsl(261 75% 65%)" }}>
          Agent Skills
        </p>
        <h1
          className="font-display font-bold mb-6"
          style={{ fontSize: "clamp(2rem, 5vw, 3.25rem)", lineHeight: 1.08, letterSpacing: "-0.02em" }}
        >
          Teach the agent how you work, once
        </h1>

        <p className="text-lg font-light leading-relaxed mb-5" style={{ color: "hsl(0 0% 100% / 0.78)" }}>
          Write a skill, then invoke it by name: <code className="px-1.5 py-0.5 rounded" style={{ background: "hsl(261 75% 50% / 0.18)" }}>/our-icp draft these</code>{" "}
          and the agent follows your instructions for that request. It works the way{" "}
          <code className="px-1.5 py-0.5 rounded" style={{ background: "hsl(261 75% 50% / 0.18)" }}>/skill</code> works in a coding assistant.
        </p>
        <p className="text-base font-light leading-relaxed mb-10" style={{ color: "hsl(0 0% 100% / 0.6)" }}>
          You stop re-explaining the same rules every time. {PREMADE_SKILL_SLUGS.length} premade skills come with the
          product on every plan, including the free one. Paid plans add your own.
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
            <strong className="font-medium" style={{ color: "hsl(0 0% 95%)" }}>Write the skill.</strong>{" "}
            Plain instructions, in your words. Who you sell to, the voice to write in, what never to
            say, the structure a sequence should follow. Give it a short name.
          </li>
          <li>
            <strong className="font-medium" style={{ color: "hsl(0 0% 95%)" }}>Invoke it by name.</strong>{" "}
            Put the name with a slash in your message. The agent loads those instructions for that
            turn and follows them while it does the work you asked for.
          </li>
          <li>
            <strong className="font-medium" style={{ color: "hsl(0 0% 95%)" }}>Reuse it.</strong>{" "}
            The same skill applies to drafting, follow-ups, reply handling and research. One place to
            change your mind, rather than a rule repeated across a dozen past chats.
          </li>
        </ol>
      </section>

      <section className="max-w-3xl mx-auto px-6 pb-16" aria-labelledby="premade-heading">
        <h2 id="premade-heading" className="font-display text-2xl font-bold mb-6">
          The {PREMADE_SKILL_SLUGS.length} premade skills, on every plan
        </h2>
        <p className="text-base font-light leading-relaxed mb-5" style={{ color: "hsl(0 0% 100% / 0.7)" }}>
          These ship with the product. Invoke any of them by name, including on the free plan.
        </p>
        <ul className="grid sm:grid-cols-2 gap-x-6 gap-y-2 text-sm font-mono">
          {PREMADE_SKILL_SLUGS.map((slug) => (
            <li key={slug} style={{ color: "hsl(261 75% 72%)" }}>/{slug}</li>
          ))}
        </ul>
      </section>

      <section className="max-w-3xl mx-auto px-6 pb-16" aria-labelledby="plans-heading">
        <h2 id="plans-heading" className="font-display text-2xl font-bold mb-6">Custom skills by plan</h2>
        <table className="w-full text-sm">
          <thead>
            <tr style={{ color: "hsl(0 0% 100% / 0.5)" }}>
              <th scope="col" className="text-left py-2 font-medium">Plan</th>
              <th scope="col" className="text-right py-2 font-medium">Custom skills you can keep</th>
            </tr>
          </thead>
          <tbody>
            {PLAN_ROWS.map(({ plan, cap }) => (
              <tr key={plan} style={{ borderTop: "1px solid hsl(261 75% 50% / 0.18)" }}>
                <th scope="row" className="text-left py-3 font-normal" style={{ color: "hsl(0 0% 92%)" }}>{plan}</th>
                <td className="text-right py-3" style={{ color: "hsl(0 0% 100% / 0.72)" }}>{capLabel(cap)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mt-4 text-sm font-light" style={{ color: "hsl(0 0% 100% / 0.55)" }}>
          The premade skills are on every plan either way. Editing a skill you already have never
          counts against the number.
        </p>
      </section>

      <section className="max-w-3xl mx-auto px-6 pb-16" aria-labelledby="limits-heading">
        <h2 id="limits-heading" className="font-display text-2xl font-bold mb-6">Where it stops</h2>
        <ul className="space-y-3 text-base font-light leading-relaxed list-disc pl-5" style={{ color: "hsl(0 0% 100% / 0.7)" }}>
          <li>A skill changes how the agent works, never what it is allowed to do. Its tool scope decides that, and the scope limit is restated after any skill text.</li>
          <li>A premade name is reserved, so a custom skill cannot quietly replace a built-in framework.</li>
          <li>A skill body is up to {MAX_SKILL_BODY_CHARS.toLocaleString()} characters, and one message can invoke at most {MAX_SKILLS_PER_MESSAGE}.</li>
          <li>Skills instruct. They are not code and cannot call anything the agent could not already call.</li>
        </ul>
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
          <Link to="/ai-sdr-agent" className="underline underline-offset-4">the AI SDR agent</Link>,{" "}
          <Link to="/prospect-research" className="underline underline-offset-4">researching every prospect</Link>,{" "}
          <Link to="/pricing" className="underline underline-offset-4">pricing</Link>.
        </p>
      </section>

      <Suspense fallback={<SectionLoader />}>
        <FooterSection />
      </Suspense>
    </div>
  </>
);

export default AgentSkills;
