import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edge-error";
import {
  isSigningIn,
  type Channel,
  type ChannelConnectionsResponse,
  type ChannelMessage,
  type LeadChannelTimelineResponse,
  type ManualSendKind,
  type CloudWebhookInfo,
  type SignInMethod,
} from "@/lib/channels";

/**
 * Hooks for WhatsApp and LinkedIn. Every write goes through the channel-*
 * edge functions, which check the plan, the workspace and consent; the browser
 * only reads channel_messages directly (row security limits it to the
 * workspace), to mark messages read and to show them in the inbox.
 */

async function invoke<T>(fn: string, body: Record<string, unknown>, fallback: string): Promise<T> {
  const { data, error } = await supabase.functions.invoke(fn, { body });
  if (error) throw new Error(await edgeErrorMessage(error, fallback));
  const maybe = data as { error?: unknown } | null;
  if (maybe && typeof maybe.error === "string") throw new Error(maybe.error);
  return data as T;
}

export const CHANNEL_CONNECTIONS_KEY = ["channel-connections"] as const;

export function useChannelConnections(enabled = true) {
  return useQuery({
    queryKey: CHANNEL_CONNECTIONS_KEY,
    enabled,
    queryFn: () => invoke<ChannelConnectionsResponse>("channel-connections", { action: "list" }, "Couldn't load your WhatsApp and LinkedIn accounts"),
    // While a sign-in is in progress the QR code, the pairing code and the
    // verification prompt change on the server, so look again every few
    // seconds. Once every account is settled, a minute is plenty.
    refetchInterval: (query) => {
      const rows = query.state.data?.connections ?? [];
      return rows.some((c) => isSigningIn(c.status)) ? 3000 : 60_000;
    },
  });
}

export interface StartConnectInput {
  channel: Channel;
  sign_in_method: SignInMethod;
  display_name?: string;
  phone_number?: string;
  email?: string;
  password?: string;
  li_at?: string;
  risk_accepted?: boolean;
  risk_terms_version?: string;
  timezone?: string;
  cloud?: {
    phone_number_id: string;
    access_token: string;
    app_secret: string;
    template_name?: string;
    template_language?: string;
    template_param?: "none" | "first_name";
  };
}

export function useStartChannelConnect() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: StartConnectInput) =>
      invoke<{ connection: { id: string }; pairing_code: string | null; webhook?: CloudWebhookInfo }>(
        "channel-connect",
        { action: "start", ...input },
        "Couldn't start the sign-in",
      ),
    onSettled: () => qc.invalidateQueries({ queryKey: CHANNEL_CONNECTIONS_KEY }),
  });
}

type ConnectionAction =
  | { action: "submit_verification"; connection_id: string; code: string }
  | { action: "pause" | "resume" | "disconnect"; connection_id: string }
  | { action: "set_limits"; connection_id: string; daily_limits?: Record<string, number>; timezone?: string }
  | {
      action: "cloud_update";
      connection_id: string;
      access_token?: string;
      app_secret?: string;
      template_name?: string;
      template_language?: string;
      template_param?: "none" | "first_name";
    };

export function useChannelConnectionAction() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: ConnectionAction) =>
      invoke<unknown>("channel-connect", input as unknown as Record<string, unknown>, "That didn't go through"),
    onSettled: () => qc.invalidateQueries({ queryKey: CHANNEL_CONNECTIONS_KEY }),
  });
}

export const leadChannelKey = (leadId: string | null | undefined) => ["lead-channel-timeline", leadId] as const;

export function useLeadChannelTimeline(leadId: string | null | undefined, enabled = true) {
  return useQuery({
    queryKey: leadChannelKey(leadId),
    enabled: enabled && !!leadId,
    queryFn: () => invoke<LeadChannelTimelineResponse>("channel-connections", { action: "lead", lead_id: leadId }, "Couldn't load this lead's messages"),
    refetchInterval: (query) =>
      (query.state.data?.pending_actions ?? []).some((a) => a.status === "queued" || a.status === "claimed" || a.status === "sending")
        ? 10_000
        : false,
  });
}

