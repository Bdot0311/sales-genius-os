import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, Check, Copy, TicketPercent } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BLACK_FRIDAY_OFFER, isSeasonalOfferActive } from "@/lib/seasonal-offer";

export function SeasonalOffer({ pricing = false }: { pricing?: boolean }) {
  // Decided from the clock at render, on the server and in the browser alike.
  // Starting at `true` baked the offer into every page prerendered after the
  // deadline, so it flashed on load and stayed for crawlers and AI search.
  // A page built before the deadline and opened after it renders a little
  // differently from its HTML once; React repairs that on hydration.
  const [active, setActive] = useState(() => isSeasonalOfferActive());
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
    <aside aria-label="Black Friday and Cyber Monday offer" className={pricing ? "mb-10 w-full border-b border-border bg-background px-4 pt-6 pb-10 text-center text-foreground sm:mb-12 sm:pb-12" : "deal-announcement relative w-full overflow-hidden border-b border-primary/30 bg-secondary text-secondary-foreground"}>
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
        <Button asChild variant="link" className="relative z-10 flex h-auto min-h-16 w-full flex-col gap-1 whitespace-normal rounded-none px-3 py-2 text-center text-secondary-foreground hover:text-secondary-foreground sm:min-h-11 sm:flex-row sm:gap-3 sm:py-1">
          <Link to="/pricing">
            <span className="inline-flex items-center gap-2 text-xs font-semibold"><TicketPercent className="h-4 w-4 text-primary" aria-hidden="true" /><span className="hidden sm:inline">Black Friday / Cyber Monday · </span>First month free on any plan.</span>
            <span className="inline-flex items-center gap-2 text-[11px] sm:text-xs">Use <strong className="font-mono">BF26</strong> at checkout · Ends Tue, Dec 1, 11:59 PM ET <ArrowRight aria-hidden="true" /></span>
          </Link>
        </Button>
      )}
      <span role="status" className="sr-only">{copied ? "Code BF26 copied to clipboard" : ""}</span>
    </aside>
  );
}