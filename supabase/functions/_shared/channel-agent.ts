/**
 * Agents on WhatsApp and LinkedIn (multichannel part 5).
 *
 * Two callers use this: the agent tools (send_channel_message) and the reply
 * handler in dispatch-agent-events, which drafts an answer when a lead writes
 * back on WhatsApp or LinkedIn. Both go through queueAgentChannelAction so the
 * same checks apply as a manual send: the lead, a reachable identity, an
 * active account on that channel, WhatsApp consent, and the length limits.
 *
 * Nothing here sends. A row goes into channel_actions, and the gateway takes
 * it. On "Ask before acting" the row is a draft the owner sends or cancels
 * from the lead's timeline; on "Full autonomy" it is queued, after the reply
 * agent's delay.
 *
 * No Deno globals: the pure parts are tested under Node.
 */
import { CHANNEL_MESSAGE_MAX, LINKEDIN_NOTE_MAX } from "./channel-steps.ts";
import { linkedinSlug, normalizePhone } from "./channel-identity.ts";
import { htmlToPlainText } from "./plain-text.ts";

// deno-lint-ignore no-explicit-any
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Admin = any;

export type AgentChannelKind = "whatsapp_message" | "linkedin_dm" | "linkedin_connect";
export const AGENT_CHANNEL_KINDS: AgentChannelKind[] = ["whatsapp_message", "linkedin_dm", "linkedin_connect"];

export function channelOfKind(kind: AgentChannelKind): "whatsapp" | "linkedin" {
  return kind === "whatsapp_message" ? "whatsapp" : "linkedin";
}

/** Draft on approval, queued on full autonomy. */
export function agentChannelStatus(autonomous: boolean): "queued" | "draft" {
  return autonomous ? "queued" : "draft";
}

/** Only an ordinary reply gets an answer drafted. Opt-outs, hard no's, out-of-office and "later" do not. */
export function shouldDraftChannelReply(triage: string): boolean {
  return triage === "reply";
}

/**
 * Tidy what the model wrote into a message that can go out as it is: no
 * quotes around it, no "Here's a reply:" preamble, no subject line, no
 * placeholders left in. Returns null when nothing sendable is left.
 */
