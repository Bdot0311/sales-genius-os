/**
 * Writing one lead's draft.
 *
 * This lived inside agent-chat's `draft_outreach` as a closure. It has to be
 * callable from two places now: the inline tool, and the queue worker that runs
 * a batch too long for a chat turn. The scope for that queue named two paths
 * for the same work as its main design risk — "the per-item worker must call
 * the same helpers the inline tools call, not a copy" — so the helper moved
 * here rather than being written twice.
 *
 * Everything the caller differs on is passed in. Nothing here reads Deno.env or
 * builds its own client, so it behaves the same whether the caller is a request
 * with a user's JWT or a worker holding the service role.
 */

import { realValue } from "./email-rules.ts";
import { isGarbageEmail, offerText, reviewTrigger, writingInstructions, type DraftWorkspace } from "./draft-context.ts";

export interface DraftLead {
  id: string;
  company_name?: string | null;
  contact_name?: string | null;
  contact_email?: string | null;
  [key: string]: unknown;
}

export interface DraftSettings {
  goal: string;
  tone: string;
  senderName: string;
  senderEmail: string;
  senderCompany: string;
  businessDescription: string;
  /** A redraft: what the user rejected, and why. */
  customInstruction?: string;
  variantNum?: number;
  /**
   * Voice, operator instructions and the user's words for this batch.
   * Kept off customInstruction, which generate-email reads as "the last draft
   * was rejected".
   */
  writingInstructions?: string;
  templateValue?: string;
  openerWord?: string;
  use4SentenceFramework?: boolean;
  /** What the drafts row is labelled with, so its origin is readable later. */
  triggerContext: string;
  /**
   * The conversation so far, when there is one.
   *
   * Without it a reframe is a reframe of nothing: `4ps_followup` is told "new
   * frame, new angle" about an email it cannot read, and a follow-up to
   * someone who replied cannot answer what they said. The generator was never
   * given either, so every follow-up was written blind.
   */
  thread?: LeadThread;
}

export interface DraftResult {
  lead_id: string;
  draft_id: string | null;
  company: string | null;
  contact: string | null;
  contact_email: string | null;
  subject: string | null;
  body: string | null;
  email: string | null;
  research?: unknown;
  skills_used: unknown[];
  style_warnings: unknown[];
  name_warnings: unknown[];
  name_repairs: unknown[];
  /** generate-email's live gate. Absent means the worker must not treat it as clear. */
  quality_status?: string | null;
  quality_weak?: boolean;
  rubric_availability?: string | null;
  error?: string;
  /**
   * Settled without writing anything, and not a failure.
   *
   * Carries the reason, phrased for the user: "contacted 13 hours ago, a
   * follow-up is due in 2 days".
   */
  skipped?: string;
}

/** generate-email returns "Subject: ...\n\n<body>". Split it, or treat it all as body. */
export function splitSubject(raw: string): { subject: string; body: string } {
  const text = String(raw ?? "");
  const match = text.match(/^\s*subject\s*:\s*(.+)\s*(?:\n|$)/i);
  if (!match) return { subject: "", body: text };
  return { subject: match[1].trim(), body: text.slice(match[0].length).trim() };
}

/**
 * A subject when the model did not give one.
 *
 * Providers write "Unknown" and "N/A" into company_name rather than leaving it
 * null, and the old fallback took it literally: real prospects were queued under
 * "Quick question — Unknown". A bare "Quick question" is the honest version.
 *
 * It also has to be a subject this person has not already had. The fallback is
 * deterministic per lead, so a redraft produced the identical subject, which the
 * send path refuses as a repeat — a draft that could never be sent, generated
 * over and over.
 */
/**
 * A follow-up continues the thread it is following up on.
 *
 * Returns "Re: <the last subject>" when there is one. This is not a nicety:
 * Gmail threads on it, so the new message lands under the old one where the
 * reader can see what it refers to, and it is reply-focused by construction
 * rather than by asking a model to sound reply-focused.
 *
 * Already-prefixed subjects are not prefixed twice. "Re: Re: Re:" is the mark
 * of software, not of a person.
 */
