import { useState } from "react";
import { BrandLogo } from "@/components/integrations/BrandLogo";
import { Link } from "react-router-dom";
import { EmptyState, Panel, PanelHeader } from "@/components/dashboard/Panel";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { Linkedin, MessageCircle, Pause, Play, Plus, Settings2, Unplug } from "lucide-react";
import { toast } from "sonner";
import { format } from "date-fns";
import {
  CHANNEL_LABEL,
  isCloudApi,
  STATUS_LABEL,
  statusTone,
  usageToday,
  type Channel,
  type ChannelConnection,
} from "@/lib/channels";
import { useChannelConnectionAction, useChannelConnections } from "@/hooks/use-channels";
import { ConnectChannelDialog } from "./ConnectChannelDialog";
import { CloudApiSettingsDialog } from "./CloudApiSettingsDialog";

const TONE_CLASS = {
  good: "border-green-500/40 text-green-500",
  wait: "border-sky-500/40 text-sky-500",
  warn: "border-yellow-500/40 text-yellow-500",
  bad: "border-destructive/40 text-destructive",
} as const;

const KIND_LABEL: Record<string, string> = {
  linkedin_connect: "invites",
  linkedin_dm: "messages",
  linkedin_profile_view: "profile views",
  whatsapp_message: "messages",
};

/**
 * WhatsApp and LinkedIn accounts.
 *
 * "manage" (Integrations) is where accounts are connected, reconnected,
 * paused and disconnected. "monitor" (Deliverability) only shows whether each
 * account can send and today's sends against its limits, with a link to
 * Integrations: connecting an account is an integration, not a deliverability
 * setting.
 */
export function ChannelAccountsPanel({ mode = "manage" }: { mode?: "manage" | "monitor" } = {}) {
  const monitor = mode === "monitor";
  const { data, isLoading, error } = useChannelConnections();
  const act = useChannelConnectionAction();
  const [connecting, setConnecting] = useState<Channel | null>(null);
  const today = new Date().toISOString().slice(0, 10);

  const run = async (input: Parameters<typeof act.mutateAsync>[0], done: string) => {
    try {
      await act.mutateAsync(input);
      toast.success(done);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't go through");
    }
  };

  if (isLoading) return <Skeleton className="h-32 w-full" />;
  if (error || !data) {
    return (
      <EmptyState
        title="Couldn't load WhatsApp and LinkedIn accounts"
        body={error instanceof Error ? error.message : "Try again in a moment."}
      />
    );
  }

  const rows = data.connections;
  const header = (channel: Channel) => {
    const l = data.limits[channel];
    return `${l.used} of ${l.limit}`;
  };

  return (
    <Panel>
      <PanelHeader
        title="WhatsApp and LinkedIn"
        meta={`WhatsApp ${header("whatsapp")} · LinkedIn ${header("linkedin")}`}
        actions={monitor ? (
          <Button asChild size="sm" variant="outline">
            <Link to="/integrations#channels">Manage in Integrations</Link>
          </Button>
        ) : (
          <div className="flex gap-2">
            <Button size="sm" variant="outline" onClick={() => setConnecting("whatsapp")}>
              <MessageCircle className="mr-1.5 h-3.5 w-3.5" /> WhatsApp
            </Button>
            <Button size="sm" variant="outline" onClick={() => setConnecting("linkedin")}>
              <Linkedin className="mr-1.5 h-3.5 w-3.5" /> LinkedIn
            </Button>
          </div>
        )}
      />
      {rows.length === 0 ? (
        <p className="px-4 py-6 text-center text-xs text-muted-foreground sm:px-5">
          {monitor
            ? "No accounts yet. Connect WhatsApp or LinkedIn in Integrations and their sends show here."
            : "No accounts yet. Connect one to add WhatsApp or LinkedIn steps to your sequences and reply from the Inbox."}
        </p>
      ) : (
        <div>
          {rows.map((c) => (
            <AccountRow
              key={c.id}
              conn={c}
              today={today}
              busy={act.isPending}
              readOnly={monitor}
              onPause={() => run({ action: "pause", connection_id: c.id }, "Paused")}
              onResume={() => run({ action: "resume", connection_id: c.id }, "Resumed")}
              onDisconnect={() => {
                if (!window.confirm(`Disconnect ${c.display_name || CHANNEL_LABEL[c.channel]}? Its queued sends are cancelled.`)) return;
                run({ action: "disconnect", connection_id: c.id }, "Disconnected");
              }}
              onReconnect={() => setConnecting(c.channel)}
            />
          ))}
        </div>
      )}
      {!monitor && connecting ? (
        <ConnectChannelDialog
          channel={connecting}
          open={!!connecting}
          onOpenChange={(o) => { if (!o) setConnecting(null); }}
        />
      ) : null}
    </Panel>
  );
}

/**
 * One channel's accounts, listed under its row on Integrations (the way
 * Google lists its mailboxes). Shown only once an account exists: until
 * then WhatsApp and LinkedIn are ordinary rows in the Available list.
 */
