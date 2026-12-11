/**
 * dispatch-agent-events: the always-on half of the agents.
 *
 * Database triggers (drizzle 0136) write an agent_events row the moment a
 * reply, a bounce or a deliverability alert is stored. pg_cron calls this
 * every minute while any are due. Each event goes to the agent whose job it
 * is:
 *
 *  - reply_received: the reply agent runs its reply phase now, through
 *    agent-run, with the same grounding and spam checks as a scheduled run.
 *    The account agent mode decides the send: approval drafts the answer,
 *    full autonomy sends it. The request body cannot choose. One run per
 *    user covers every reply that arrived together.
 *    At most one wave of users per call, and only while a full run still fits
 *    inside the cron's deadline. The rest go back to pending without an
 *    attempt spent, because a killed call used to fail them untried.
 *  - bounce: a hard bounce with a 5xx code, or a block, stops that lead's
 *    follow-ups (active enrollments and anything still scheduled) and marks
 *    the lead bounced. A hard label with a 4xx or no code does not.
 *  - deliverability_alert: a critical "this mailbox cannot send" alert pauses
 *    that mailbox. The same alert raised for a domain, with no mailbox id,
 *    pauses this user's active mailboxes on that domain. Rate alerts only
 *    hold new sends (agent-mission-runner). The scan that inserted the alert
 *    already notified; this does not notify again.
 *
 * Every action is written to agent_actions under the agent that took it, once
 * per event, so a retry does not add a second row. Nothing here sends mail
 * itself.
 */
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@^2.76.1";
import { corsHeaders, requireServiceRole } from "../_shared/internal-auth.ts";
import { channelReplyTriage, CHANNEL_NOT_INTERESTED_FROM } from "../_shared/channel-steps.ts";
import {
  channelReplyMessages,
  cleanChannelDraft,
  queueAgentChannelAction,
  shouldDraftChannelReply,
  type ThreadLine,
} from "../_shared/channel-agent.ts";
import { accountAutonomy } from "../_shared/account-autonomy.ts";
import { resolveAgentTier } from "../_shared/agent-tier-scope.ts";
import { AI_FAST, aiFetch } from "../_shared/ai-provider.ts";
import {
  type AgentBuild,
  DISPATCH_BUDGET_MS,
  agentPauseReason,
  alertPausesDomain,
  alertPausesMailbox,
  attemptsAfterRelease,
  bounceStopsLead,
  exactEmailIlikePattern,
  hasTimeForQuickWork,
  isTimeoutError,
  onDomain,
  partitionReplyUsers,
  pausedMailboxIds,
  pickDeliverabilityAgent,
  pickReplyAgent,
  replyRunTimeoutMs,
  retryAt,
  retryAtAfterTimeout,
  sameEmail,
} from "../_shared/agent-events.ts";

type AgentEvent = {
  id: string;
  user_id: string;
  kind: "reply_received" | "bounce" | "deliverability_alert" | "channel_reply_received";
  ref_id: string;
  payload: Record<string, unknown> | null;
  attempts: number;
  result: Record<string, unknown> | null;
};

type DbError = { message: string } | null;

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

function dbOrThrow(error: DbError, what: string) {
  if (error) throw new Error(`${what}: ${error.message}`);
}

async function finish(
  admin: SupabaseClient,
  ids: string[],
  status: "done" | "skipped" | "failed",
  result: Record<string, unknown>,
  agentId?: string | null,
) {
  if (!ids.length) return;
  const patch: Record<string, unknown> = {
    status,
    result,
    processed_at: new Date().toISOString(),
  };
  // Undefined means "leave the agent that already recorded this event". A
  // retry that only closes the row must not wipe that.
  if (agentId !== undefined) patch.agent_config_id = agentId;
  const { error } = await admin.from("agent_events").update(patch).in("id", ids);
  dbOrThrow(error, "agent_events");
}