export function threadedSubject(thread?: LeadThread | null): string | null {
  if (!thread || thread.state === "never_contacted") return null;
  const last = String(thread.lastSubject ?? "").trim();
  if (!last) return null;
  const bare = last.replace(/^((re|fw|fwd)\s*:\s*)+/i, "").trim();
  return bare ? `Re: ${bare}` : null;
}

/**
 * The last resort, which was quietly the first.
 *
 * This emitted "Quick question — <company>", and because the subject is
 * stripped from every goal except `introduction`, it was the only subject most
 * drafts ever got. A hundred leads produced a hundred subjects differing only
 * in the company name -- from one sending domain, which is a pattern a filter
 * can see -- and it was the exact phrase the prompts ban:
 *
 *   OUTREACH_STUDIO_SYSTEM_PROMPT: BANNED: "quick question," ...
 *   SUBJECT_SYSTEM_PROMPT:         NEVER use: "Quick question", ...
 *
 * The generator writes the subject now. This is what is left when it could not,
 * so it leans on the one thing always known and true -- who they are -- and
 * varies by lead rather than by nothing.
 */
export function fallbackSubject(companyName: unknown, avoidSubjects: string[]): string {
  const usable = realValue(companyName) ?? "";
  const taken = new Set((avoidSubjects ?? []).map((x) => String(x).trim().toLowerCase()));
  const options = usable
    ? [`${usable} — one question`, `about ${usable}`, `${usable}, quick thought`, `on ${usable}'s outbound`]
    : ["one question", "a thought", "quick thought"];
  const free = options.find((o) => !taken.has(o.toLowerCase()));
  if (free) return free;
  return `${options[0]} (${new Date().toISOString().slice(0, 10)})`;
}

/**
 * Replace this lead's pending draft rather than adding another.
 *
 * Two overlapping draft calls — ["a","b"] then ["b","c"] — used to leave lead b
 * holding two drafts, and send_drafts with no arguments sends every pending
 * draft, so b received two emails. A redraft is the user asking for a better
 * version of the same email, never a second email to the same person.
 */
export async function saveDraft(
  admin: any,
  fields: { userId: string; leadId: string; subject: string; body: string; tone: string; triggerContext: string },
): Promise<string | null> {
  await admin
    .from("email_drafts")
    .delete()
    .eq("user_id", fields.userId)
    .eq("lead_id", fields.leadId);

  const { data } = await admin
    .from("email_drafts")
    .insert({
      user_id: fields.userId,
      lead_id: fields.leadId,
      subject: fields.subject,
      body: fields.body,
      tone: fields.tone,
      trigger_context: fields.triggerContext,
    })
    .select("id")
    .single();
  return data?.id ?? null;
}

/**
 * Which of these leads already hold a saved draft.
 *
 * Nothing in the system knew this, and that is the whole reason a request to
 * draft eighty-two leads produced twenty drafts however many times it was run.
 * list_leads orders by created_at and has no idea what has been written, so
 * every pass handed the drafter the same head of the same list; saveDraft
 * below replaces a lead's draft rather than adding one, so each pass overwrote
 * the previous pass's work and the folder never grew past a single batch.
 *
 * Read in chunks because a batch here is the whole account, and a PostgREST
 * `in` list goes into the URL.
 */
export async function leadsWithDrafts(
  admin: any,
  userId: string,
  leadIds: string[],
): Promise<Set<string>> {
  const out = new Set<string>();
  if (leadIds.length === 0) return out;
  for (let i = 0; i < leadIds.length; i += 100) {
    const { data } = await admin
      .from("email_drafts")
      .select("lead_id")
      .eq("user_id", userId)
      .in("lead_id", leadIds.slice(i, i + 100));
    for (const row of (data ?? []) as Record<string, unknown>[]) {
      const id = String(row.lead_id ?? "");
      if (id) out.add(id);
    }
  }
  return out;
}

/**
 * Where this person is in the conversation.
 *
 * Three states, because three different emails are owed:
 *
 *   never_contacted  a first touch — name a problem their world has and ask
 *                    whether it is one of theirs
 *   awaiting_reply   a reframe — the same point in different words, because
 *                    the words already used did not land
 *   replied          an answer — a follow-up about what they actually said
 *
 * A scheduled or failed row is not contact: nothing reached the person.
 */
