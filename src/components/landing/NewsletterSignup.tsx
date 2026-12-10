import { useState, type FormEvent } from "react";
import { ArrowRight, Check, Loader2, Mail } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";

export const NewsletterSignup = () => {
  const [email, setEmail] = useState("");
  const [website, setWebsite] = useState("");
  const [state, setState] = useState<"idle" | "sending" | "done" | "error">("idle");
  const [message, setMessage] = useState("");

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setState("sending");
    const { data, error } = await supabase.functions.invoke("newsletter-subscribe", { body: { email, website } });
    if (error || !data?.success) {
      setState("error");
      setMessage(data?.error ?? "Could not subscribe right now. Try again shortly.");
      return;
    }
    setState("done");
  };

  return (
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
        {state === "done" ? (
          <p role="status" className="mt-8 inline-flex items-center gap-2 font-semibold text-foreground">
            <Check className="h-5 w-5 text-primary" aria-hidden="true" /> Check your inbox and click the link to confirm your subscription.
          </p>
        ) : (
          <form onSubmit={submit} className="mx-auto mt-8 flex max-w-md flex-col gap-3 sm:flex-row">
            <label htmlFor="newsletter-email" className="sr-only">Email address</label>
            <input
              id="newsletter-email"
              type="email"
              required
              autoComplete="email"
              placeholder="you@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="flex-1 rounded-lg border border-border bg-background px-4 py-3 text-foreground placeholder:text-muted-foreground focus-visible:outline focus-visible:outline-2 focus-visible:outline-primary"
            />
            <input type="text" tabIndex={-1} autoComplete="off" aria-hidden="true" value={website} onChange={(e) => setWebsite(e.target.value)} className="hidden" name="website" />
            <button
              type="submit"
              disabled={state === "sending"}
              className="inline-flex items-center justify-center gap-2 rounded-lg bg-primary px-6 py-3 font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-60 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
            >
              {state === "sending" ? <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> : <>Subscribe <ArrowRight className="h-4 w-4" aria-hidden="true" /></>}
            </button>
          </form>
        )}
        {state === "error" && <p role="alert" className="mt-3 text-sm text-destructive">{message}</p>}
      </div>
    </section>
  );
};