/** Put events back for a later try, or fail them once out of tries. */
async function retryLater(admin: SupabaseClient, events: AgentEvent[], error: string, timedOut = false) {
  for (const ev of events) {
    const at = timedOut ? retryAtAfterTimeout(ev.attempts) : retryAt(ev.attempts);
    const paused = pausedMailboxIds(ev.result);
    const result = paused.length ? { error, paused_mailbox_ids: paused } : { error };
    if (at) {
      const { error: updErr } = await admin.from("agent_events").update({
        status: "pending",
        not_before: at,
        result,
      }).eq("id", ev.id);
      if (updErr) console.error(`[dispatch-agent-events] retry ${ev.id}: ${updErr.message}`);
    } else {
      try {
        await finish(admin, [ev.id], "failed", result);
      } catch (e) {
        console.error(`[dispatch-agent-events] fail ${ev.id}: ${(e as Error).message}`);
      }
    }
  }
}

/**
 * Claimed events this call did not start. The claim already incremented
 * attempts; put that back so a deadline, not a failure, is what happened.
 */
async function releaseUnstarted(admin: SupabaseClient, events: AgentEvent[]) {
  for (const ev of events) {
    const { error } = await admin.from("agent_events").update({
      status: "pending",
      attempts: attemptsAfterRelease(ev.attempts),
      claimed_at: null,
    }).eq("id", ev.id).eq("status", "processing");
    if (error) console.error(`[dispatch-agent-events] release ${ev.id}: ${error.message}`);
  }
}

async function loadBuilds(admin: SupabaseClient, userId: string): Promise<AgentBuild[]> {
  const { data, error } = await admin
    .from("agent_configs")
    .select("id, agent_name, role, enabled, is_primary, allowed_tools")
    .eq("user_id", userId)
    .order("is_primary", { ascending: false })
    .order("created_at", { ascending: true });
  dbOrThrow(error, "agent_configs");
  return (data ?? []) as AgentBuild[];
}

async function eventActionExists(
  admin: SupabaseClient,
  userId: string,
  eventId: string,
  actionType: string,
): Promise<boolean> {
  const { data, error } = await admin
    .from("agent_actions")
    .select("id")
    .eq("user_id", userId)
    .eq("action_type", actionType)
    .contains("metadata", { event_id: eventId })
    .limit(1);
  dbOrThrow(error, "agent_actions");
  return (data ?? []).length > 0;
}

async function recordEventAction(
  admin: SupabaseClient,
  userId: string,
  eventId: string,
  actionType: string,
  row: Record<string, unknown>,
) {
  if (await eventActionExists(admin, userId, eventId, actionType)) return;
  const { error } = await admin.from("agent_actions").insert(row);
  dbOrThrow(error, "agent_actions");
}