export type ContactState = "never_contacted" | "awaiting_reply" | "replied";

/** The thread so far, as much of it as matters for writing the next email. */
export interface LeadThread {
  state: ContactState;
  /** The last thing actually sent to them. */
  lastSubject?: string;
  lastBody?: string;
  lastSentAt?: string;
  /** What they wrote back. Prospect-authored: fence it before it reaches a prompt. */
  replyContent?: string;
  replyIntent?: string;
}

/** Statuses that mean the message left. `scheduled` and `failed` do not. */
const DELIVERED_STATUSES = ["sent", "delivered", "opened", "clicked", "replied", "bounced"];

/**
 * Read the thread state for a batch of leads in two queries rather than two
 * per lead. Leads with no row are simply absent from the map, which the caller
 * reads as never_contacted.
 */
export async function leadThreads(
  admin: any,
  userId: string,
  leadIds: string[],
): Promise<Map<string, LeadThread>> {
  const out = new Map<string, LeadThread>();
  if (leadIds.length === 0) return out;

  const sentIdToLead = new Map<string, string>();

  for (let i = 0; i < leadIds.length; i += 100) {
    const { data } = await admin
      .from("sent_emails")
      .select("id, lead_id, subject, body_text, sent_at, replied_at, status")
      .eq("user_id", userId)
      .in("lead_id", leadIds.slice(i, i + 100))
      .in("status", DELIVERED_STATUSES)
      .not("sent_at", "is", null)
      .order("sent_at", { ascending: false });

    for (const row of (data ?? []) as Record<string, unknown>[]) {
      const leadId = String(row.lead_id ?? "");
      if (!leadId) continue;
      const replied = Boolean(row.replied_at);
      const existing = out.get(leadId);

      if (!existing) {
        // Rows arrive newest first, so the first one seen is the latest email.
        out.set(leadId, {
          state: replied ? "replied" : "awaiting_reply",
          lastSubject: String(row.subject ?? "") || undefined,
          lastBody: String(row.body_text ?? "") || undefined,
          lastSentAt: String(row.sent_at ?? "") || undefined,
        });
      } else if (replied && existing.state !== "replied") {
        // A reply anywhere in the thread outranks silence on the newest email:
        // someone who answered the first email and ignored the second has
        // still spoken, and the next message owes them an answer.
        existing.state = "replied";
      }

      if (replied) sentIdToLead.set(String(row.id ?? ""), leadId);
    }
  }

  const repliedIds = [...sentIdToLead.keys()].filter(Boolean);
  for (let i = 0; i < repliedIds.length; i += 100) {
    const { data } = await admin
      .from("reply_analysis")
      .select("sent_email_id, reply_content, intent_classification")
      .eq("user_id", userId)
      .in("sent_email_id", repliedIds.slice(i, i + 100));

    for (const row of (data ?? []) as Record<string, unknown>[]) {
      const leadId = sentIdToLead.get(String(row.sent_email_id ?? ""));
      const thread = leadId ? out.get(leadId) : undefined;
      if (!thread || thread.replyContent) continue;
      thread.replyContent = String(row.reply_content ?? "").trim() || undefined;
      thread.replyIntent = String(row.intent_classification ?? "").trim() || undefined;
    }
  }

  return out;
}

/**
 * The leads that were emailed and never answered.
 *
 * "Follow up with everyone who hasn't replied" had no way to be asked. The
 * lead filters could express a pipeline stage, an ICP score or a missing
 * email, and nothing about whether a person had actually gone quiet — so the
 * closest available filter was "has no draft yet", which is every lead in the
 * account that has not been written to, contacted or not. Asked for 86, the
 * agent got 105 and the turn dutifully finished all of them.
 *
 * Two conditions, and both matter:
 *
 *   The quiet period. Silence is a claim about elapsed time, not a null
 *   column. Without it, mail sent this morning counts as unanswered and the
 *   follow-up goes out the same day.
 *
 *   No reply anywhere in the thread. A reply to the first email and silence on
 *   the second is not an unanswered lead; that person is mid-conversation.
 */
