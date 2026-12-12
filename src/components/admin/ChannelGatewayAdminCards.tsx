import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { edgeErrorMessage } from "@/lib/edge-error";
import { Panel, PanelBody, PanelDescription, PanelHeader, PanelTitle } from "@/components/dashboard/Panel";

const NOT_DEPLOYED =
  "The channel-admin function isn't deployed yet. Publish in Lovable, then reload this page.";

interface PoolRow {
  user_id: string;
  pool: string;
  note: string | null;
  accounts: number;
}

interface KeyStatus {
  current_version: number;
  previous_version: number | null;
  current: number;
  rewrappable: number;
  unreadable: number;
}

type Result<T> = { data: T } | { error: string };

async function call<T>(body: Record<string, unknown>): Promise<Result<T>> {
  const { data, error } = await supabase.functions.invoke("channel-admin", { body });
  const bodyError = (data as { error?: string } | null)?.error;
  if (error || bodyError) return { error: bodyError ?? (await edgeErrorMessage(error, NOT_DEPLOYED)) };
  return { data: data as T };
}

/**
 * Dedicated gateway access: private, per workspace, like the Visitors and
 * Missions access cards. Off for every workspace until an admin grants it.
 * A granted workspace's WhatsApp and LinkedIn accounts run only on a gateway
 * started with WORKER_POOL set to its pool name. Turning it off puts them back
 * on the shared gateway. Goes through channel-admin, which checks the caller
 * is an admin.
 */
export function DedicatedGatewayAccessCard() {
  const [rows, setRows] = useState<PoolRow[]>([]);
  const [email, setEmail] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const [available, setAvailable] = useState(false);
  const [saving, setSaving] = useState(false);

  const apply = (r: Result<{ pools: PoolRow[] }>) => {
    if ("error" in r) {
      setAvailable(false);
      setMessage(r.error);
      return false;
    }
    setAvailable(true);
    setRows(r.data.pools ?? []);
    return true;
  };

  useEffect(() => {
    void (async () => {
      if (apply(await call<{ pools: PoolRow[] }>({ action: "pools_list" }))) setMessage(null);
    })();
  }, []);

  const grant = async (target: string) => {
    setSaving(true);
    setMessage(null);
    const t = target.trim().toLowerCase();
    // No pool name: the function names it dedicated-<owner id>.
    if (apply(await call<{ pools: PoolRow[] }>({ action: "pool_set", email: t }))) {
      setMessage(`Granted ${t}. Start a gateway on Railway with WORKER_POOL set to its pool name, or its accounts stop sending until one runs.`);
      setEmail("");
    }
    setSaving(false);
  };

  const revoke = async (target: string) => {
    setSaving(true);
    setMessage(null);
    if (apply(await call<{ pools: PoolRow[] }>({ action: "pool_set", email: target, pool: null }))) {
      setMessage(`${target} is back on its plan's gateway: agency for Agency, shared for the rest.`);
    }
    setSaving(false);
  };

  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>Dedicated gateway access</PanelTitle>
        <PanelDescription>
          Agency workspaces run on the agency gateway automatically. Grant any other workspace here to give it a gateway of its own, apart from everyone else's.
        </PanelDescription>
      </PanelHeader>
      <PanelBody className="space-y-4">
        <div className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="workspace email"
            aria-label="Workspace email"
            disabled={!available || saving}
          />
          <Button onClick={() => void grant(email)} disabled={!available || saving || !email.trim()}>Grant access</Button>
        </div>
        {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
        {!available ? null : rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">No workspace has its own gateway. Agency workspaces still use the agency gateway.</p>
        ) : (
          <ul className="divide-y divide-border">
            {rows.map((row) => (
              <li key={row.user_id} className="flex items-center justify-between gap-3 py-2">
                <span className="min-w-0 truncate text-sm">
                  {row.note || row.user_id} · <span className="font-mono">{row.pool}</span> · {row.accounts} account{row.accounts === 1 ? "" : "s"}
                </span>
                <Switch
                  checked
                  disabled={saving || !row.note}
                  onCheckedChange={(checked) => !checked && row.note && void revoke(row.note)}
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

/**
 * Re-lock saved WhatsApp and LinkedIn sessions after rotating the channel
 * encryption key. channel-admin never returns a key.
 */
export function ChannelKeyRotationCard() {
  const [keys, setKeys] = useState<KeyStatus | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      const r = await call<KeyStatus>({ action: "keys_status" });
      if (!("error" in r)) setKeys(r.data);
    })();
  }, []);

  const rotate = async () => {
    setBusy(true);
    setMessage(null);
    const r = await call<KeyStatus & { rewrapped: number; skipped: number }>({ action: "keys_rotate" });
    if ("error" in r) setMessage(r.error);
    else {
      setKeys(r.data);
      setMessage(`Re-locked ${r.data.rewrapped} saved item${r.data.rewrapped === 1 ? "" : "s"} with key version ${r.data.current_version}.${r.data.skipped ? ` ${r.data.skipped} changed while running; press again.` : ""}`);
    }
    setBusy(false);
  };

  return (
    <Panel>
      <PanelHeader>
        <PanelTitle>Channel encryption key</PanelTitle>
        <PanelDescription>
          After you swap in a new key, re-lock saved WhatsApp and LinkedIn sessions and proxies with it.
        </PanelDescription>
      </PanelHeader>
      <PanelBody className="space-y-3">
        {keys ? (
          <p className="text-sm text-muted-foreground">
            Key version {keys.current_version}: {keys.current} saved item{keys.current === 1 ? "" : "s"} locked with it.
            {keys.rewrappable ? ` ${keys.rewrappable} still on version ${keys.previous_version}.` : ""}
            {keys.unreadable ? ` ${keys.unreadable} on a version no configured key opens.` : ""}
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">Key status isn't available yet.</p>
        )}
        <Button variant="outline" onClick={() => void rotate()} disabled={busy || !keys || keys.previous_version == null || keys.rewrappable === 0}>
          Re-lock with the current key
        </Button>
        {message ? <p className="text-sm text-muted-foreground">{message}</p> : null}
      </PanelBody>
    </Panel>
  );
}
