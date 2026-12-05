import { useEffect, useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { RefreshCw } from "lucide-react";
import { Panel, PanelBody, PanelHeader } from "@/components/dashboard/Panel";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edge-error";
import {
  formatCredits,
  percentLeft,
  noBalanceText,
  vendorName,
  vendorState,
  vendorsToShow,
  type VendorRow,
  type VendorState,
} from "@/lib/vendor-credits";

interface ProviderStatus {
  available: boolean;
  note: string;
  providers: VendorRow[];
}

const STATE_LABEL: Record<VendorState, string> = {
  empty: "Top up now",
  low: "Running low",
  ok: "OK",
  unknown: "Answering",
};

const STATE_CLASS: Record<VendorState, string> = {
  empty: "bg-destructive/15 text-destructive border-destructive/30",
  low: "bg-amber-500/15 text-amber-400 border-amber-500/30",
  ok: "bg-muted text-muted-foreground border-border",
  unknown: "bg-muted text-muted-foreground border-border",
};

/**
 * Every data vendor the lead service buys from, with how much is left on each
 * account, so they can be topped up before one runs dry.
 *
 * The numbers come from the lead service, which asks each vendor that
 * publishes a balance call (Fiber, Crustdata, Enrich.so, Wiza, Findymail,
 * MoltSets). The others only say when they are already out, so they show as
 * answering or empty. Admin-only, like the probe it reads: it names which
 * suppliers we buy from.
 */
export const VendorCreditsCard = () => {
  const [status, setStatus] = useState<ProviderStatus | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [readAt, setReadAt] = useState<Date | null>(null);

  const load = async () => {
    setLoading(true);
    setError(null);
    const { data, error: invokeError } = await supabase.functions.invoke("integration-secrets-probe", {
      body: { only: "providers" },
    });
    setLoading(false);
    if (invokeError) {
      setError(await edgeErrorMessage(invokeError, "Could not read the vendor balances."));
      return;
    }
    const providers = (data as { providers?: ProviderStatus } | null)?.providers;
    setStatus(providers && typeof providers === "object" ? providers : null);
    setReadAt(new Date());
  };

  useEffect(() => {
    void load();
  }, []);

  const rows = status?.available ? vendorsToShow(status.providers) : [];
  const attention = rows.filter((r) => ["empty", "low"].includes(vendorState(r))).length;

  return (
    <Panel>
      <PanelHeader
        title="Data vendor credits"
        meta={attention > 0 ? `${attention} need${attention === 1 ? "s" : ""} topping up` : undefined}
        actions={
          <Button variant="ghost" size="sm" onClick={() => void load()} disabled={loading}>
            <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
          </Button>
        }
      />
      <PanelBody>
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
        {!error && loading && !status ? <div className="h-7 w-40 animate-pulse rounded bg-muted" /> : null}
        {status && !status.available ? <p className="text-sm text-muted-foreground">{status.note}</p> : null}
        {rows.length > 0 ? (
          <ul className="divide-y divide-border">
            {rows.map((r) => {
              const state = vendorState(r);
              const b = r.balance;
              const pct = percentLeft(b);
              return (
                <li key={r.provider} className="space-y-1.5 py-2.5">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-sm font-medium">{vendorName(r.provider)}</span>
                    <Badge variant="outline" className={STATE_CLASS[state]}>
                      {STATE_LABEL[state]}
                    </Badge>
                  </div>
                  <p className="text-xs text-muted-foreground">
                    {b?.unlimited
                      ? "Unlimited plan"
                      : b && b.remaining !== null
                        ? `${formatCredits(b.remaining)}${b.limit ? ` of ${formatCredits(b.limit)}` : ""} ${b.unit === "tokens" ? "tokens" : "credits"} left` +
                          (b.resets_on ? ` · renews ${formatDistanceToNow(new Date(b.resets_on), { addSuffix: true })}` : "") +
                          (b.read_at ? ` · last read ${formatDistanceToNow(new Date(b.read_at), { addSuffix: true })}` : "")
                        : r.out_of_credits
                          ? `Out of credit${r.since ? ` since ${formatDistanceToNow(new Date(r.since), { addSuffix: true })}` : ""}. Searches skip it until it is topped up.`
                          : noBalanceText(r)}
                  </p>
                  {b?.breakdown ? (
                    <p className="text-xs text-muted-foreground">
                      {Object.entries(b.breakdown)
                        .map(([k, v]) => `${k.replace(/_/g, " ")} ${formatCredits(v)}`)
                        .join(" · ")}
                    </p>
                  ) : null}
                  {pct !== null ? <Progress value={pct} className="h-1.5" /> : null}
                </li>
              );
            })}
          </ul>
        ) : null}
        {readAt ? (
          <p className="mt-2 text-[0.625rem] text-muted-foreground">
            Read from the lead service at {readAt.toLocaleTimeString()}. Balances are at most a minute old.
          </p>
        ) : null}
      </PanelBody>
    </Panel>
  );
};
