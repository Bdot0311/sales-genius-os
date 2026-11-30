import { useState } from "react";
import { Link } from "react-router-dom";
import { Loader2 } from "lucide-react";
import { useBackgroundWork } from "@/hooks/use-background-work";
import { describeFailures } from "@/lib/draft-failures";
import { useAdmin } from "@/hooks/use-admin";
import { backgroundBarMessage } from "../../../supabase/functions/_shared/customer-facing";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";

/**
 * What is still running, wherever you have navigated to.
 *
 * It lives in the shell rather than on a page because that is the whole point:
 * start a batch on one screen, walk to another, and the work is still there.
 * A per-page indicator unmounts with the page and is how this got lost in the
 * first place.
 *
 * It renders nothing when nothing is open — a permanent status strip that
 * reads "idle" trains people to stop looking at it.
 *
 * Customers see the count and, when something is really stuck, how many
 * couldn't be drafted. The provider reasons stay with admins.
 */
export const BackgroundWorkBar = () => {
  const { jobs, summary, failures, failedCount, pausing, refresh } = useBackgroundWork();
  const { isAdmin, loading: adminLoading } = useAdmin();
  const [retrying, setRetrying] = useState(false);
  if (!summary || jobs.length === 0) return null;

  /*
   * One source, not two. The total used to be summed from the agent_jobs
   * counters while the breakdown beside it was built from the item rows, and
   * the worker only rewrites those counters at the end of a pass -- so
   * mid-run the bar read "4 failed" over seven counted causes.
   *
   * The job counters are still the trigger for fetching a breakdown at all,
   * so before the first fetch lands they are the only number there is.
   */
  const failed = failures.length > 0
    ? failedCount
    : jobs.reduce((n, j) => n + (j.failed ?? 0), 0);
  const admin = isAdmin && !adminLoading;
  const copy = backgroundBarMessage({
    summary,
    pausing,
    failed,
    admin,
    failureDetail: describeFailures(failures),
  });

  const retry = async () => {
    setRetrying(true);
    const { error } = await (supabase.rpc as unknown as (fn: string) => Promise<{ error: { message: string } | null }>)(
      "retry_failed_agent_drafts",
    );
    setRetrying(false);
    if (error) {
      toast.error("Couldn't retry those drafts. Try again from the agent.");
      return;
    }
    toast.success("Retrying the drafts that didn't go through.");
    await refresh();
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className="border-b border-border/60 bg-muted/30 px-4 sm:px-6 lg:px-8 py-2 text-sm flex items-center gap-2 flex-wrap"
    >
      <Loader2 className="h-3.5 w-3.5 animate-spin text-muted-foreground shrink-0" aria-hidden />
      <span className="text-muted-foreground">Still working — {summary}.</span>
      {copy.note && (
        <span className={copy.retry ? "text-destructive" : "text-muted-foreground"}>
          {copy.note}.
        </span>
      )}
      {copy.retry && (
        <button
          type="button"
          className="underline underline-offset-2 text-muted-foreground hover:text-foreground disabled:opacity-50"
          onClick={() => void retry()}
          disabled={retrying}
        >
          Retry
        </button>
      )}
      <Link
        to="/dashboard/agent/chat"
        className="underline underline-offset-2 text-muted-foreground hover:text-foreground"
      >
        Open the agent
      </Link>
    </div>
  );
};
