import { useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Loader2, RefreshCw, Radar } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edge-error";
import { Chip, Panel, PanelBody, PanelHeader } from "@/components/dashboard/Panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";

/*
 * Signal leads: companies whose own fresh job posts show they need what this
 * user sells, with the buyer found and the post attached.
 *
 * What it watches for is written from the user's offer (signal_plans), so the
 * panel shows that plan back to them. When Outreign does not know what they
 * sell, the panel says so and the finder does nothing.
 */

interface Plan {
  offer_summary: string;
  hire_titles: string[];
  buyer_titles: string[];
  company_keywords: string[];
  why: string;
}

// The new tables are not in the generated types yet.
const db = supabase as any;

export function SignalLeadsPanel() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<"plan" | "run" | null>(null);

  const { data, isLoading } = useQuery({
    queryKey: ["signal-finder"],
    queryFn: async () => {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) return null;
      const [plan, settings] = await Promise.all([
        db.from("signal_plans").select("status, plan, error, updated_at").eq("user_id", uid).maybeSingle(),
        db.from("signal_finder_settings").select("enabled, leads_per_day, window_days, last_run_at, last_result").eq("user_id", uid).maybeSingle(),
      ]);
      return { uid, plan: plan.data, settings: settings.data };
    },
  });

  const refresh = () => qc.invalidateQueries({ queryKey: ["signal-finder"] });

  const buildPlan = async (rebuild: boolean) => {
    setBusy("plan");
    const { error } = await supabase.functions.invoke("find-signal-leads", { body: { action: "plan", rebuild } });
    setBusy(null);
    if (error) toast.error(await edgeErrorMessage(error, "Could not work out your signals"));
    refresh();
  };

  const runNow = async () => {
    setBusy("run");
    const { data: res, error } = await supabase.functions.invoke("find-signal-leads", { body: {} });
    setBusy(null);
    if (error) {
      toast.error(await edgeErrorMessage(error, "The scan did not finish"));
    } else if (res?.message) {
      toast(res.message);
    } else {
      toast.success(`Checked ${res?.checked ?? 0} companies, saved ${res?.saved ?? 0} leads.`);
    }
    refresh();
  };

  const saveSettings = async (patch: Record<string, unknown>) => {
    if (!data?.uid) return;
    const { error } = data.settings
      ? await db.from("signal_finder_settings").update({ ...patch, updated_at: new Date().toISOString() }).eq("user_id", data.uid)
      : await db.from("signal_finder_settings").insert({ user_id: data.uid, ...patch });
    if (error) toast.error("Could not save that setting.");
    refresh();
  };

  const plan: Plan | null = data?.plan?.status === "ready" ? data.plan.plan : null;
  const settings = data?.settings;
  const last = settings?.last_result as { saved?: number; checked?: number; message?: string } | null | undefined;

  return (
    <Panel>
      <PanelHeader
        title="Signal leads"
        meta="One credit per saved lead"
        actions={
          plan ? (
            <Button size="sm" variant="outline" onClick={runNow} disabled={busy !== null}>
              {busy === "run" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Radar className="mr-1.5 h-3.5 w-3.5" />}
              Run now
            </Button>
          ) : null
        }
      />
      <PanelBody className="space-y-3">
        <p className="text-[0.8125rem] text-muted-foreground">
          Finds companies whose job posts from the last two weeks show they need what you sell, then the person who would buy it, with a verified email. Checks and lookups that save nothing are free.
        </p>

        {isLoading ? null : !data?.plan || data.plan.status === "needs_offer" ? (
          <div className="space-y-2">
            <p className="text-[0.8125rem]">
              {data?.plan?.status === "needs_offer"
                ? "Outreign doesn't know what you sell yet. Add a value proposition to an ICP, or a business description in Settings, then work out your signals."
                : "Work out which signals to watch for from what you sell."}
            </p>
            <Button size="sm" onClick={() => buildPlan(false)} disabled={busy !== null}>
              {busy === "plan" && <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />}
              Work out my signals
            </Button>
          </div>
        ) : data.plan.status === "failed" ? (
          <div className="space-y-2">
            <p className="text-[0.8125rem] text-destructive">{data.plan.error}</p>
            <Button size="sm" onClick={() => buildPlan(true)} disabled={busy !== null}>Try again</Button>
          </div>
        ) : plan ? (
          <div className="space-y-3">
            <div className="space-y-1">
              <p className="text-[0.8125rem] font-medium">{plan.offer_summary}</p>
              {plan.why && <p className="text-[0.75rem] text-muted-foreground">{plan.why}</p>}
            </div>
            <div className="space-y-1">
              <Label className="text-[0.6875rem] text-muted-foreground">Job posts it watches for</Label>
              <div className="flex flex-wrap gap-1">{plan.hire_titles.map((t) => <Chip key={t}>{t}</Chip>)}</div>
            </div>
            <div className="space-y-1">
              <Label className="text-[0.6875rem] text-muted-foreground">Who it finds there</Label>
              <div className="flex flex-wrap gap-1">{plan.buyer_titles.map((t) => <Chip key={t}>{t}</Chip>)}</div>
            </div>
            <Button size="sm" variant="ghost" onClick={() => buildPlan(true)} disabled={busy !== null}>
              <RefreshCw className="mr-1.5 h-3.5 w-3.5" />Rebuild from my offer
            </Button>

            <div className="flex flex-wrap items-center gap-4 border-t pt-3">
              <label className="flex items-center gap-2 text-[0.8125rem]">
                <Switch checked={!!settings?.enabled} onCheckedChange={(v) => saveSettings({ enabled: v })} />
                Find signal leads every day
              </label>
              <label className="flex items-center gap-2 text-[0.8125rem]">
                Up to
                <Input
                  type="number"
                  min={1}
                  max={50}
                  className="h-8 w-16"
                  defaultValue={settings?.leads_per_day ?? 10}
                  onBlur={(e) => {
                    const n = Math.min(50, Math.max(1, Number(e.target.value) || 10));
                    if (n !== (settings?.leads_per_day ?? 10)) saveSettings({ leads_per_day: n });
                  }}
                />
                leads a day
              </label>
            </div>
            {settings?.last_run_at && (
              <p className="text-[0.6875rem] text-muted-foreground">
                Last scan {new Date(settings.last_run_at).toLocaleString()}: {last?.message ?? `checked ${last?.checked ?? 0} companies, saved ${last?.saved ?? 0} leads.`}
              </p>
            )}
          </div>
        ) : null}
      </PanelBody>
    </Panel>
  );
}