export function ChannelAccountList({
  connections,
  onReconnect,
}: {
  connections: ChannelConnection[];
  onReconnect: (channel: Channel) => void;
}) {
  const act = useChannelConnectionAction();
  const [settingsFor, setSettingsFor] = useState<ChannelConnection | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  const run = async (input: Parameters<typeof act.mutateAsync>[0], done: string) => {
    try {
      await act.mutateAsync(input);
      toast.success(done);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "That didn't go through");
    }
  };
  if (connections.length === 0) return null;
  return (
    <div className="mt-2 rounded-md border border-border/30">
      {settingsFor ? (
        <CloudApiSettingsDialog conn={settingsFor} open onOpenChange={(o) => { if (!o) setSettingsFor(null); }} />
      ) : null}
      {connections.map((c) => (
        <AccountRow
          key={c.id}
          conn={c}
          today={today}
          busy={act.isPending}
          onPause={() => run({ action: "pause", connection_id: c.id }, "Paused")}
          onResume={() => run({ action: "resume", connection_id: c.id }, "Resumed")}
          onDisconnect={() => {
            if (!window.confirm(`Disconnect ${c.display_name || CHANNEL_LABEL[c.channel]}? Its queued sends are cancelled.`)) return;
            run({ action: "disconnect", connection_id: c.id }, "Disconnected");
          }}
          onReconnect={() => (isCloudApi(c) ? setSettingsFor(c) : onReconnect(c.channel))}
          onSettings={isCloudApi(c) ? () => setSettingsFor(c) : undefined}
        />
      ))}
    </div>
  );
}

function AccountRow({
  conn, today, busy, readOnly, onPause, onResume, onDisconnect, onReconnect, onSettings,
}: {
  conn: ChannelConnection;
  today: string;
  busy: boolean;
  readOnly?: boolean;
  onPause: () => void;
  onResume: () => void;
  onDisconnect: () => void;
  onReconnect: () => void;
  onSettings?: () => void;
}) {
  const tone = statusTone(conn.status);
  const kinds = conn.channel === "linkedin"
    ? ["linkedin_connect", "linkedin_dm", "linkedin_profile_view"]
    : ["whatsapp_message"];
  const usage = kinds
    .map((k) => ({ k, ...usageToday(conn, k, today) }))
    .filter((u) => u.limit !== null || u.used > 0)
    .map((u) => `${u.used}${u.limit !== null ? `/${u.limit}` : ""} ${KIND_LABEL[u.k] ?? u.k}`)
    .join(" · ");

  return (
    <div className="flex flex-wrap items-center gap-3 border-b border-border/30 px-4 py-3 last:border-b-0 sm:px-5">
      <BrandLogo id={conn.channel} className="h-6 w-6" markClassName="h-3.5 w-3.5" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-[0.8125rem] font-medium">
          {conn.display_name || conn.external_account_id || CHANNEL_LABEL[conn.channel]}
        </p>
        <p className="truncate text-[0.6875rem] text-muted-foreground">
          {usage ? `Today: ${usage}` : CHANNEL_LABEL[conn.channel]}
          {isCloudApi(conn) ? " · Business API" : ""}
          {conn.warmup_started_at ? ` · Warming up since ${format(new Date(conn.warmup_started_at), "MMM d")}` : ""}
          {conn.status_detail && tone !== "good" ? ` · ${conn.status_detail}` : ""}
        </p>
      </div>
      <span className={`rounded-full border px-2 py-0.5 text-[0.625rem] ${TONE_CLASS[tone]}`}>
        {STATUS_LABEL[conn.status]}
      </span>
      {readOnly ? null : <div className="flex gap-1">
        {conn.status === "active" ? (
          <Button size="sm" variant="ghost" className="h-7 px-2" disabled={busy} onClick={onPause} title="Pause">
            <Pause className="h-3.5 w-3.5" />
          </Button>
        ) : conn.status === "paused" ? (
          <Button size="sm" variant="ghost" className="h-7 px-2" disabled={busy} onClick={onResume} title="Resume">
            <Play className="h-3.5 w-3.5" />
          </Button>
        ) : ["logged_out", "error", "restricted"].includes(conn.status) ? (
          <Button size="sm" variant="ghost" className="h-7 px-2 text-xs" disabled={busy} onClick={onReconnect}>
            <Plus className="mr-1 h-3.5 w-3.5" /> Reconnect
          </Button>
        ) : null}
        {onSettings ? (
          <Button size="sm" variant="ghost" className="h-7 px-2 text-muted-foreground" onClick={onSettings} title="Business API settings">
            <Settings2 className="h-3.5 w-3.5" />
          </Button>
        ) : null}
        <Button size="sm" variant="ghost" className="h-7 px-2 text-muted-foreground" disabled={busy} onClick={onDisconnect} title="Disconnect">
          <Unplug className="h-3.5 w-3.5" />
        </Button>
      </div>}
    </div>
  );
}
