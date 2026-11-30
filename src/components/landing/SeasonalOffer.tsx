import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, Copy, TicketPercent } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BLACK_FRIDAY_OFFER, isSeasonalOfferActive } from "@/lib/seasonal-offer";

export function SeasonalOffer({ pricing = false }: { pricing?: boolean }) {
  // Keep the prerender and first hydration identical, then check the deadline.
  const [active, setActive] = useState(true);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const check = () => setActive(isSeasonalOfferActive());
    check();
    const timer = window.setInterval(check, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    if (!copied) return;
    const timer = window.setTimeout(() => setCopied(false), 2_000);
    return () => window.clearTimeout(timer);
  }, [copied]);

  if (!active) return null;

  const copyCode = async () => {
    try {
      await navigator.clipboard.writeText(BLACK_FRIDAY_OFFER.code);
      setCopied(true);
    } catch {
      // The code remains visible and selectable when clipboard access is denied.
      setCopied(false);
    }
  };

  const codeButton = (
    <Button variant="ghost" onClick={() => void copyCode()} aria-label={copied ? "BF26 copied" : "Copy code BF26"} className={pricing ? "h-12 rounded-full border border-primary/40 bg-muted/50 px-6 font-mono text-lg font-bold text-foreground" : "h-8 rounded-full border border-primary/30 bg-muted/50 px-3 font-mono text-xs font-bold text-foreground"} title="Copy checkout code">
      {BLACK_FRIDAY_OFFER.code}
      {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
    </Button>
  );

  return (
    <aside aria-label="Black Friday and Cyber Monday offer" className={pricing ? "mb-10 w-full border-b border-border bg-background px-4 pt-6 pb-10 text-center text-foreground sm:mb-12 sm:pb-12" : "mb-5 w-full rounded-lg border border-border bg-muted/40 px-3 py-3 text-foreground backdrop-blur-sm sm:mb-8 sm:px-5"}>
      {pricing ? (
        <>
          <p className="mb-5 inline-flex items-center gap-2 rounded-full border border-border bg-muted/50 px-4 py-2 text-xs font-medium text-foreground">
            <TicketPercent className="h-4 w-4 text-primary" aria-hidden="true" /> Black Friday / Cyber Monday
          </p>
          <h2 className="landing-hero-copy font-display text-4xl font-extrabold leading-tight sm:text-6xl">
            Your first month.<br /><span className="landing-hero-highlight font-display italic animate-shiny">On us.</span>
          </h2>
          <p className="mt-4 text-lg font-medium text-foreground">First month free on any plan.</p>
          <p className="mt-2 text-sm leading-relaxed text-foreground/80">Use code <strong className="font-mono">{BLACK_FRIDAY_OFFER.code}</strong> at checkout to redeem your free month.</p>
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            {codeButton}
            <Button asChild className="cta-pill-glow h-12 rounded-full px-6"><a href="#pricing">Choose your plan <ArrowRight aria-hidden="true" /></a></Button>
          </div>
          <p className="mt-5 text-xs leading-relaxed text-foreground/80">Ends {BLACK_FRIDAY_OFFER.deadlineLabel}.<br />Regular plan pricing applies after the free month.</p>
        </>
      ) : (
        <>
          <div className="flex flex-wrap items-center justify-center gap-x-3 gap-y-2 text-sm">
            <span className="flex items-center gap-2 text-xs font-medium"><TicketPercent className="h-4 w-4 shrink-0 text-primary" aria-hidden="true" />Black Friday / Cyber Monday</span>
            <span className="font-semibold">First month free on any plan.</span>
            {codeButton}
            <Button asChild variant="link" className="h-8 p-0 text-xs text-foreground"><Link to="/pricing">View deal <ArrowRight aria-hidden="true" /></Link></Button>
          </div>
          <p className="mt-1 text-center text-[11px] leading-relaxed text-foreground/80">Use BF26 at checkout · Ends {BLACK_FRIDAY_OFFER.deadlineLabel}</p>
        </>
      )}
      <span role="status" className="sr-only">{copied ? "Code BF26 copied to clipboard" : ""}</span>
    </aside>
  );
}