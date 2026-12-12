/**
 * The writer for WhatsApp and LinkedIn outreach (first touches and follow-ups),
 * the channel counterpart of generate-email. Used by generate-channel-message,
 * which Outreach Studio, generate-sequence, the sequence sender and the agents
 * all call.
 *
 * A chat message is not a short email: no subject, no "Hi X," block, no
 * signature, one idea, one easy question. A LinkedIn invite note fits in 300
 * characters. The same facts rule as email holds: nothing about the prospect
 * that the lead record or the research does not back.
 *
 * No Deno globals: the pure parts are tested under Node.
 */
import { CHANNEL_MESSAGE_MAX, LINKEDIN_NOTE_MAX } from "./channel-steps.ts";
import { BANNED_PHRASES, findPlaceholders } from "./email-rules.ts";
import { unsupportedClaims } from "./evidence.ts";
import { fence, UNTRUSTED_CONTENT_RULE } from "./untrusted.ts";
import { cleanChannelDraft } from "./channel-agent.ts";

export type ChannelCopyKind = "whatsapp_message" | "linkedin_dm" | "linkedin_connect";
export const CHANNEL_COPY_KINDS: ChannelCopyKind[] = ["whatsapp_message", "linkedin_dm", "linkedin_connect"];

export type ChannelCopyGoal = "introduction" | "follow_up" | "meeting" | "after_accept";
export const CHANNEL_COPY_GOALS: ChannelCopyGoal[] = ["introduction", "follow_up", "meeting", "after_accept"];

/** Sequence step channel -> the kind of message written for it. */
export function copyKindForStepChannel(channel: string): ChannelCopyKind | null {
  if (channel === "whatsapp") return "whatsapp_message";
  if (channel === "linkedin_dm") return "linkedin_dm";
  if (channel === "linkedin_connect") return "linkedin_connect";
  return null;
}

/** Longest the writer aims for. Under the hard limits so a light edit still fits. */
export function targetLength(kind: ChannelCopyKind): number {
  if (kind === "linkedin_connect") return 280;
  if (kind === "linkedin_dm") return 600;
  return 450;
}

export function hardLimit(kind: ChannelCopyKind): number {
  return kind === "linkedin_connect" ? LINKEDIN_NOTE_MAX : CHANNEL_MESSAGE_MAX;
}

export interface ChannelCopyInput {
  kind: ChannelCopyKind;
  goal: ChannelCopyGoal;
  touchNumber?: number;
  touchCount?: number;
  lead: {
    contact_name?: string | null;
    company_name?: string | null;
    job_title?: string | null;
    industry?: string | null;
    company_description?: string | null;
  };
  /** Research brief and the top signal, written outside the account. */
  research?: string | null;
  signal?: string | null;
  /** The sender's offer, from their profile or agent setup. */
  senderOffer?: string | null;
  senderName?: string | null;
  /** Everything said with this lead so far, on every channel, oldest first. */
  conversation?: string | null;
  /** A step's saved text or the user's own draft, to personalize rather than replace. */
  template?: string | null;
  /** The user's extra instruction for this message. */
  instruction?: string | null;
  /** Problems found in the last attempt, for a rewrite. */
  fix?: string[];
}

const KIND_LABEL: Record<ChannelCopyKind, string> = {
  whatsapp_message: "WhatsApp message",
  linkedin_dm: "LinkedIn message",
  linkedin_connect: "LinkedIn connection request note",
};

const GOAL_LINE: Record<ChannelCopyGoal, string> = {
  introduction: "This is the first message to them. Open on one specific, true thing about them or their company, connect it to one problem the sender solves, and end with one easy question.",
  follow_up: "This follows earlier messages that got no answer. Do not repeat them or say you are following up. Add one new angle or useful point, and end with one easy question.",
  meeting: "Ask for a short call in a low-pressure way, tied to one specific reason it is worth their time.",
  after_accept: "They just accepted the connection request. Thank them in a few words at most, then say why you connected in one sentence and ask one easy question. No pitch paragraph.",
};

