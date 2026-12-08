import { ArrowRight, Mail } from "lucide-react";

const GHOST_SIGNUP_URL = "https://bdot-industries.ghost.io/#/portal/signup";

export const NewsletterSignup = () => (
  <section className="relative px-5 py-16 sm:px-6 sm:py-20" aria-labelledby="newsletter-heading">
    <div
      className="mx-auto max-w-3xl rounded-2xl px-6 py-10 sm:px-12 sm:py-12 text-center"
      style={{ background: "hsl(261 75% 50% / 0.08)", border: "1px solid hsl(261 75% 50% / 0.25)" }}
    >
      <Mail className="mx-auto mb-4 h-7 w-7 text-primary" aria-hidden="true" />
      <h2 id="newsletter-heading" className="font-display text-3xl sm:text-4xl font-extrabold text-foreground">
        The Signal <span className="italic text-primary">Standard</span>
      </h2>
      <p className="mx-auto mt-4 max-w-xl text-base text-muted-foreground">
        The BDØT Industries newsletter on outbound sales, useful automation and building OutReign. Every issue in full. Unsubscribe anytime.
      </p>
      <a
        href={GHOST_SIGNUP_URL}
        target="_blank"
        rel="noopener noreferrer"
        className="mt-8 inline-flex items-center gap-2 rounded-lg bg-primary px-6 py-3 font-semibold text-primary-foreground transition-opacity hover:opacity-90 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
      >
        Subscribe to the newsletter <ArrowRight className="h-4 w-4" aria-hidden="true" />
      </a>
    </div>
  </section>
);
