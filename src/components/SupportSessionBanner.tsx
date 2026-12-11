import { useEffect, useRef, useState } from "react";
import { format } from "date-fns";
import { Loader2, LogOut, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { analytics as heycatch } from "@/lib/heycatch";
import { isPostHogEnabled, posthog } from "@/lib/posthog";
import {
  SUPPORT_MARKER_KEY,
  clearSupportMarker,
  endSupportSession,
  inspectSupportSession,
  noteSupportSession,
  readSupportMarker,
  readSupportSession,
  supabaseAuthStorageKey,
  writeSupportMarker,
  type SupportView,
} from "@/lib/support-session";

/**
 * On every tab that is holding a support sign-in. The customer session lives
 * in the shared browser storage, so a tab that never stashed the admin tokens
 * still has to say whose account this is. A dead grant ends the visit.
 */
export function SupportSessionBanner() {
  const [view, setView] = useState<SupportView | null>(null);
  const [leaving, setLeaving] = useState(false);
  const watching = useRef(false);

  useEffect(() => {
    let cancelled = false;
    // Load, tab focus, the interval, and storage can overlap. One check at a
    // time, so a burst makes one status call and ends the visit at most once.
    let inFlight = false;
    const run = async () => {
      if (inFlight) return;
      inFlight = true;
      try {
        const next = await inspectSupportSession();
        if (cancelled) return;
        if (next.persistMarker) writeSupportMarker(next.persistMarker);
        if (next.clearUnmatchedMarker) clearSupportMarker();
        watching.current = next.kind === "banner";
        noteSupportSession(next.kind === "banner");
        if (next.kind === "banner") {
          if (isPostHogEnabled) posthog.reset();
          heycatch.resetIdentity();
        }
        setView(next);
        if (next.kind === "end") await endSupportSession();
      } finally {
        inFlight = false;
      }
    };
    // Check on load even when this tab has no marker and no stash. The support
    // sign-in is the shared Supabase session. The stash stays in the tab that
    // started the visit, and the marker can already be gone: another tab clears
    // it as unmatched while still on the admin token (the marker is written
    // before setSession), and ending the visit clears the marker before sign-out.
    // A load in either case is holding the customer's session. Skipping this
    // status call leaves that session up with no banner, which is the bug #469 closed.
    void run();
    // Other tabs write localStorage constantly. A support check is due only
    // when the marker changes, the Supabase session changes, or storage is cleared.
    const onStorage = (event: StorageEvent) => {
      const key = event.key;
      if (key !== null && key !== SUPPORT_MARKER_KEY && key !== supabaseAuthStorageKey()) return;
      void run();
    };
    const onVisible = () => {
      if (document.visibilityState !== "visible") return;
      if (watching.current || readSupportMarker() || readSupportSession()) void run();
    };
    window.addEventListener("storage", onStorage);
    document.addEventListener("visibilitychange", onVisible);
    const timer = window.setInterval(() => {
      if (watching.current || readSupportMarker() || readSupportSession()) void run();
    }, 30_000);
    return () => {
      cancelled = true;
      window.removeEventListener("storage", onStorage);
      document.removeEventListener("visibilitychange", onVisible);
      window.clearInterval(timer);
    };
  }, []);

  if (!view || view.kind !== "banner") return null;

  const leave = async () => {
    setLeaving(true);
    await endSupportSession();
  };

  const until = view.expiresAt ? Date.parse(view.expiresAt) : NaN;

  return (
    <div
      role="status"
      className="fixed inset-x-0 bottom-0 z-[100] flex items-center justify-center gap-3 bg-amber-500 px-3 pt-2 pb-[calc(0.5rem+env(safe-area-inset-bottom))] text-xs font-medium text-black shadow sm:bottom-auto sm:top-0 sm:py-1.5"
    >
      <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
      <span className="min-w-0 line-clamp-2 sm:truncate">
        You're signed in as {view.label} with their support access
        {Number.isFinite(until) ? ` (until ${format(new Date(until), "MMM d, p")})` : ""}.
        Anything you do here happens in their account.
      </span>
      <Button
        size="sm"
        variant="secondary"
        className="h-7 shrink-0 gap-1 px-2 text-xs"
        disabled={leaving}
        onClick={leave}
      >
        {leaving ? <Loader2 className="h-3 w-3 animate-spin" /> : <LogOut className="h-3 w-3" />}
        Back to admin
      </Button>
    </div>
  );
}
