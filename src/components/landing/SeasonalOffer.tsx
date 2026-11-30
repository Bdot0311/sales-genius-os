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

  return (
    <aside aria-label="Black Friday and Cyber Monday offer" className="mb-7 w-full border-y border-primary/30 bg-secondary/90 px-4 py-5 text-secondary-foreground backdrop-blur-sm sm:mb-8 sm:px-6">
      <div className="flex flex-col items-center justify-between gap-4 text-center sm:flex-row sm:text-left">
        <div className="min-w-0">
          <p className="mb-1 flex items-center justify-center gap-2 text-xs font-semibold uppercase tracking-widest text-primary sm:justify-start">
            <TicketPercent className="h-4 w-4 shrink-0" aria-hidden="true" />
            Black Friday / Cyber Monday
          </p>
          <h2 className="font-display text-2xl font-bold leading-tight sm:text-3xl">First month free on any plan.</h2>
          <p className="mt-2 text-sm leading-relaxed">Use code <strong className="font-mono">{BLACK_FRIDAY_OFFER.code}</strong> at checkout to redeem your free month.</p>
        </div>
        <div className="flex shrink-0 flex-col items-center gap-2">
          <Button variant="outline" onClick={() => void copyCode()} aria-label={copied ? "BF26 copied" : "Copy code BF26"} className="h-11 border-dashed border-primary/50 bg-background px-5 font-mono text-lg font-bold text-foreground" title="Copy checkout code">
            {BLACK_FRIDAY_OFFER.code}
            {copied ? <Check aria-hidden="true" /> : <Copy aria-hidden="true" />}
          </Button>
          <Button asChild variant="link" className="h-auto p-0 text-secondary-foreground">
            {pricing ? <a href="#pricing">Choose your plan <ArrowRight aria-hidden="true" /></a> : <Link to="/pricing">View plans <ArrowRight aria-hidden="true" /></Link>}
          </Button>
          <span role="status" className="sr-only">{copied ? "Code BF26 copied to clipboard" : ""}</span>
        </div>
      </div>
      <p className="mt-4 text-center text-xs leading-relaxed text-secondary-foreground/80 sm:text-left">Ends {BLACK_FRIDAY_OFFER.deadlineLabel}. Regular plan pricing applies after the free month.</p>
    </aside>
  );
}