/*
 * How long someone has to be silent before silence means anything.
 *
 * The same 103 leads were queued for a follow-up at 07:43 and again at 21:14
 * the same day. Nothing in the drafting path disagreed: leadThreads calls a
 * thread awaiting_reply the moment an email is sent with no reply, goalForLead
 * turns awaiting_reply plus follow-up into 4ps_followup with no test on when
 * that email went, and the end-of-turn sweep picks leads by "has no draft",
 * which has no time in it at all. A lead whose first email went out in the
 * morning, and whose draft left the folder when it sent, was a fresh candidate
 * for a second email by the evening.
 *
 * This fence existed, but only in leadsAwaitingReply — the list_leads filter,
 * one of several ways a batch gets its leads, and not the one the sweep uses.
 * Three days is the sender's own playbook: OUTBOUND_KB cadenceDays is
 * [0, 3, 7, 12, 18].
 */
export const FOLLOW_UP_QUIET_DAYS = 3;

/**
 * Hours since the last send when a follow-up is too early, else null.
 *
 * Only applies to goals that write to someone who has not answered. A first
 * touch has nothing to be too soon after.
 */
export function followUpTooSoon(
  goal: string,
  thread: LeadThread | null | undefined,
  quietForDays: number = FOLLOW_UP_QUIET_DAYS,
): { hoursSince: number; dueInDays: number } | null {
  if (!isReframeGoal(goal)) return null;
  if (!thread || thread.state !== "awaiting_reply") return null;
  const last = Date.parse(String(thread.lastSentAt ?? ""));
  if (!Number.isFinite(last)) return null;

  const quiet = Math.min(Math.max(quietForDays, 1), 60);
  const hoursSince = Math.floor((Date.now() - last) / 3_600_000);
  if (hoursSince >= quiet * 24) return null;
  return { hoursSince, dueInDays: Math.max(1, Math.ceil((quiet * 24 - hoursSince) / 24)) };
}

/** The reason, phrased for someone reading a batch report. */
export function tooSoonReason(t: { hoursSince: number; dueInDays: number }): string {
  const when = t.hoursSince < 1
    ? "less than an hour ago"
    : t.hoursSince === 1
    ? "an hour ago"
    : t.hoursSince < 48
    ? `${t.hoursSince} hours ago`
    : `${Math.floor(t.hoursSince / 24)} days ago`;
  return `contacted ${when}, a follow-up is due in ${t.dueInDays} day${t.dueInDays === 1 ? "" : "s"}`;
}

export async function leadsAwaitingReply(
  admin: any,
  userId: string,
  quietForDays = FOLLOW_UP_QUIET_DAYS,
): Promise<Set<string>> {
  const quiet = Math.min(Math.max(quietForDays, 1), 60);
  const cutoff = new Date(Date.now() - quiet * 86_400_000).toISOString();

  const { data } = await admin
    .from("sent_emails")
    .select("lead_id, sent_at, replied_at")
    .eq("user_id", userId)
    .in("status", DELIVERED_STATUSES)
    .not("sent_at", "is", null)
    .not("lead_id", "is", null)
    .order("sent_at", { ascending: false })
    .limit(20000);

  const quietLeads = new Set<string>();
  const answered = new Set<string>();

  for (const row of (data ?? []) as Record<string, unknown>[]) {
    const id = String(row.lead_id ?? "");
    if (!id) continue;
    if (row.replied_at) {
      answered.add(id);
      continue;
    }
    if (String(row.sent_at ?? "") <= cutoff) quietLeads.add(id);
  }

  for (const id of answered) quietLeads.delete(id);
  return quietLeads;
}

/**
 * Goals that only make sense to someone who has already heard from you.
 *
 * `4ps_followup` is the clearest case: its opening line is fixed text, "I
 * reached out the other day but likely didn't do the best job explaining how
 * we help." Sent to a stranger that is not a clumsy email, it is a false
 * statement about something that never happened. `4ps_elusive_followup` opens
 * by referring back to a question email 1 asked, and `follow-up` is written to
 * deliver a payoff a first email withheld.
 */
