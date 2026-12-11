/**
 * One lead's whole conversation, every channel, in time order.
 *
 * Reads the lead_conversation_events view (drizzle 0145): sent email,
 * email replies, and WhatsApp / LinkedIn messages in both directions. This is
 * what the AI SDR reads before drafting a reply on any channel, so a WhatsApp
 * answer can refer to the email it follows (MULTICHANNEL_SPEC.md §2.7).
 */

export type ConversationChannel = "email" | "whatsapp" | "linkedin";

export interface ConversationEvent {
  channel: ConversationChannel;
  direction: "inbound" | "outbound";
  kind: "message" | "connection_request" | "connection_accepted" | "system";
  occurred_at: string;
  subject: string | null;
  text: string;
}

const CHANNEL_LABEL: Record<ConversationChannel, string> = {
  email: "Email",
  whatsapp: "WhatsApp",
  linkedin: "LinkedIn",
};

/**
 * Drop the quoted history an email reply carries below the new text, so the
 * conversation isn't repeated inside itself. Same idea as splitQuotedReply in
 * src/lib/message-body.ts, kept dependency-free for edge functions.
 */
export function stripQuoted(text: string): string {
  const lines = (text ?? "").replace(/\r\n/g, "\n").split("\n");
  const cut = lines.findIndex((l, i) =>
    /^On .{3,200}wrote:\s*$/.test(l.trim()) ||
    /^-{2,}\s*Original Message\s*-{2,}$/i.test(l.trim()) ||
    /^From: .+/.test(l.trim()) && i > 0 && /^\s*$/.test(lines[i - 1] ?? "") ||
    (/^>/.test(l) && lines.slice(i).every((x) => /^>|^\s*$/.test(x)))
  );
  return (cut === -1 ? lines : lines.slice(0, cut)).join("\n").trim();
}

// deno-lint-ignore no-explicit-any
type Admin = any;

export async function loadLeadConversation(
  admin: Admin,
  userId: string,
  leadId: string,
  opts: { limit?: number } = {},
): Promise<ConversationEvent[]> {
  const limit = Math.max(1, Math.min(opts.limit ?? 60, 200));
  // Newest N, then put back in time order.
  const { data, error } = await admin
    .from("lead_conversation_events")
    .select("channel, direction, kind, occurred_at, subject, body_text")
    .eq("user_id", userId)
    .eq("lead_id", leadId)
    .not("occurred_at", "is", null)
    .order("occurred_at", { ascending: false })
    .limit(limit);
  if (error) throw new Error(`lead_conversation_events: ${error.message}`);
  return toConversation(data ?? []);
}

export function toConversation(rows: Array<{
  channel: string; direction: string; kind: string; occurred_at: string;
  subject: string | null; body_text: string | null;
}>): ConversationEvent[] {
  return rows
    .filter((r) => r.occurred_at)
    .map((r) => ({
      channel: r.channel as ConversationChannel,
      direction: r.direction as ConversationEvent["direction"],
      kind: (r.kind ?? "message") as ConversationEvent["kind"],
      occurred_at: r.occurred_at,
      subject: r.subject,
      text: r.channel === "email" ? stripQuoted(r.body_text ?? "") : (r.body_text ?? "").trim(),
    }))
    .sort((a, b) => Date.parse(a.occurred_at) - Date.parse(b.occurred_at));
}

/**
 * For a prompt: one line per event, oldest first, with channel and direction.
 *
 *   2026-12-08 Email, we wrote (subject "Quick question"): ...
 *   2026-12-09 LinkedIn, they accepted our connection request
 *   2026-12-10 WhatsApp, they wrote: ...
 */
export function renderConversationForPrompt(events: ConversationEvent[], maxCharsPerMessage = 1200): string {
  return events.map((e) => {
    const day = e.occurred_at.slice(0, 10);
    const who = e.direction === "outbound" ? "we wrote" : "they wrote";
    const ch = CHANNEL_LABEL[e.channel] ?? e.channel;
    if (e.kind === "connection_accepted") {
      return `${day} ${ch}, ${e.direction === "inbound" ? "they accepted our connection request" : "we accepted their connection request"}`;
    }
    if (e.kind === "connection_request") {
      return `${day} ${ch}, ${e.direction === "outbound" ? "we sent a connection request" : "they sent a connection request"}${e.text ? `: ${clip(e.text, maxCharsPerMessage)}` : ""}`;
    }
    const subj = e.subject ? ` (subject "${clip(e.subject, 120)}")` : "";
    return `${day} ${ch}, ${who}${subj}: ${clip(e.text, maxCharsPerMessage) || "(no text)"}`;
  }).join("\n");
}

/** The channel the lead last wrote on; replies default to it. */
export function lastInboundChannel(events: ConversationEvent[]): ConversationChannel | null {
  for (let i = events.length - 1; i >= 0; i--) {
    if (events[i].direction === "inbound" && events[i].kind === "message") return events[i].channel;
  }
  return null;
}

function clip(s: string, n: number): string {
  const t = s.replace(/\s+/g, " ").trim();
  return t.length > n ? t.slice(0, n - 1) + "…" : t;
}