function firstName(name: string | null | undefined): string | null {
  const first = String(name ?? "").trim().split(/\s+/)[0] ?? "";
  return /^[\p{L}][\p{L}'\-]{0,30}$/u.test(first) ? first : null;
}

/** The model's instructions for one message. Plain text in, plain text out. */
export function channelCopyMessages(input: ChannelCopyInput): { role: "system" | "user"; content: string }[] {
  const label = KIND_LABEL[input.kind];
  const target = targetLength(input.kind);
  const name = firstName(input.lead.contact_name);
  const style = input.kind === "linkedin_connect"
    ? `One to three short sentences, ${target} characters at most including spaces. No greeting line beyond "${name ? `Hi ${name},` : "Hi,"}" or none. No question that needs a long answer.`
    : `Two to four short sentences, about ${target} characters at most. Write like a person typing on their phone: plain, warm, direct.`;
  const system = [
    `You write one ${label} in the first person, as the sender, to a B2B prospect.`,
    GOAL_LINE[input.goal],
    style,
    "No subject line. No signature or sign-off block. No links. No emoji. No bullet points. No hashtags.",
    name ? `You may open with "Hi ${name}," and nothing more formal.` : "Do not guess their name. Open without a name.",
    "Never invent facts about them, their company, numbers, customers, funding or results. Use only what the lead record and research below say. If the research is thin, make the message about their role and the problem instead of a made-up observation.",
    "Never use template placeholders like [Name] or {{company}}.",
    `Never use these phrases: ${BANNED_PHRASES.slice(0, 40).join("; ")}.`,
    input.kind === "whatsapp_message" ? "WhatsApp is personal: keep it short, friendly and easy to ignore without awkwardness." : "",
    input.kind === "linkedin_dm" ? "LinkedIn messages read in a small chat window: keep paragraphs to one or two sentences." : "",
    "Write only the message itself.",
    UNTRUSTED_CONTENT_RULE,
  ].filter(Boolean).join("\n\n");

  const lead = input.lead;
  const facts = [
    `Name: ${lead.contact_name ?? "unknown"}`,
    lead.job_title ? `Title: ${lead.job_title}` : "",
    lead.company_name ? `Company: ${lead.company_name}` : "",
    lead.industry ? `Industry: ${lead.industry}` : "",
    lead.company_description ? `Company description: ${String(lead.company_description).slice(0, 600)}` : "",
  ].filter(Boolean).join("\n");

  const user = [
    "Prospect (lead record):",
    fence("lead record", facts),
    input.signal ? `Recent signal:\n${fence("detected signal", input.signal)}` : "",
    input.research ? `Research:\n${fence("research brief", String(input.research).slice(0, 2500))}` : "",
    input.senderOffer ? `What the sender offers (not a fact about the prospect):\n${String(input.senderOffer).slice(0, 1500)}` : "",
    input.senderName ? `Sender's first name: ${String(input.senderName).split(/\s+/)[0]}` : "",
    input.touchNumber ? `This is touch ${input.touchNumber}${input.touchCount ? ` of ${input.touchCount}` : ""} in the outreach.` : "",
    input.conversation ? `Everything said with them so far, on every channel, oldest first:\n${fence("conversation history", input.conversation.slice(-4000))}` : "",
    input.template ? `Start from this draft and personalize it for this prospect, keeping its point and length:\n${input.template.slice(0, 1500)}` : "",
    input.instruction ? `The sender's instruction for this message: ${input.instruction.slice(0, 500)}` : "",
    input.fix?.length ? `Your last draft had these problems. Fix all of them:\n- ${input.fix.join("\n- ")}` : "",
  ].filter(Boolean).join("\n\n");

  return [{ role: "system", content: system }, { role: "user", content: user }];
}

/**
 * What stops a draft from going out as it is. An empty list means clear.
 * `corpus` is the lead record plus research and signal, never the offer.
 */
export function channelCopyProblems(text: string, kind: ChannelCopyKind, corpus: string): string[] {
  const problems: string[] = [];
  const t = String(text ?? "");
  if (!t.trim()) return ["The message is empty."];
  if (t.length > hardLimit(kind)) problems.push(`It is ${t.length} characters; the limit is ${hardLimit(kind)}.`);
  else if (kind === "linkedin_connect" && t.length > targetLength(kind)) problems.push(`Keep it under ${targetLength(kind)} characters.`);
  if (/^\s*subject\s*:/im.test(t)) problems.push("Remove the subject line.");
  if (findPlaceholders(t).length || /\{\{[^}]*\}\}/.test(t)) problems.push("Remove the placeholders.");
  if (/https?:\/\/|www\./i.test(t)) problems.push("Remove the link.");
  const lower = t.toLowerCase();
  const banned = BANNED_PHRASES.filter((p) => lower.includes(p.toLowerCase()));
  if (banned.length) problems.push(`Do not use: ${banned.slice(0, 4).join(", ")}.`);
  const claims = unsupportedClaims(t, corpus);
  if (claims.length) problems.push(`These claims about them are not in the research: ${claims.slice(0, 3).map((c) => `"${String(c.evidence).slice(0, 120)}"`).join("; ")}.`);
  if (/(best regards|kind regards|cheers,\s*\n|sent from my)/i.test(t)) problems.push("Remove the sign-off.");
  return problems;
}

/** Tidy the model's output; null when nothing sendable is left. */
export function cleanChannelCopy(raw: string, kind: ChannelCopyKind): string | null {
  return cleanChannelDraft(raw, kind);
}

/** Lead record + research + signal, the facts a claim about the prospect must come from. */
export function channelCopyCorpus(input: Pick<ChannelCopyInput, "lead" | "research" | "signal" | "conversation">): string {
  const l = input.lead;
  return [l.contact_name, l.job_title, l.company_name, l.industry, l.company_description, input.research, input.signal, input.conversation]
    .filter(Boolean).join("\n");
}

/**
 * Whether a sequence step's message is written per lead at send, and how.
 *
 * `ai_write` turns it on. `ai_written` marks text the AI builder wrote for
 * the preview lead: that text names someone else, so if the per-lead rewrite
 * fails the step must not fall back to it (`required`). A hand-written step
 * with `ai_write` falls back to its own text.
 */
export function aiStepSettings(step: { channel?: string | null; channel_config?: unknown }):
  { kind: ChannelCopyKind; goal: ChannelCopyGoal; touchNumber: number | null; required: boolean } | null {
  const kind = copyKindForStepChannel(String(step.channel ?? ""));
  if (!kind) return null;
  const config = (step.channel_config && typeof step.channel_config === "object")
    ? step.channel_config as Record<string, unknown>
    : {};
  if (config.ai_write !== true) return null;
  if (kind === "linkedin_connect" && config.send_without_note === true) return null;
  const goal = (CHANNEL_COPY_GOALS as string[]).includes(String(config.goal)) ? config.goal as ChannelCopyGoal : "introduction";
  const touch = Number(config.touch_number);
  return { kind, goal, touchNumber: Number.isFinite(touch) && touch > 0 ? touch : null, required: config.ai_written === true };
}