export const FOLLOW_UP_GOALS = new Set([
  "follow-up",
  "4ps_followup",
  "4ps_elusive_followup",
]);

/** Follow-ups that reframe rather than escalate. Right for silence. */
const REFRAME_GOALS = new Set(["4ps_followup", "4ps_elusive_followup"]);

/**
 * The goal for one lead, given what the batch asked for.
 *
 * draft_outreach takes a single goal for every lead in the call and the queue
 * stores a single goal for the whole job, so one word decided the shape of
 * every email in a batch. Ask for follow-ups over a set that turns out to hold
 * people who were never contacted, and each of them gets an email referring to
 * a message that was never sent.
 *
 * Two corrections, both narrow:
 *
 *   never_contacted + a follow-up goal -> introduction. A follow-up to someone
 *   who has heard nothing is not a clumsy email, it is a false one.
 *
 *   awaiting_reply + `follow-up` -> `4ps_followup`. `follow-up` is written to
 *   sell: "deliver the payoff it held back, back it with proof". Silence is
 *   not interest, and answering it with a pitch escalates to someone who has
 *   not engaged. The 4P's follow-up makes the same point in different words,
 *   which is what silence actually calls for.
 *
 * Everything else is left alone. A fresh introduction to someone already
 * emailed is a judgement call that can be right, and once someone has replied
 * the goal the caller chose is the caller's to choose.
 */
export function goalForLead(batchGoal: string, state: ContactState): string {
  const goal = String(batchGoal ?? "").trim().toLowerCase() || "introduction";

  if (state === "never_contacted") {
    return FOLLOW_UP_GOALS.has(goal) ? "introduction" : goal;
  }
  if (state === "awaiting_reply" && goal === "follow-up") {
    return "4ps_followup";
  }
  return goal;
}

/** True when this goal writes to someone who has not answered. */
export function isReframeGoal(goal: string): boolean {
  return REFRAME_GOALS.has(String(goal ?? "").trim().toLowerCase());
}

/**
 * The subjects this person has already received, so a redraft does not land on
 * one of them and get refused at the send step after being written and shown.
 */
export async function sentSubjectsFor(
  admin: any,
  userId: string,
  leadIds: string[],
): Promise<Map<string, string[]>> {
  const map = new Map<string, string[]>();
  if (leadIds.length === 0) return map;
  const { data } = await admin
    .from("sent_emails")
    .select("lead_id, subject")
    .eq("user_id", userId)
    .in("lead_id", leadIds)
    .in("status", ["sent", "delivered", "opened", "clicked", "replied"])
    .order("sent_at", { ascending: false })
    .limit(200);
  for (const row of (data ?? []) as Record<string, unknown>[]) {
    const key = String(row.lead_id ?? "");
    const subject = String(row.subject ?? "").trim();
    if (!key || !subject) continue;
    const list = map.get(key) ?? [];
    if (!list.includes(subject) && list.length < 10) list.push(subject);
    map.set(key, list);
  }
  return map;
}

/** The generate-email settings for one lead, from a workspace that is not shared. */
export function toDraftSettings(
  ws: DraftWorkspace,
  extra: { goal: string; triggerContext: string; thread?: LeadThread },
): DraftSettings {
  const copy = { ...ws };
  return {
    goal: extra.goal,
    tone: copy.tone || "professional",
    senderName: copy.senderName,
    senderEmail: copy.senderEmail,
    senderCompany: copy.senderCompany,
    businessDescription: offerText(copy),
    writingInstructions: writingInstructions(copy),
    templateValue: copy.templateValue,
    openerWord: copy.openerWord,
    use4SentenceFramework: copy.use4SentenceFramework,
    triggerContext: extra.triggerContext,
    thread: extra.thread,
    ...(copy.redraft && copy.batchInstruction
      ? { customInstruction: copy.batchInstruction, variantNum: 1 }
      : {}),
  };
}

