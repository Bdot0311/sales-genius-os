import { useEffect, useState } from "react";
import { format } from "date-fns";
import { Loader2, LogOut, ShieldAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  endSupportSession,
  readSupportSession,
  type SupportSessionStash,
} from "@/lib/support-session";

/**
 * Shown on every page while an admin is signed in as a customer, so it is
 * never unclear whose account this is, with the one way back to admin.
 * Ends the visit by itself once the customer's grant runs out.
 */
export function SupportSessionBanner() {
  const [stash, setStash] = useState<SupportSessionStash | null>(() => readSupportSession());
  const [leaving, setLeaving] = useState(false);

  useEffect(() => {
    const onStorage = () => setStash(readSupportSession());
    window.addEventListener("storage", onStorage);
    return () => window.removeEventListener("storage", onStorage);
  }, []);

  useEffect(() => {
    if (!stash?.expiresAt) return;
    const ms = Date.parse(stash.expiresAt) - Date.now();
    if (!Number.isFinite(ms)) return;
    if (ms <= 0) {
      void endSupportSession();
      return;
    }
    // setTimeout caps at ~24.8 days; grants last 14.
    const t = window.setTimeout(() => void endSupportSession(), ms);
    return () => window.clearTimeout(t);
  }, [stash?.expiresAt]);

  if (!stash) return null;

  const leave = async () => {
    setLeaving(true);
    await endSupportSession();
  };

  return (
    <div
      role="status"
      className="fixed inset-x-0 top-0 z-[100] flex items-center justify-center gap-3 bg-amber-500 px-3 py-1.5 text-xs font-medium text-black shadow"
    >
      <ShieldAlert className="h-3.5 w-3.5 shrink-0" />
      <span className="truncate">
        You're signed in as {stash.customerLabel} with their support access
        {stash.expiresAt ? ` (until ${format(new Date(stash.expiresAt), "MMM d, p")})` : ""}.
        Anything you do here happens in their account.
      </span>
      <Button
        size="sm"
        variant="secondary"
        className="h-6 gap-1 px-2 text-xs"
        disabled={leaving}
        onClick={leave}
      >
        {leaving ? <Loader2 className="h-3 w-3 animate-spin" /> : <LogOut className="h-3 w-3" />}
        Back to admin
      </Button>
    </div>
  );
}