export function cleanChannelDraft(raw: string, kind: AgentChannelKind): string | null {
  let t = htmlToPlainText(String(raw ?? "")).trim();
  t = t.replace(/^```[a-z]*\n?|```$/gi, "").trim();
  t = t.replace(/^(here('|’)s|here is)[^\n]*:\s*\n+/i, "").trim();
  t = t.replace(/^(subject|reply|message|draft)\s*:\s*/i, "").trim();
  if (/^["“].*["”]$/s.test(t)) t = t.slice(1, -1).trim();
  if (!t) return null;
  // A template placeholder means the model did not have the fact. Never send it.
  if (/\[[^\]]{2,40}\]|\{\{[^}]*\}\}/.test(t)) return null;
  const max = kind === "linkedin_connect" ? LINKEDIN_NOTE_MAX : CHANNEL_MESSAGE_MAX;
  if (t.length > max) return null;
  return t;
}

export type ThreadLine = { direction: "inbound" | "outbound"; body_text: string | null };

/** The model's instructions for one reply. Plain text in, plain text out. */
export function channelReplyMessages(input: {
  channel: "whatsapp" | "linkedin";
  leadName: string | null;
  company: string | null;
  senderContext: string | null;
  thread: ThreadLine[];
}): { role: "system" | "user"; content: string }[] {
  const where = input.channel === "whatsapp" ? "WhatsApp" : "LinkedIn";
  const lines = input.thread
    .filter((m) => (m.body_text ?? "").trim())
    .slice(-12)
    .map((m) => `${m.direction === "inbound" ? "Them" : "You"}: ${String(m.body_text).trim().slice(0, 1200)}`);
  return [
    {
      role: "system",
      content: [
        `You write one short ${where} reply in the first person, as the account owner, to a prospect who just wrote back.`,
        "Answer what they said. Two to four short sentences, plain text, no greeting line if the thread already has one, no sign-off, no subject, no links, no emoji.",
        "Never invent facts, prices, customers or results. If they ask something the context below does not answer, say you'll check and come back to them.",
        "If they want to talk, offer to find a time. Write only the message itself.",
        input.senderContext ? `About the sender's business:\n${input.senderContext.slice(0, 1500)}` : "",
      ].filter(Boolean).join("\n"),
    },
    {
      role: "user",
      content: [
        `Prospect: ${input.leadName ?? "unknown"}${input.company ? `, ${input.company}` : ""}`,
        "Conversation so far, oldest first:",
        ...lines,
      ].join("\n"),
    },
  ];
}

export type QueueResult =
  | { ok: true; action_id: string; status: string; duplicate?: boolean }
  | { ok: false; error: string };

/**
 * One agent send on WhatsApp or LinkedIn, checked the way channel-send checks
 * a manual one. `replyTo` marks an answer to an inbound message, which needs
 * no WhatsApp consent (the lead wrote first); anything else does.
 */
export async function queueAgentChannelAction(admin: Admin, input: {
  userId: string;
  leadId: string;
  kind: AgentChannelKind;
  body: string;
  autonomous: boolean;
  delayMinutes?: number;
  connectionId?: string | null;
}): Promise<QueueResult> {
  const channel = channelOfKind(input.kind);
  const text = String(input.body ?? "").trim();
  if (input.kind !== "linkedin_connect" && !text) return { ok: false, error: "Write a message first" };
  const max = input.kind === "linkedin_connect" ? LINKEDIN_NOTE_MAX : CHANNEL_MESSAGE_MAX;
  if (text.length > max) return { ok: false, error: `The message is over ${max} characters` };

  const { data: lead, error: leadErr } = await admin.from("leads")
    .select("id, contact_phone, country, linkedin_url")
    .eq("id", input.leadId).eq("user_id", input.userId).maybeSingle();
  if (leadErr) return { ok: false, error: "The lead could not be read" };
  if (!lead) return { ok: false, error: "Lead not found in this account" };

  const { data: identity } = await admin.from("lead_channel_identities")
    .select("id").eq("user_id", input.userId).eq("lead_id", lead.id).eq("channel", channel).limit(1).maybeSingle();
  if (!identity) {
    if (channel === "whatsapp" && !normalizePhone(lead.contact_phone, lead.country)) {
      return { ok: false, error: "This lead has no phone number WhatsApp can use" };
    }
    if (channel === "linkedin" && !linkedinSlug(lead.linkedin_url)) {
      return { ok: false, error: "This lead has no LinkedIn profile URL" };
    }
  }

  const { data: lastMsg } = await admin.from("channel_messages")
    .select("connection_id, direction")
    .eq("user_id", input.userId).eq("lead_id", lead.id).eq("channel", channel)
    .order("occurred_at", { ascending: false }).limit(1).maybeSingle();
  const source = lastMsg?.direction === "inbound" ? "inbox_reply" : "agent";
  const wanted = input.connectionId ?? lastMsg?.connection_id ?? null;
  let connQuery = admin.from("channel_connections").select("id, status").eq("user_id", input.userId).eq("channel", channel);
  connQuery = wanted ? connQuery.eq("id", wanted) : connQuery.eq("status", "active");
  const { data: conn } = await connQuery.order("created_at", { ascending: true }).limit(1).maybeSingle();
  const label = channel === "whatsapp" ? "WhatsApp" : "LinkedIn";
  if (!conn) return { ok: false, error: `No ${label} account is connected` };
  if (conn.status !== "active") return { ok: false, error: `The ${label} account is ${String(conn.status).replace(/_/g, " ")}` };

  if (input.kind === "whatsapp_message" && source !== "inbox_reply") {
    const { data: consent, error: consentErr } = await admin.rpc("channel_action_has_consent", {
      p_user_id: input.userId, p_lead_id: lead.id, p_kind: input.kind, p_source: source,
    });
    if (consentErr) return { ok: false, error: "The WhatsApp consent check failed" };
    if (consent !== true) return { ok: false, error: "No WhatsApp consent on file for this lead" };
  }

  // One open agent draft or queued message per lead and kind: a second call
  // with the same text returns the first instead of sending twice.
  const bodyText = text ? htmlToPlainText(text) : null;
  let dupe = admin.from("channel_actions").select("id, status")
    .eq("user_id", input.userId).eq("lead_id", lead.id).eq("kind", input.kind)
    .in("source", ["agent", "inbox_reply"]).in("status", ["draft", "queued", "claimed", "sending"])
    .order("created_at", { ascending: false }).limit(1);
  dupe = bodyText == null ? dupe.is("body_text", null) : dupe.eq("body_text", bodyText);
  const { data: existing } = await dupe.maybeSingle();
  if (existing) return { ok: true, action_id: existing.id, status: existing.status, duplicate: true };

  const runAfter = new Date(Date.now() + Math.max(0, input.delayMinutes ?? 0) * 60_000).toISOString();
  const { data: action, error } = await admin.from("channel_actions").insert({
    user_id: input.userId,
    lead_id: lead.id,
    connection_id: conn.id,
    kind: input.kind,
    body_text: bodyText,
    source,
    status: agentChannelStatus(input.autonomous),
    run_after: runAfter,
  }).select("id, status").single();
  if (error) return { ok: false, error: "The message could not be queued" };
  return { ok: true, action_id: action.id, status: action.status };
}