/** A response that must not be stored as a finished email. */
function draftAttemptFailed(r: any): "stop" | "retry" | "review" | "ok" {
  const code = String(r?.error_code ?? "");
  const err = String(r?.error ?? "");
  if (/rate.?limit|429|credit|402/i.test(err) || code === "rate_limit") return "stop";
  if (["research_too_thin", "research_required", "research_in_flight", "no_sender_name", "strategy_unavailable"].includes(code)) {
    return "stop";
  }
  const email = typeof r?.email === "string" ? r.email : "";
  if (!email || isGarbageEmail(email) || code === "truncated_output" || r?.finish_reason === "length") return "retry";
  if (r?.quality_status === "needs_review" || r?.quality_weak === true) return "review";
  return "ok";
}

/**
 * Several leads, one draft each.
 *
 * Bounded concurrency, and a fresh settings object per lead. One shared
 * prompt object is how a later lead's company replaced an earlier one's
 * mid-flight.
 */
export async function draftLeads(
  deps: { admin: any; userId: string; invokeFn: (name: string, body: unknown) => Promise<any> },
  leads: DraftLead[],
  settingsFor: (lead: DraftLead) => DraftSettings,
  opts: { concurrency?: number } = {},
): Promise<DraftResult[]> {
  const concurrency = Math.min(Math.max(opts.concurrency ?? 3, 1), 4);
  const results = new Array<DraftResult>(leads.length);
  let cursor = 0;
  const run = async () => {
    for (;;) {
      const index = cursor++;
      if (index >= leads.length) return;
      const lead = leads[index];
      results[index] = await draftForLead(deps, { ...lead }, { ...settingsFor(lead) });
    }
  };
  await Promise.all(Array.from({ length: Math.min(concurrency, leads.length) }, () => run()));
  return results;
}

