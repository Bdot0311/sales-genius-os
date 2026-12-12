import { useState } from "react";
import { Loader2, Send, Sparkles } from "lucide-react";
import { Panel, PanelBody, PanelHeader } from "@/components/dashboard/Panel";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { LeadMultiSelect, type SelectableLead } from "@/components/outreach/LeadMultiSelect";
import { useChannelConnections, useGenerateChannelMessage, useSendChannelMessage } from "@/hooks/use-channels";
import { useToast } from "@/hooks/use-toast";
import {
  COMPOSE_GOAL_LABEL,
  canSendDraft,
  composeKind,
  composeLimit,
  inBatches,
  type ComposeChannel,
  type ComposeDraft,
  type ComposeGoal,
  type LinkedInComposeKind,
} from "@/lib/channel-compose";

/**
 * LinkedIn and WhatsApp in Outreach Studio, for one lead or many: the same
 * leads as the email compose, a message written for each from their own
 * research, edited here, and queued on the connected account (channel-send),
 * which sends inside the account's hours and daily caps.
 */
export function ChannelComposer({
  channel,
  leads,
  selectedLeadIds,
  onChangeSelected,
}: {
  channel: ComposeChannel;
  leads: SelectableLead[];
  selectedLeadIds: string[];
  onChangeSelected: (ids: string[]) => void;
}) {
  const { toast } = useToast();
  const accounts = useChannelConnections();
  const generate = useGenerateChannelMessage();
  const send = useSendChannelMessage();
  const [linkedInKind, setLinkedInKind] = useState<LinkedInComposeKind>("linkedin_connect");
  const [goal, setGoal] = useState<ComposeGoal>("introduction");
  const [instruction, setInstruction] = useState("");
  const [drafts, setDrafts] = useState<Record<string, ComposeDraft>>({});
  const [busy, setBusy] = useState(false);

  const kind = composeKind(channel, linkedInKind);
  const limit = composeLimit(kind);
  const label = channel === "whatsapp" ? "WhatsApp" : "LinkedIn";
  const connected = (accounts.data?.connections ?? []).some((c) => c.channel === channel && c.status === "active");
  const nameOf = (id: string) => {
    const lead = leads.find((l) => l.id === id);
    return [lead?.contact_name, lead?.company_name].filter(Boolean).join(" · ") || "Lead";
  };
  const setDraft = (id: string, patch: Partial<ComposeDraft>) =>
    setDrafts((all) => ({ ...all, [id]: { text: "", state: "ready", ...all[id], ...patch } }));

  const writeAll = async () => {
    if (selectedLeadIds.length === 0) return;
    setBusy(true);
    for (const id of selectedLeadIds) setDraft(id, { state: "writing", note: undefined, actionId: undefined, key: crypto.randomUUID() });
    await inBatches(selectedLeadIds, 3, async (id) => {
      try {
        const result = await generate.mutateAsync({ lead_id: id, kind, goal, instruction: instruction.trim() || undefined });
        setDraft(id, result.quality_status === "clear"
          ? { text: result.message, state: "ready", note: undefined }
          : { text: result.message, state: "held", note: result.quality_findings[0] ?? "This message did not pass its checks. Edit it before sending." });
      } catch (e) {
        setDraft(id, { state: "failed", note: e instanceof Error ? e.message : "Couldn't write this one." });
      }
    });
    setBusy(false);
  };

  const sendOne = async (id: string) => {
    const draft = drafts[id];
    if (!canSendDraft(draft, kind)) return false;
    const key = draft.key ?? crypto.randomUUID();
    setDraft(id, { state: "sending", key });
    try {
      const result = await send.mutateAsync({
        lead_id: id,
        kind,
        body: draft.text.trim(),
        idempotency_key: `studio:${id}:${kind}:${key}`,
      });
      setDraft(id, { state: "queued", actionId: result.action?.id, note: "Queued. It sends inside your account's hours and daily limit." });
      return true;
    } catch (e) {
      setDraft(id, { state: "failed", note: e instanceof Error ? e.message : "Couldn't queue this one." });
      return false;
    }
  };

  const sendAll = async () => {
    const ids = selectedLeadIds.filter((id) => canSendDraft(drafts[id], kind));
    if (!ids.length) return;
    setBusy(true);
    let queued = 0;
    await inBatches(ids, 3, async (id) => { if (await sendOne(id)) queued += 1; });
    setBusy(false);
    toast({
      title: `${queued} of ${ids.length} ${label} ${ids.length === 1 ? "message" : "messages"} queued`,
      description: queued < ids.length ? "The ones that didn't go say why under them." : "They send inside your account's hours and daily limit.",
    });
  };

  const sendable = selectedLeadIds.filter((id) => canSendDraft(drafts[id], kind)).length;

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,22rem)_minmax(0,1fr)]">
      <Panel>
        <PanelHeader title={`${label} message`} />
        <PanelBody className="space-y-4">
          <div className="space-y-1.5">
            <Label className="text-[0.8125rem] font-medium">{selectedLeadIds.length > 1 ? "Leads" : "Lead"}</Label>
            <LeadMultiSelect leads={leads} value={selectedLeadIds} onChange={onChangeSelected} />
          </div>
          {channel === "linkedin" ? (
            <div className="space-y-1.5">
              <Label className="text-[0.8125rem] font-medium">Type</Label>
              <Select value={linkedInKind} onValueChange={(v) => setLinkedInKind(v as LinkedInComposeKind)}>
                <SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectItem value="linkedin_connect">Invite with a note (300 characters)</SelectItem>
                  <SelectItem value="linkedin_dm">Message to a connection</SelectItem>
                </SelectContent>
              </Select>
            </div>
          ) : null}
          <div className="space-y-1.5">
            <Label className="text-[0.8125rem] font-medium">Goal</Label>
            <Select value={goal} onValueChange={(v) => setGoal(v as ComposeGoal)}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                {(Object.keys(COMPOSE_GOAL_LABEL) as ComposeGoal[]).map((g) => (
                  <SelectItem key={g} value={g}>{COMPOSE_GOAL_LABEL[g]}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label className="text-[0.8125rem] font-medium">Anything to include (optional)</Label>
            <Textarea rows={3} value={instruction} onChange={(e) => setInstruction(e.target.value)} placeholder="e.g. mention the webinar next Thursday" />
          </div>
          <Button className="w-full" onClick={writeAll} disabled={busy || selectedLeadIds.length === 0}>
            {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <Sparkles className="mr-2 h-4 w-4" />}
            {selectedLeadIds.length > 1 ? `Write ${selectedLeadIds.length} messages` : "Write message"}
          </Button>
          {!connected && !accounts.isLoading ? (
            <p className="text-xs text-muted-foreground">
              No {label} account is connected yet. You can write messages now and send them once one is
              connected in Integrations.
            </p>
          ) : null}
        </PanelBody>
      </Panel>

      <Panel>
        <PanelHeader
          title={selectedLeadIds.length > 1 ? `Messages (${selectedLeadIds.length})` : "Message"}
          meta={sendable ? `${sendable} ready` : undefined}
        />
        <PanelBody className="space-y-4">
          {selectedLeadIds.length === 0 ? (
            <p className="text-sm text-muted-foreground">Pick one or more leads, then write a message for each.</p>
          ) : (
            selectedLeadIds.map((id) => {
              const draft = drafts[id];
              const length = draft?.text.trim().length ?? 0;
              return (
                <div key={id} className="space-y-2 rounded-md border border-border/50 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <p className="truncate text-[0.8125rem] font-medium">{nameOf(id)}</p>
                    <span className={`text-[11px] ${length > limit ? "text-destructive" : "text-muted-foreground"}`}>{length}/{limit}</span>
                  </div>
                  {draft?.state === "writing" ? (
                    <p className="flex items-center gap-2 text-xs text-muted-foreground"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Writing from their research…</p>
                  ) : (
                    <Textarea
                      rows={kind === "linkedin_connect" ? 3 : 5}
                      value={draft?.text ?? ""}
                      disabled={draft?.state === "sending" || draft?.state === "queued"}
                      onChange={(e) => setDraft(id, { text: e.target.value, state: draft?.state === "failed" || draft?.state === "held" ? "ready" : draft?.state ?? "ready" })}
                      placeholder={kind === "linkedin_connect" ? "Leave empty to send the invite without a note" : "Write a message, or press Write"}
                    />
                  )}
                  {draft?.note ? (
                    <p className={`text-xs ${draft.state === "failed" || draft.state === "held" ? "text-destructive" : "text-muted-foreground"}`}>{draft.note}</p>
                  ) : null}
                  <div className="flex justify-end">
                    <Button size="sm" variant="outline" onClick={() => void sendOne(id)} disabled={busy || !connected || !canSendDraft(draft ?? { text: "", state: "ready" }, kind)}>
                      {draft?.state === "sending" ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <Send className="mr-1.5 h-3.5 w-3.5" />}
                      {draft?.state === "queued" ? "Queued" : `Send on ${label}`}
                    </Button>
                  </div>
                </div>
              );
            })
          )}
          {selectedLeadIds.length > 1 ? (
            <Button className="w-full" onClick={sendAll} disabled={busy || !connected || sendable === 0}>
              <Send className="mr-2 h-4 w-4" /> Send {sendable} on {label}
            </Button>
          ) : null}
        </PanelBody>
      </Panel>
    </div>
  );
}