async function handleReplies(
  admin: SupabaseClient,
  supabaseUrl: string,
  serviceKey: string,
  userId: string,
  events: AgentEvent[],
  timeoutMs: number,
) {
  const ids = events.map((e) => e.id);
  const agent = pickReplyAgent(await loadBuilds(admin, userId));
  if (!agent) {
    await finish(admin, ids, "skipped", { reason: "No enabled agent handles replies." });
    return;
  }
  let res: Response;
  try {
    res = await fetch(`${supabaseUrl}/functions/v1/agent-run`, {
      method: "POST",
      headers: { Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json" },
      body: JSON.stringify({ trigger: "event", phases: "replies", userId, agentId: agent.id }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (e) {
    const message = (e as Error).message;
    await retryLater(admin, events, `agent-run unreachable: ${message}`.slice(0, 300), isTimeoutError(message) || (e as Error).name === "TimeoutError");
    return;
  }
  const payload = await res.json().catch(() => ({})) as Record<string, unknown>;
  // 503: another run holds the user's durable run. Try again shortly.
  if (res.status === 503 || res.status >= 500) {
    await retryLater(admin, events, String(payload.error ?? `agent-run ${res.status}`).slice(0, 300));
    return;
  }
  if (!res.ok || payload.success === false) {
    await finish(admin, ids, "skipped", {
      reason: String(payload.message ?? payload.error ?? `agent-run ${res.status}`).slice(0, 300),
    }, agent.id);
    return;
  }
  await finish(admin, ids, "done", {
    agent: agent.agent_name ?? null,
    repliesProcessed: payload.repliesProcessed ?? null,
    repliesSent: payload.repliesSent ?? null,
    pendingApprovals: payload.pendingApprovals ?? null,
    meetingsBooked: payload.meetingsBooked ?? null,
  }, agent.id);
}

async function handleBounce(admin: SupabaseClient, ev: AgentEvent) {
  if (await eventActionExists(admin, ev.user_id, ev.id, "lead_stopped")) {
    await finish(admin, [ev.id], "done", { already_recorded: true });
    return;
  }
  const p = ev.payload ?? {};
  const bounceType = String(p.bounce_type ?? "");
  const smtpCode = p.smtp_code == null ? null : String(p.smtp_code);
  if (!bounceStopsLead(bounceType, smtpCode)) {
    const hardish = bounceType.toLowerCase() === "hard" || bounceType.toLowerCase() === "permanent";
    await finish(admin, [ev.id], "skipped", {
      reason: hardish
        ? "A hard bounce without a 5xx code does not prove the address is bad."
        : `A ${bounceType || "soft"} bounce does not stop the lead.`,
    });
    return;
  }
  const toEmail = String(p.to_email ?? "").trim().toLowerCase();
  let leadId: string | null = null;
  if (typeof p.sent_email_id === "string") {
    const { data, error } = await admin.from("sent_emails").select("lead_id").eq("id", p.sent_email_id).eq("user_id", ev.user_id).maybeSingle();
    dbOrThrow(error, "sent_emails");
    leadId = (data as { lead_id?: string | null } | null)?.lead_id ?? null;
  }
  if (!leadId && toEmail) {
    const { data, error } = await admin
      .from("leads")
      .select("id, contact_email")
      .eq("user_id", ev.user_id)
      .ilike("contact_email", exactEmailIlikePattern(toEmail))
      .order("id", { ascending: true })
      .limit(5);
    dbOrThrow(error, "leads");
    const rows = (data ?? []) as { id?: string; contact_email?: string | null }[];
    const match = rows
      .filter((row) => sameEmail(row.contact_email, toEmail) && typeof row.id === "string")
      .sort((a, b) => String(a.id).localeCompare(String(b.id)))[0];
    leadId = match?.id ?? null;
  }
  if (!leadId) {
    await finish(admin, [ev.id], "skipped", { reason: "The bounced address is not a saved lead." });
    return;
  }

  const now = new Date().toISOString();
  const { data: stopped, error: enrollmentErr } = await admin
    .from("sequence_enrollments")
    .update({ status: "bounced", next_action_at: null, paused_reason: "Their address bounced.", updated_at: now })
    .eq("user_id", ev.user_id)
    .eq("lead_id", leadId)
    .in("status", ["active", "paused"])
    .select("id");
  dbOrThrow(enrollmentErr, "sequence_enrollments");
  const { data: cancelled, error: sentErr } = await admin
    .from("sent_emails")
    .update({ status: "cancelled", error_message: "Not sent: this lead's address bounced." })
    .eq("user_id", ev.user_id)
    .eq("lead_id", leadId)
    .in("status", ["scheduled", "pending"])
    .select("id");
  dbOrThrow(sentErr, "sent_emails");
  const { error: leadErr } = await admin
    .from("leads")
    .update({ pipeline_stage: "bounced" })
    .eq("id", leadId)
    .eq("user_id", ev.user_id)
    .in("pipeline_stage", ["new", "contacted", "no_response"]);
  dbOrThrow(leadErr, "leads");

  const enrollments = (stopped ?? []).length;
  const unsent = (cancelled ?? []).length;
  const agent = pickDeliverabilityAgent(await loadBuilds(admin, ev.user_id));
  const what = [
    enrollments ? `stopped ${enrollments === 1 ? "their follow-ups" : `${enrollments} sequences`}` : null,
    unsent ? `cancelled ${unsent} scheduled email${unsent === 1 ? "" : "s"}` : null,
  ].filter(Boolean).join(" and ") || "marked the lead bounced";
  await recordEventAction(admin, ev.user_id, ev.id, "lead_stopped", {
    user_id: ev.user_id,
    agent_config_id: agent?.id ?? null,
    sent_email_id: typeof p.sent_email_id === "string" ? p.sent_email_id : null,
    action_type: "lead_stopped",
    status: "completed",
    prospect_email: toEmail || null,
    description: `${toEmail || "A lead"} bounced (${bounceType}), so I ${what}.`,
    metadata: { phase: "event", event_id: ev.id, lead_id: leadId, enrollments_stopped: enrollments, emails_cancelled: unsent },
  });
  await finish(admin, [ev.id], "done", { lead_id: leadId, enrollments_stopped: enrollments, emails_cancelled: unsent }, agent?.id ?? null);
}

async function pauseActiveMailboxes(
  admin: SupabaseClient,
  userId: string,
  ids: string[],
  reason: string,
): Promise<string[]> {
  if (!ids.length) return [];
  const { data, error } = await admin
    .from("sending_accounts")
    .update({ status: "paused", paused_reason: reason, updated_at: new Date().toISOString() })
    .in("id", ids)
    .eq("user_id", userId)
    .eq("status", "active")
    .select("id");
  dbOrThrow(error, "sending_accounts");
  return ((data ?? []) as { id?: string }[]).map((row) => row.id).filter((id): id is string => !!id);
}

/**
 * A lead wrote on WhatsApp or LinkedIn. channel-events-ingest already applied
 * the reply to the lead's sequences on every channel the moment it arrived
 * (stop, hold until a date, or nothing for an auto-reply). This labels the
 * message for the inbox and moves the lead's stage on an unsubscribe.
 * Drafting an answer on the same channel comes with the inbox work
 * (multichannel part 4); until then the reply waits in the inbox for the owner.
 */
async function handleChannelReply(admin: SupabaseClient, ev: AgentEvent) {
  const { data: msg, error } = await admin
    .from("channel_messages")
    .select("id, user_id, lead_id, channel, body_text, classification")
    .eq("id", ev.ref_id)
    .maybeSingle();
  dbOrThrow(error, "channel_messages");
  if (!msg) {
    await finish(admin, [ev.id], "skipped", { reason: "The message is gone." });
    return;
  }
  const triage = channelReplyTriage(String(msg.body_text ?? ""));
  if (!msg.classification) {
    const { error: labelError } = await admin
      .from("channel_messages").update({ classification: triage.label }).eq("id", msg.id).is("classification", null);
    dbOrThrow(labelError, "channel_messages label");
  }
  // Only early stages move. A meeting, a qualified deal or a win stays where
  // the owner put it; "not interested" used to overwrite those unconditionally.
  if (triage.label === "unsubscribe" || triage.label === "not_interested") {
    const { error: stageError } = await admin.from("leads").update({ pipeline_stage: "not_interested" })
      .eq("id", msg.lead_id).eq("user_id", msg.user_id)
      .in("pipeline_stage", [...CHANNEL_NOT_INTERESTED_FROM]);
    dbOrThrow(stageError, "leads stage");
  }
  let drafted: Record<string, unknown> = {};
  if (shouldDraftChannelReply(triage.triage)) {
    try {
      drafted = await draftChannelReply(admin, ev, msg as ChannelMsg);
    } catch (e) {
      // The label and stage above are already saved; a failed draft is
      // retried as an event, and a retried draft returns the first one.
      throw new Error(`channel draft: ${(e as Error).message}`.slice(0, 280));
    }
  }
  await finish(admin, [ev.id], "done", { channel: msg.channel, label: triage.label, ...drafted });
}

type ChannelMsg = { id: string; user_id: string; lead_id: string; channel: "whatsapp" | "linkedin"; body_text: string | null };

/**
 * A lead wrote back on WhatsApp or LinkedIn. The reply agent drafts the answer
 * from the thread; on Full autonomy it goes out after that agent's delay, on
 * Ask before acting it waits as a draft on the lead's timeline.
 */
async function draftChannelReply(admin: SupabaseClient, ev: AgentEvent, msg: ChannelMsg): Promise<Record<string, unknown>> {
  if (await eventActionExists(admin, ev.user_id, ev.id, "channel_reply_drafted")) return { already_drafted: true };
  const agent = pickReplyAgent(await loadBuilds(admin, ev.user_id));
  if (!agent) return { drafted: false, reason: "No agent handles replies." };

  const [{ data: profile, error: profileErr }, tier, { data: cfg }, { data: lead }, { data: thread, error: threadErr }] = await Promise.all([
    admin.from("profiles").select("agent_autonomy, business_description").eq("id", ev.user_id).maybeSingle(),
    resolveAgentTier(admin as never, ev.user_id).catch(() => null),
    admin.from("agent_configs").select("company_context, reply_delay_minutes").eq("id", agent.id).maybeSingle(),
    admin.from("leads").select("contact_name, company_name").eq("id", msg.lead_id).eq("user_id", ev.user_id).maybeSingle(),
    admin.from("channel_messages").select("direction, body_text, occurred_at")
      .eq("user_id", ev.user_id).eq("lead_id", msg.lead_id).eq("channel", msg.channel)
      .order("occurred_at", { ascending: false }).limit(12),
  ]);
  dbOrThrow(threadErr, "channel_messages thread");
  const autonomous = accountAutonomy({
    tier,
    profileAutonomy: (profile as { agent_autonomy?: string } | null)?.agent_autonomy,
    profileReadFailed: Boolean(profileErr),
    tierReadFailed: tier == null,
  }) === "autonomous";

  const kind = msg.channel === "whatsapp" ? "whatsapp_message" as const : "linkedin_dm" as const;
  const res = await aiFetch("dispatch-agent-events", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      model: AI_FAST,
      temperature: 0.4,
      messages: channelReplyMessages({
        channel: msg.channel,
        leadName: (lead as { contact_name?: string } | null)?.contact_name ?? null,
        company: (lead as { company_name?: string } | null)?.company_name ?? null,
        senderContext: (cfg as { company_context?: string } | null)?.company_context
          ?? (profile as { business_description?: string } | null)?.business_description ?? null,
        thread: [...((thread ?? []) as ThreadLine[])].reverse(),
      }),
    }),
  }, { fn: "dispatch-agent-events", userId: ev.user_id });
  if (!res.ok) throw new Error(`AI ${res.status}`);
  const payload = await res.json() as { choices?: { message?: { content?: string } }[] };
  const text = cleanChannelDraft(payload.choices?.[0]?.message?.content ?? "", kind);
  if (!text) return { drafted: false, reason: "The draft was not usable." };

  const queued = await queueAgentChannelAction(admin, {
    userId: ev.user_id,
    leadId: msg.lead_id,
    kind,
    body: text,
    autonomous,
    delayMinutes: Number((cfg as { reply_delay_minutes?: number } | null)?.reply_delay_minutes ?? 15),
  });
  if ("error" in queued) return { drafted: false, reason: queued.error };
  const where = msg.channel === "whatsapp" ? "WhatsApp" : "LinkedIn";
  await recordEventAction(admin, ev.user_id, ev.id, "channel_reply_drafted", {
    user_id: ev.user_id,
    agent_config_id: agent.id,
    action_type: "channel_reply_drafted",
    status: "completed",
    description: autonomous
      ? `Replied on ${where} to ${(lead as { contact_name?: string } | null)?.contact_name ?? "a lead"}. It goes out shortly unless you cancel it on the lead.`
      : `Drafted a ${where} reply to ${(lead as { contact_name?: string } | null)?.contact_name ?? "a lead"}. Send or cancel it on the lead.`,
    metadata: { event_id: ev.id, lead_id: msg.lead_id, channel_action_id: queued.action_id, channel: msg.channel },
  });
  return { drafted: true, channel_action_id: queued.action_id, status: queued.status };
}

async function handleAlert(admin: SupabaseClient, ev: AgentEvent) {
  if (await eventActionExists(admin, ev.user_id, ev.id, "mailbox_paused")) {
    await finish(admin, [ev.id], "done", { already_recorded: true });
    return;
  }
  const remembered = pausedMailboxIds(ev.result);
  const p = ev.payload ?? {};
  const alert = {
    alert_type: String(p.alert_type ?? ""),
    severity: String(p.severity ?? ""),
    sending_account_id: typeof p.sending_account_id === "string" ? p.sending_account_id : null,
    domain: typeof p.domain === "string" ? p.domain : null,
  };
  const agent = pickDeliverabilityAgent(await loadBuilds(admin, ev.user_id));
  const reason = agentPauseReason(alert.alert_type);
  const label = alert.alert_type.replace(/_/g, " ");

  const logPause = async (pausedIds: string[], emails: string[]) => {
    const one = pausedIds.length === 1;
    const who = emails.length === 1
      ? emails[0]
      : pausedIds.length > 1
      ? `${pausedIds.length} mailboxes${alert.domain ? ` on ${alert.domain}` : ""}`
      : alert.domain
      ? `Mailboxes on ${alert.domain}`
      : "A mailbox";
    await recordEventAction(admin, ev.user_id, ev.id, "mailbox_paused", {
      user_id: ev.user_id,
      agent_config_id: agent?.id ?? null,
      action_type: "mailbox_paused",
      status: "completed",
      description: `${who} had a critical ${label} alert, so I paused sending from ${one ? "it" : "them"}. Turn ${one ? "it" : "them"} back on in Deliverability once it is fixed.`,
      metadata: {
        phase: "event",
        event_id: ev.id,
        alert_id: ev.ref_id,
        sending_account_id: pausedIds.length === 1 ? pausedIds[0] : null,
        sending_account_ids: pausedIds,
        domain: alert.domain,
      },
    });
    // The scan that inserted the alert already told the user. A second push
    // is the same problem again. The action row is the record that sending stopped.
    await finish(admin, [ev.id], "done", { paused_mailboxes: pausedIds }, agent?.id ?? null);
  };

  if (remembered.length) {
    const { data, error } = await admin
      .from("sending_accounts")
      .select("id, email")
      .in("id", remembered)
      .eq("user_id", ev.user_id);
    dbOrThrow(error, "sending_accounts");
    const rows = (data ?? []) as { id?: string; email?: string | null }[];
    const emails = rows.map((row) => row.email).filter((email): email is string => !!email);
    await logPause(remembered, emails);
    return;
  }

  const pausesOne = alertPausesMailbox(alert);
  const pausesDomain = alertPausesDomain(alert);
  if (!pausesOne && !pausesDomain) {
    await finish(admin, [ev.id], "skipped", {
      reason: "Not a mailbox outage. New sends wait for approval while the alert is open; replies continue.",
    });
    return;
  }

  let targets: { id: string; email: string | null }[] = [];
  if (pausesOne) {
    const { data: mailbox, error } = await admin
      .from("sending_accounts")
      .select("id, email, status")
      .eq("id", alert.sending_account_id!)
      .eq("user_id", ev.user_id)
      .maybeSingle();
    dbOrThrow(error, "sending_accounts");
    const box = mailbox as { id: string; email?: string | null; status?: string | null } | null;
    if (!box || box.status !== "active") {
      await finish(admin, [ev.id], "skipped", { reason: "That mailbox is not active." });
      return;
    }
    targets = [{ id: box.id, email: box.email ?? null }];
  } else {
    const { data, error } = await admin
      .from("sending_accounts")
      .select("id, email")
      .eq("user_id", ev.user_id)
      .eq("status", "active");
    dbOrThrow(error, "sending_accounts");
    targets = ((data ?? []) as { id?: string; email?: string | null }[])
      .filter((row) => typeof row.id === "string" && onDomain(row.email, alert.domain))
      .map((row) => ({ id: row.id as string, email: row.email ?? null }));
    if (!targets.length) {
      await finish(admin, [ev.id], "skipped", { reason: "No active mailbox on that domain." });
      return;
    }
  }

  const pausedIds = await pauseActiveMailboxes(admin, ev.user_id, targets.map((t) => t.id), reason);
  if (!pausedIds.length) {
    await finish(admin, [ev.id], "skipped", { reason: "That mailbox is not active." });
    return;
  }
  const pausedSet = new Set(pausedIds);
  const emails = targets.filter((t) => pausedSet.has(t.id) && t.email).map((t) => t.email as string);
  ev.result = { ...(ev.result ?? {}), paused_mailbox_ids: pausedIds };
  const { error: markErr } = await admin.from("agent_events").update({
    result: ev.result,
  }).eq("id", ev.id);
  dbOrThrow(markErr, "agent_events");
  await logPause(pausedIds, emails);
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const authFail = requireServiceRole(req);
  if (authFail) return authFail;

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(supabaseUrl, serviceKey);
  const body = await req.json().catch(() => ({})) as { batch?: number };
  const startedAt = Date.now();
  const timeLeft = () => DISPATCH_BUDGET_MS - (Date.now() - startedAt);

  const { data, error } = await admin.rpc("claim_agent_events", { p_limit: Number(body.batch ?? 25) });
  if (error) return json({ error: error.message }, 500);
  const events = (data ?? []) as AgentEvent[];
  if (!events.length) return json({ claimed: 0 });

  // Replies: one reply-phase run per user, covering every reply in the batch.
  const repliesByUser = new Map<string, AgentEvent[]>();
  const others: AgentEvent[] = [];
  for (const ev of events) {
    if (ev.kind === "reply_received") {
      repliesByUser.set(ev.user_id, [...(repliesByUser.get(ev.user_id) ?? []), ev]);
    } else {
      others.push(ev);
    }
  }

  const unstarted = new Map(events.map((ev) => [ev.id, ev]));
  const started = (list: AgentEvent[]) => {
    for (const ev of list) unstarted.delete(ev.id);
  };

  try {
    for (const ev of others) {
      if (!hasTimeForQuickWork(timeLeft())) continue;
      started([ev]);
      try {
        if (ev.kind === "bounce") await handleBounce(admin, ev);
        else if (ev.kind === "deliverability_alert") await handleAlert(admin, ev);
        else if (ev.kind === "channel_reply_received") await handleChannelReply(admin, ev);
        else await finish(admin, [ev.id], "skipped", { reason: "Unknown event kind." });
      } catch (e) {
        await retryLater(admin, [ev], (e as Error).message.slice(0, 300));
      }
    }

    const users = [...repliesByUser.entries()];
    const left = timeLeft();
    const timeoutMs = replyRunTimeoutMs(left);
    const plan = partitionReplyUsers(users, left);
    if (timeoutMs != null) {
      for (const [, evs] of plan.start) started(evs);
      if (plan.start.length) {
        await Promise.allSettled(
          plan.start.map(([userId, evs]) =>
            handleReplies(admin, supabaseUrl, serviceKey, userId, evs, timeoutMs).catch((e) =>
              retryLater(admin, evs, (e as Error).message.slice(0, 300))
            )
          ),
        );
      }
    }

    const released = [...unstarted.values()];
    await releaseUnstarted(admin, released);
    for (const ev of released) unstarted.delete(ev.id);
    return json({
      claimed: events.length,
      replyUsers: plan.start.length,
      released: released.length,
      other: others.length,
    });
  } finally {
    const leftover = [...unstarted.values()];
    if (leftover.length) await releaseUnstarted(admin, leftover);
  }
});