export function useSetWhatsAppConsent(leadId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: ({ consent, note }: { consent: boolean; note?: string }) =>
      invoke<unknown>("channel-connect", { action: "set_consent", lead_id: leadId, consent, note }, "Couldn't save WhatsApp consent"),
    onSettled: () => qc.invalidateQueries({ queryKey: leadChannelKey(leadId) }),
  });
}

export function useSendChannelMessage() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (input: { lead_id: string; kind: ManualSendKind; body: string; connection_id?: string; idempotency_key: string }) =>
      invoke<{ action?: { id: string } }>("channel-send", input, "Couldn't queue that message"),
    onSettled: (_d, _e, v) => {
      qc.invalidateQueries({ queryKey: leadChannelKey(v.lead_id) });
      qc.invalidateQueries({ queryKey: CHANNEL_INBOX_KEY });
    },
  });
}

export function useCancelChannelSend(leadId: string | null | undefined) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (actionId: string) =>
      invoke<unknown>("channel-send", { cancel_action_id: actionId }, "Couldn't cancel that send"),
    onSettled: () => qc.invalidateQueries({ queryKey: leadChannelKey(leadId) }),
  });
}

export interface InboxChannelMessage extends ChannelMessage {
  lead_id: string;
  leads?: { contact_name: string | null; company_name: string | null; contact_email: string | null; linkedin_url: string | null; contact_phone: string | null } | null;
}

export const CHANNEL_INBOX_KEY = ["inbox-channel-messages"] as const;

/** Every WhatsApp and LinkedIn message in the workspace, newest first, for the inbox. */
export function useInboxChannelMessages(enabled: boolean) {
  return useQuery({
    queryKey: CHANNEL_INBOX_KEY,
    enabled,
    queryFn: async () => {
      const rows: InboxChannelMessage[] = [];
      const size = 500;
      // channel_messages is not in the generated types yet.
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const table = () => (supabase as unknown as { from: (t: string) => any }).from("channel_messages");
      for (let from = 0; from < 5000; from += size) {
        const { data, error } = await table()
          .select("id, lead_id, channel, direction, kind, body_text, attachments, occurred_at, read, read_by_lead_at, connection_id, leads(contact_name, company_name, contact_email, linkedin_url, contact_phone)")
          .order("occurred_at", { ascending: false })
          .range(from, from + size - 1);
        if (error) {
          // Before the part 1 migration is applied the table is missing. The
          // inbox still shows email then, rather than an error.
          if (/channel_messages/.test(String(error.message ?? ""))) return [];
          throw error;
        }
        rows.push(...((data ?? []) as InboxChannelMessage[]));
        if (!data || data.length < size) break;
      }
      return rows;
    },
    refetchInterval: 60_000,
  });
}

export function useMarkChannelMessagesRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: async (ids: string[]) => {
      if (!ids.length) return;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      await (supabase as unknown as { from: (t: string) => any })
        .from("channel_messages").update({ read: true }).in("id", ids);
    },
    onSuccess: () => qc.invalidateQueries({ queryKey: CHANNEL_INBOX_KEY }),
  });
}

/** The webhook URL and verify token of a WhatsApp Cloud API account, read on demand. */
export function useCloudWebhook(connectionId: string | null, enabled: boolean) {
  return useQuery({
    queryKey: ["channel-cloud-webhook", connectionId],
    enabled: enabled && !!connectionId,
    staleTime: Infinity,
    queryFn: () =>
      invoke<{ webhook: CloudWebhookInfo }>("channel-connect", { action: "cloud_webhook", connection_id: connectionId }, "Couldn't load the webhook details")
        .then((r) => r.webhook),
  });
}

export interface GeneratedChannelMessage {
  message: string;
  kind: ManualSendKind;
  goal: string;
  characters: number;
  quality_status: "clear" | "held";
  quality_findings: string[];
}

/** Write one WhatsApp message or LinkedIn note/message for a lead (generate-channel-message). */
export function useGenerateChannelMessage() {
  return useMutation({
    mutationFn: (input: { lead_id: string; kind: ManualSendKind; goal?: string; instruction?: string; touch_number?: number }) =>
      invoke<GeneratedChannelMessage>("generate-channel-message", input, "Couldn't write that message"),
  });
}
