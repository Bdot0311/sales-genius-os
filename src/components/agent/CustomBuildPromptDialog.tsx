import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { Loader2, Wand2 } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { agentToolLabel } from "@/components/agent/AgentRoles";

/** What build-agent returns as `config`, as far as an existing agent uses it. */
export interface CustomBuildDraft {
  agent_name?: string;
  role?: string;
  tone?: string;
  persona?: string;
  company_context?: string;
  value_props?: string[];
  role_instructions?: string;
  allowed_tools?: string[] | null;
  prospecting_job_title?: string;
  prospecting_industry?: string;
  prospecting_country?: string;
  prospecting_company_size?: string;
  daily_lead_target?: number;
  max_daily_new_emails?: number;
}

interface Props {
  open: boolean;
  agentName?: string | null;
  /** Applies the draft to the form. Nothing is saved until the user presses Save. */
  onApply: (draft: CustomBuildDraft) => void;
  /** Switch to Custom build and tick the boxes by hand. */
  onSkip: () => void;
  /** Close without switching: the role stays what it was. */
  onCancel: () => void;
}

/**
 * The same describe-it step as building a new agent, shown when an existing
 * agent is switched from a preset role to Custom build.
 */
export function CustomBuildPromptDialog({ open, agentName, onApply, onSkip, onCancel }: Props) {
  const [description, setDescription] = useState("");
  const [building, setBuilding] = useState(false);
  const [draft, setDraft] = useState<CustomBuildDraft | null>(null);
  const [planStripped, setPlanStripped] = useState<string[]>([]);

  useEffect(() => {
    if (!open) return;
    setDescription("");
    setDraft(null);
    setPlanStripped([]);
  }, [open]);

  const handleBuild = async () => {
    if (description.trim().length < 10) {
      toast.error("Describe the agent in a sentence or two first.");
      return;
    }
    setBuilding(true);
    setDraft(null);
    setPlanStripped([]);
    try {
      const { data, error } = await supabase.functions.invoke("build-agent", {
        body: { description: description.trim(), force_custom: true },
      });
      if (error) throw error;
      if (!data?.success || !data?.config) throw new Error(data?.error || "Could not build the agent");
      setDraft(data.config as CustomBuildDraft);
      setPlanStripped(Array.isArray(data.removed_by_plan) ? data.removed_by_plan : []);
    } catch (err) {
      toast.error(`Build failed: ${err instanceof Error ? err.message : "Unknown error"}`);
    } finally {
      setBuilding(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(o) => !o && onCancel()}>
      <DialogContent className="max-h-[85vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Make {agentName?.trim() || "this agent"} a custom build</DialogTitle>
          <DialogDescription>
            Describe what it should do and we'll pick its actions for you, the same as
            building a new agent. You can still change any box afterwards.
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-1.5">
          <Label htmlFor="custom-build-description">Describe the agent you want</Label>
          <Textarea
            id="custom-build-description"
            rows={5}
            placeholder="e.g. A research agent for UK fintech ops leaders. It should source and enrich leads and write drafts for me to review, but never send or schedule anything itself."
            value={description}
            onChange={(e) => setDescription(e.target.value)}
          />
          <p className="text-[11px] text-muted-foreground">
            Say what it should do and what it must never do. The boundaries become real
            limits on its tools.
          </p>
        </div>

        <Button variant="secondary" className="gap-2 w-full" onClick={handleBuild} disabled={building}>
          {building ? <Loader2 className="w-4 h-4 animate-spin" /> : <Wand2 className="w-4 h-4" />}
          {building ? "Building…" : "Build it"}
        </Button>

        {draft && (
          <div className="rounded-lg border border-border/60 bg-card/40 p-3 space-y-2">
            {draft.persona && <p className="text-xs text-muted-foreground">{draft.persona}</p>}
            {draft.role_instructions && (
              <p className="text-xs text-muted-foreground">
                <span className="text-foreground">Boundaries: </span>
                {draft.role_instructions}
              </p>
            )}
            {Array.isArray(draft.allowed_tools) && draft.allowed_tools.length > 0 && (
              <div className="flex flex-wrap gap-1 pt-1">
                {draft.allowed_tools.map((tool) => (
                  <Badge key={tool} variant="outline" className="text-[10px]">
                    {agentToolLabel(tool)}
                  </Badge>
                ))}
              </div>
            )}
            {planStripped.length > 0 && (
              <p className="text-[11px] text-amber-400">
                Your plan does not include {planStripped.map((t) => agentToolLabel(t)).join(", ")}, so
                those actions were left out.{" "}
                <Link to="/pricing" className="underline">
                  Upgrade to unlock
                </Link>
              </p>
            )}
            <p className="text-[11px] text-muted-foreground">
              This fills in the form below. It's saved when you press Save.
            </p>
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          <Button variant="ghost" onClick={onSkip}>
            Tick them myself
          </Button>
          <Button onClick={() => draft && onApply(draft)} disabled={!draft}>
            Use this build
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