/** One lead in, one saved draft out. */
export async function draftForLead(
  deps: { admin: any; userId: string; invokeFn: (name: string, body: unknown) => Promise<any> },
  lead: DraftLead,
  settings: DraftSettings,
  avoidSubjects: string[] = [],
): Promise<DraftResult> {
  /*
   * Too soon to follow up, so nothing is written and nothing is charged.
   *
   * Settled rather than failed: the lead is fine, the batch is fine, and the
   * only thing wrong is the date. Reported so the user can see why a batch of
   * a hundred produced twelve drafts rather than wondering where the rest
   * went.
   */
  const tooSoon = followUpTooSoon(settings.goal, settings.thread);
  if (tooSoon) {
    return {
      lead_id: lead.id,
      draft_id: null,
      company: (lead.company_name as string) ?? null,
      contact: (lead.contact_name as string) ?? null,
      contact_email: (lead.contact_email as string) ?? null,
      subject: null,
      body: null,
      email: null,
    skills_used: [],
    style_warnings: [],
    name_warnings: [],
    name_repairs: [],
    quality_status: null,
    quality_weak: false,
    rubric_availability: null,
    skipped: tooSoonReason(tooSoon),
  };
  }

  // Copied before the first await. Callers reuse one workspace across a batch,
  // and a later mutation must not rewrite a lead that is already in flight.
  const leadCopy: DraftLead = { ...lead };
  const payload = {
    lead: leadCopy,
    goal: settings.goal,
    tone: settings.tone,
    senderName: settings.senderName,
    senderEmail: settings.senderEmail,
    senderCompany: settings.senderCompany,
    businessDescription: settings.businessDescription,
    writingInstructions: settings.writingInstructions ?? "",
    templateValue: settings.templateValue ?? "",
    openerWord: settings.openerWord ?? "",
    use4SentenceFramework: settings.use4SentenceFramework === true,
    avoidSubjects: [...avoidSubjects],
    // A first touch with nothing researched is a guess about the company.
    // generate-email already knows how to refuse that; the batch path was
    // the caller that never asked it to. Follow-ups are about the thread,
    // which is a different kind of evidence, and are left alone.
    ...(String(settings.goal ?? "").trim().toLowerCase() === "introduction"
      ? { blockOnThinResearch: true }
      : {}),
    ...(settings.customInstruction
      ? { customInstruction: settings.customInstruction, variantNum: settings.variantNum ?? 1 }
      : {}),
    // Only sent when there is something to say. An absent thread and an empty
    // one have to look different to the generator, or a first touch would be
    // told it is continuing a conversation that never started.
    ...(settings.thread && settings.thread.state !== "never_contacted"
      ? { thread: { ...settings.thread } }
      : {}),
  };

  // generate-email runs (or reuses) the per-lead website research brief
  // internally, so drafts are grounded in real findings. A throttled call is
  // retried inside the provider and, if it is still throttled, by the worker
  // after a backoff. A second full generation here is only for a draft that
  // failed its own audit, and it happens once.
  const ask = (repairNote?: string) => deps.invokeFn("generate-email", repairNote
    ? {
        ...payload,
        writingInstructions: `${payload.writingInstructions}\n\n${repairNote}`.trim(),
      }
    : payload);
  let r = await ask();
  const first = draftAttemptFailed(r);
  if (first === "retry" || first === "review") {
    r = await ask(
      "The previous attempt was not usable: it was cut off, echoed instructions, or failed the quality check. Write one complete email for this lead only. Do not return JSON, an outline, or the instructions themselves.",
    );
  }

  if (!r?.email && r?.error_code === "research_too_thin") {
    return {
      lead_id: lead.id,
      draft_id: null,
      company: (lead.company_name as string) ?? null,
      contact: (lead.contact_name as string) ?? null,
      contact_email: (lead.contact_email as string) ?? null,
      subject: null,
      body: null,
      email: null,
      research: r?.research ?? null,
      skills_used: [],
      style_warnings: [],
      name_warnings: [],
      name_repairs: [],
      quality_status: r?.quality_status ?? null,
      quality_weak: r?.quality_weak === true,
      rubric_availability: r?.rubric_availability ?? null,
      skipped: typeof r.error === "string" && r.error
        ? r.error
        : "Research on this lead is too thin to personalize safely.",
    };
  }

  const raw: string = typeof r?.email === "string" ? r.email : "";
  const verdict = draftAttemptFailed(r);
  // A cut-off JSON blob, a prompt echo, or a second failure of the same kind
  // is not a draft. Saving it is how a batch of fifty came back as gibberish
  // marked finished.
  const usable = Boolean(raw) && !isGarbageEmail(raw) && verdict !== "retry" && verdict !== "stop";
  const needsReview = usable && verdict === "review";
  const split = splitSubject(raw);
  /*
   * Where the subject comes from, in order.
   *
   * The generator's own line first. Then the thread, so a follow-up lands
   * under the message it follows up on rather than opening a second
   * conversation about the same thing. Only then the fallback, which used to
   * be the only one of the three that ever ran.
   */
  const subject = split.subject
    || threadedSubject(settings.thread)
    || fallbackSubject(lead.company_name, avoidSubjects);

  let draftId: string | null = null;
  if (usable) {
    draftId = await saveDraft(deps.admin, {
      userId: deps.userId,
      leadId: lead.id,
      subject,
      body: split.body,
      tone: settings.tone,
      triggerContext: reviewTrigger(settings.triggerContext, needsReview),
    });
  }

  return {
    lead_id: lead.id,
    draft_id: draftId,
    company: (lead.company_name as string) ?? null,
    contact: (lead.contact_name as string) ?? null,
    contact_email: (lead.contact_email as string) ?? null,
    subject: usable ? subject : null,
    body: usable ? split.body : null,
    email: usable ? raw : null,
    research: r?.research ?? null,
    skills_used: Array.isArray(r?.skills_used) ? r.skills_used : [],
    style_warnings: Array.isArray(r?.style_warnings) ? r.style_warnings : [],
    name_warnings: Array.isArray(r?.name_warnings) ? r.name_warnings : [],
    name_repairs: Array.isArray(r?.name_repairs) ? r.name_repairs : [],
    quality_status: needsReview ? "needs_review" : (usable ? (r?.quality_status ?? "clear") : null),
    quality_weak: needsReview || r?.quality_weak === true,
    rubric_availability: r?.rubric_availability ?? null,
    error: usable ? undefined : (r?.error ?? "The draft was unusable after a retry, so it was not saved."),
  };
}
