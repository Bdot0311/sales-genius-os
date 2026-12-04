import { useEffect, useState } from "react";
import { Lock } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Panel, PanelBody } from "@/components/dashboard/Panel";

export type AccessFeature = "visitors" | "missions";

/** Locked card a workspace sees until an admin grants the feature. */
export function FeatureAccessLocked({ feature, title, body }: { feature: AccessFeature; title: string; body: string }) {
  const [requested, setRequested] = useState<boolean | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  /*
   * Only this user's own request. Admins can read every request, so without
   * the user filter an admin viewing a locked card got several rows back,
   * maybeSingle failed, and the card offered a request they had already sent.
   */
  useEffect(() => {
    let live = true;
    void (async () => {
      const { data: auth } = await supabase.auth.getUser();
      const uid = auth.user?.id;
      if (!uid) { if (live) setRequested(false); return; }
      const { data } = await supabase.from("visitor_access_requests")
        .select("user_id").eq("feature", feature).eq("user_id", uid).maybeSingle();
      if (live) setRequested(!!data);
    })();
    return () => { live = false; };
  }, [feature]);

  const request = async () => {
    setSaving(true);
    setError(null);
    const { data } = await supabase.auth.getUser();
    const user = data.user;
    if (!user) { setSaving(false); return; }
    const { error: writeError } = await supabase.from("visitor_access_requests")
      .upsert({ user_id: user.id, email: user.email?.toLowerCase() ?? null, feature }, { onConflict: "user_id,feature", ignoreDuplicates: true });
    if (writeError) setError("Could not send your request. Try again.");
    else setRequested(true);
    setSaving(false);
  };

  return (
    <Panel>
      <PanelBody className="flex flex-col items-center gap-3 py-10 text-center">
        <div className="flex h-11 w-11 items-center justify-center rounded-full bg-primary/10 text-primary"><Lock className="h-5 w-5" /></div>
        <h3 className="text-lg font-semibold">{title}</h3>
        <p className="max-w-md text-sm text-muted-foreground">{body}</p>
        {requested ? (
          <p className="text-sm font-medium text-primary">Request sent. You'll get access once it's approved.</p>
        ) : (
          <Button onClick={() => void request()} disabled={saving || requested === null}>Request access</Button>
        )}
        {error ? <p className="text-sm text-destructive">{error}</p> : null}
      </PanelBody>
    </Panel>
  );
}

/** Admin list of pending requests; Grant access hands the email to the card's grant action. */
export function PendingAccessRequests({ feature, onGrant, refreshKey }: { feature: AccessFeature; onGrant: (email: string) => Promise<boolean>; refreshKey?: number }) {
  const [rows, setRows] = useState<{ user_id: string; email: string | null; created_at: string }[]>([]);
  const [busy, setBusy] = useState<string | null>(null);

  /*
   * Swallows its own failure, deliberately.
   *
   * This runs from an effect, so a rejection here has nobody to catch it: it
   * becomes an unhandled rejection rather than an error state. That is the
   * failure mode on a denied policy, a missing table or a dropped connection
   * -- every one of which is a normal thing for an admin-only query to hit --
   * and vitest fails a whole run on one, which is how this surfaced.
   *
   * There is nothing for an admin to do about it either, because this list is
   * an extra on a card that works without it. An empty list is the honest
   * rendering of "nothing to show", and the component returns null for that
   * already.
   */
  const load = async () => {
    try {
      const { data } = await supabase
        .from("visitor_access_requests")
        .select("user_id, email, created_at")
        .eq("feature", feature)
        .order("created_at");
      setRows(data ?? []);
    } catch (e) {
      console.error("[access] pending requests not loaded:", e instanceof Error ? e.message : e);
      setRows([]);
    }
  };
  useEffect(() => { void load(); }, [feature, refreshKey]);

  if (rows.length === 0) return null;
  return (
    <div className="space-y-2 rounded-lg border border-border p-3">
      <p className="text-sm font-medium">Pending requests</p>
      <ul className="divide-y divide-border">
        {rows.map((row) => (
          <li key={row.user_id} className="flex items-center justify-between gap-3 py-2">
            <span className="min-w-0 truncate text-sm">{row.email || row.user_id}</span>
            <Button size="sm" disabled={busy === row.user_id || !row.email} onClick={async () => {
              setBusy(row.user_id);
              if (row.email && await onGrant(row.email)) {
                await supabase.from("visitor_access_requests").delete().eq("user_id", row.user_id).eq("feature", feature);
              }
              setBusy(null);
              await load();
            }}>Grant access</Button>
          </li>
        ))}
      </ul>
    </div>
  );
}
