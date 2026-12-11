import { useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { Linkedin, Loader2, MessageCircle, Send, X } from "lucide-react";
import { format } from "date-fns";
import { toast } from "sonner";
import {
  CHANNEL_LABEL,
  hasWhatsAppConsent,
  leadReachableOn,
  maxLengthFor,
  type ManualSendKind,
} from "@/lib/channels";
import {
  useCancelChannelSend,
  useChannelConnections,
  useLeadChannelTimeline,
  useSendChannelMessage,
  useSetWhatsAppConsent,
} from "@/hooks/use-channels";

const SEND_LABEL: Record<ManualSendKind, string> = {
  linkedin_connect: "LinkedIn invite",
  linkedin_dm: "LinkedIn message",
  whatsapp_message: "WhatsApp message",
};

const ACTION_STATUS: Record<string, string> = {
  draft: "Draft",
  queued: "Queued",
  claimed: "Sending soon",
  sending: "Sending",
  failed: "Failed",
  skipped: "Skipped",
};

/**
 * A lead's WhatsApp and LinkedIn history inside the lead's own panel, with a
 * box to send one by hand. It uses the LinkedIn URL and phone number the lead
 * already has; nothing is looked up.
 */
export function LeadChannelTimeline({
  lead,
}: {
  lead: { id: string; contact_phone?: string | null; linkedin_url?: string | null };
}) {
  const { data: conns } = useChannelConnections();
  const { data, isLoading } = useLeadChannelTimeline(lead.id);
  const send = useSendChannelMessage();
  const cancel = useCancelChannelSend(lead.id);
  const consent = useSetWhatsAppConsent(lead.id);

  const active = (conns?.connections ?? []).filter((c) => c.status === "active");
  const hasWa = active.some((c) => c.channel === "whatsapp") && leadReachableOn("whatsapp", lead);
  const hasLi = active.some((c) => c.channel === "linkedin") && leadReachableOn("linkedin", lead);
  const kinds: ManualSendKind[] = [
    ...(hasLi ? (["linkedin_dm", "linkedin_connect"] as const) : []),
    ...(hasWa ? (["whatsapp_message"] as const) : []),
  ];

  const [kind, setKind] = useState<ManualSendKind | null>(null);
  const [body, setBody] = useState("");
  const currentKind = kind && kinds.includes(kind) ? kind : kinds[0] ?? null;
  const max = currentKind ? maxLengthFor(currentKind) : 0;

  const items = useMemo(() => {
    const msgs = (data?.messages ?? []).map((m) => ({
      id: m.id, at: m.occurred_at, channel: m.channel, out: m.direction === "outbound",
      text: m.kind === "connection_accepted" ? "Accepted your invite"
        : m.kind === "connection_request" ? `Invite${m.body_text ? `: ${m.body_text}` : " sent"}`
        : m.body_text || "(no text)",
      pending: null as null | { status: string; error: string | null; actionId: string },
    }));
    const pending = (data?.pending_actions ?? []).map((a) => ({
      id: `a:${a.id}`, at: a.run_after || new Date().toISOString(),
      channel: a.kind === "whatsapp_message" ? "whatsapp" as const : "linkedin" as const,
      out: true,
      text: a.kind === "linkedin_profile_view" ? "Profile view" : a.body_text || (a.kind === "linkedin_connect" ? "Invite without a note" : ""),
      pending: { status: a.status, error: a.error_message, actionId: a.id },
    }));
    return [...msgs, ...pending].sort((a, b) => (a.at < b.at ? -1 : 1));
  }, [data]);

  const waConsent = hasWhatsAppConsent(data?.identities ?? []);
  const showConsent = leadReachableOn("whatsapp", lead);

  const submit = async () => {
    if (!currentKind) return;
    const text = body.trim();
    try {
      await send.mutateAsync({
        lead_id: lead.id,
        kind: currentKind,
        body: text,
        idempotency_key: `${lead.id}:${currentKind}:${Date.now()}`,
      });
      setBody("");
      toast.success("Queued. It goes out at the account's next send slot.");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Couldn't queue that message");
    }
  };

  return (
    <div className="space-y-3">
      <h3 className="flex items-center gap-2 font-semibold">
        <MessageCircle className="h-4 w-4" /> WhatsApp and LinkedIn
      </h3>

      {showConsent ? (
        <label className="flex items-center justify-between gap-3 rounded-md border border-border/50 px-3 py-2 text-xs">
          <span className="text-muted-foreground">
            WhatsApp consent{waConsent ? " recorded" : ""}. Sequences only send WhatsApp steps to leads with consent; replies from the Inbox are always allowed.
          </span>
          <Switch
            checked={waConsent}
            disabled={consent.isPending}
            onCheckedChange={(v) =>
              consent.mutate({ consent: v }, {
                onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't save consent"),
              })
            }
          />
        </label>
      ) : null}

      {isLoading ? (
        <Skeleton className="h-16 w-full" />
      ) : items.length === 0 ? (
        <p className="text-xs text-muted-foreground">No WhatsApp or LinkedIn messages with this lead yet.</p>
      ) : (
        <ol className="space-y-2">
          {items.map((it) => (
            <li key={it.id} className={`rounded-md border border-border/40 px-3 py-2 text-sm ${it.out ? "bg-muted/20" : ""}`}>
              <div className="flex items-center gap-2 text-[0.6875rem] text-muted-foreground">
                {it.channel === "linkedin" ? <Linkedin className="h-3 w-3" /> : <MessageCircle className="h-3 w-3" />}
                <span>{it.out ? "You" : "Lead"} · {CHANNEL_LABEL[it.channel]}</span>
                <span className="tabular-nums">{format(new Date(it.at), "MMM d, h:mm a")}</span>
                {it.pending ? (
                  <span className={it.pending.status === "failed" ? "text-destructive" : ""}>
                    {ACTION_STATUS[it.pending.status] ?? it.pending.status}
                  </span>
                ) : null}
                {it.pending && ["queued", "draft"].includes(it.pending.status) ? (
                  <button
                    className="ml-auto inline-flex items-center gap-1 hover:text-foreground"
                    disabled={cancel.isPending}
                    onClick={() => cancel.mutate(it.pending!.actionId, {
                      onSuccess: () => toast.success("Cancelled"),
                      onError: (e) => toast.error(e instanceof Error ? e.message : "Couldn't cancel"),
                    })}
                  >
                    <X className="h-3 w-3" /> Cancel
                  </button>
                ) : null}
              </div>
              {it.text ? <p className="mt-1 whitespace-pre-wrap">{it.text}</p> : null}
              {it.pending?.error ? <p className="mt-1 text-xs text-destructive">{it.pending.error}</p> : null}
            </li>
          ))}
        </ol>
      )}

      {currentKind ? (
        <div className="space-y-2">
          <div className="flex items-center gap-2">
            <Select value={currentKind} onValueChange={(v) => setKind(v as ManualSendKind)}>
              <SelectTrigger className="h-8 w-48 text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                {kinds.map((k) => <SelectItem key={k} value={k} className="text-xs">{SEND_LABEL[k]}</SelectItem>)}
              </SelectContent>
            </Select>
            <span className={`ml-auto text-[0.6875rem] tabular-nums ${body.length > max ? "text-destructive" : "text-muted-foreground"}`}>
              {body.length}/{max}
            </span>
          </div>
          <Textarea
            value={body}
            onChange={(e) => setBody(e.target.value)}
            placeholder={currentKind === "linkedin_connect" ? "Invite note (optional)" : "Write a message"}
            className="min-h-[72px] text-sm"
          />
          <div className="flex justify-end">
            <Button
              size="sm"
              onClick={submit}
              disabled={send.isPending || body.length > max || (currentKind !== "linkedin_connect" && !body.trim())}
            >
              {send.isPending ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-1.5 h-3.5 w-3.5" />}
              Send
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-xs text-muted-foreground">
          To message this lead here, connect a WhatsApp or LinkedIn account on Deliverability. WhatsApp needs the lead's phone number and LinkedIn their profile URL.
        </p>
      )}
    </div>
  );
}
