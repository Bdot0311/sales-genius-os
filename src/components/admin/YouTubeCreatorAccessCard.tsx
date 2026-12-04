import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { edgeErrorMessage } from "@/lib/edge-error";
import { Panel, PanelBody, PanelDescription, PanelHeader, PanelTitle } from "@/components/dashboard/Panel";

/** The youtube-creators function did not answer: it has not been deployed. */
const NOT_DEPLOYED =
  "The youtube-creators function isn't deployed yet. Ask Lovable to deploy the youtube-creators edge function, then reload this page.";

interface GrantRow {
  user_id: string;
  enabled: boolean;
  note: string | null;
}

/**
 * Per-workspace grant for YouTube creator search, like the agent missions
 * and visitor cards beside it. Reads and writes go through the
 * youtube-creators function, which checks the caller is an admin, because
 * the grant table is not in the generated client types until it is published.
 */
export function YouTubeCreatorAccessCard() {
  const [email, setEmail] = useState("");
  const [rows, setRows] = useState<GrantRow[]>([]);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [available, setAvailable] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const call = async (body: Record<string, unknown>) => {
    const { data, error } = await supabase.functions.invoke("youtube-creators", { body });
    const bodyError = (data as { error?: string } | null)?.error;
    if (error || bodyError) {
      // The function answering with its own reason is a different problem
      // from the function not answering at all, and the two need different
      // fixes, so they must not share a sentence.
      return { error: bodyError ?? (await edgeErrorMessage(error, NOT_DEPLOYED)) };
    }
    return { data: data as { grants?: GrantRow[]; configured?: boolean } };
  };

  const apply = (result: Awaited<ReturnType<typeof call>>) => {
    if ("error" in result) {
      setAvailable(false);
      setMessage(result.error ?? null);
      return false;
    }
    setAvailable(true);
    setRows(result.data.grants ?? []);
    setConfigured(result.data.configured === true);
    return true;
  };

  const load = async () => {
    if (apply(await call({ action: "admin_list" }))) setMessage(null);
  };

  useEffect(() => {
    void load();
  }, []);

  const set = async (target: string, enabled: boolean) => {
    setSaving(true);
    setMessage(null);
    const ok = apply(await call({ action: "admin_set", email: target.trim().toLowerCase(), enabled }));
    if (ok && enabled) setMessage(`Granted ${target.trim().toLowerCase()}.`);
    if (ok) setEmail("");
    setSaving(false);
  };

  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>YouTube creator search access</PanelTitle>
        <PanelDescription>
          Off for every workspace until you grant one. Granted workspaces get a Creators tab on Leads, which searches YouTube with your API key.
        </PanelDescription>
      </PanelHeader>
      <PanelBody className="space-y-4">
        {configured === false ? (
          <p className="text-sm text-muted-foreground">
            The YOUTUBE_API_KEY secret is not set, so a granted workspace sees the tab but cannot search yet.
          </p>
        ) : null}
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            placeholder="workspace email"
            aria-label="Workspace email"
            disabled={!available || saving}
          />
          <Button onClick={() => void set(email, true)} disabled={!available || saving || !email.trim()}>Grant access</Button>
        </div>
        {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
        {!available ? null : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No workspace has been granted.</p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((row) => (
              <li key={row.user_id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 truncate text-sm">{row.note || row.user_id}</span>
                <Switch
                  disabled={saving || !row.note}
                  checked={row.enabled}
                  onCheckedChange={(checked) => row.note && void set(row.note, checked)}
                  aria-label={`Toggle ${row.note || row.user_id}`}
                />
              </li>
            ))}
          </ul>
        )}
      </PanelBody>
    </Panel>
  );
}
