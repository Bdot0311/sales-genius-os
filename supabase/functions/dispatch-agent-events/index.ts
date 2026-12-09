/**
 * dispatch-agent-events: the always-on half of the agents.
 *
 * Database triggers (drizzle 0136) write an agent_events row the moment a
 * reply, a bounce or a deliverability alert is stored. pg_cron calls this
 * every minute while any are due. Each event goes to the agent whose job it
 * is:
 *
 *  - reply_received: the reply agent runs its reply phase now, through
 *    agent-run, with the same grounding, spam checks and approval mode as a
 *    scheduled run. Approval mode drafts the answer for approval; autopilot
 *    sends it. One run per user covers every reply that arrived together.
 *  - bounce: a hard bounce or block stops that lead's follow-ups (active
 *    enrollments and anything still scheduled) and marks the lead bounced.
 *  - deliverability_alert: a critical "this mailbox cannot send" alert pauses
 *    that mailbox. Rate alerts only hold new sends (agent-mission-runner).
 *
 * Every action is written to agent_actions under the agent that took it, so
 * it shows in the agent's history. Nothing here sends mail itself.
 */
import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient, type SupabaseClient } from "npm:@supabase/supabase-js@^2.76.1";
import { corsHeaders, requireServiceRole } from "../_shared/internal-auth.ts";
import { notifyDeliverabilityAlert } from "../_shared/notify-events.ts";
import {
  type AgentBuild,
  alertPausesMailbox,
  bounceStopsLead,
  pickDeliverabilityAgent,
  pickReplyAgent,
  retryAt,
} from "../_shared/agent-events.ts";

type AgentEvent = {
  id: string;
  user_id: string;
  kind: "reply_received" | "bounce" | "deliverability_alert";
  ref_id: string;
  payload: Record<string, unknown> | null;
  attempts: number;
};

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

async function finish(
  admin: SupabaseClient,
  ids: string[],
  status: "done" | "skipped" | "failed",
  result: Record<string, unknown>,
  agentId: string | null = null,
) {
  if (!ids.length) return;
  await admin.from("agent_events").update({
    status,
    result,
    agent_config_id: agentId,
    processed_at: new Date().toISOString(),
  }).in("id", ids);
}

/** Put events back for a later try, or fail them once out of tries. */
async function retryLater(admin: SupabaseClient, events: AgentEvent[], error: string) {
  for (const ev of events) {
    const at = retryAt(ev.attempts);
    if (at) {
      await admin.from("agent_events").update({ status: "pending", not_before: at, result: { error } }).eq("id", ev.id);
    } else {
      await finish(admin, [ev.id], "failed", { error });
    }
  }
}

async function loadBuilds(admin: SupabaseClient, userId: string): Promise<AgentBuild[]> {
  const { data } = await admin
    .from("agent_configs")
    .select("id, agent_name, role, enabled, is_primary, allowed_tools")
    .eq("user_id", userId)
    .order("is_primary", { ascending: false })
    .order("created_at", { ascending: true });
  return (data ?? []) as AgentBuild[];
}

async function handleReplies(
  admin: SupabaseClient,
  supabaseUrl: string,
  serviceKey: string,
  userId: string,
  events: AgentEvent[],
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
    });
  } catch (e) {
    await retryLater(admin, events, `agent-run unreachable: ${(e as Error).message}`.slice(0, 300));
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
  const p = ev.payload ?? {};
  const bounceType = String(p.bounce_type ?? "");
  if (!bounceStopsLead(bounceType)) {
    await finish(admin, [ev.id], "skipped", { reason: `A ${bounceType || "soft"} bounce does not stop the lead.` });
    return;
  }
  const toEmail = String(p.to_email ?? "").trim().toLowerCase();
  let leadId: string | null = null;
  if (typeof p.sent_email_id === "string") {
    const { data } = await admin.from("sent_emails").select("lead_id").eq("id", p.sent_email_id).eq("user_id", ev.user_id).maybeSingle();
    leadId = (data as { lead_id?: string | null } | null)?.lead_id ?? null;
  }
  if (!leadId && toEmail) {
    const { data } = await admin.from("leads").select("id").eq("user_id", ev.user_id).ilike("contact_email", toEmail).limit(1);
    leadId = ((data ?? [])[0] as { id?: string } | undefined)?.id ?? null;
  }
  if (!leadId) {
    await finish(admin, [ev.id], "skipped", { reason: "The bounced address is not a saved lead." });
    return;
  }

  const now = new Date().toISOString();
  const { data: stopped } = await admin
    .from("sequence_enrollments")
    .update({ status: "bounced", next_action_at: null, paused_reason: "Their address bounced.", updated_at: now })
    .eq("user_id", ev.user_id)
    .eq("lead_id", leadId)
    .in("status", ["active", "paused"])
    .select("id");
  const { data: cancelled } = await admin
    .from("sent_emails")
    .update({ status: "cancelled", error_message: "Not sent: this lead's address bounced." })
    .eq("user_id", ev.user_id)
    .eq("lead_id", leadId)
    .in("status", ["scheduled", "pending"])
    .select("id");
  await admin
    .from("leads")
    .update({ pipeline_stage: "bounced" })
    .eq("id", leadId)
    .eq("user_id", ev.user_id)
    .in("pipeline_stage", ["new", "contacted", "no_response"]);

  const enrollments = (stopped ?? []).length;
  const unsent = (cancelled ?? []).length;
  const agent = pickDeliverabilityAgent(await loadBuilds(admin, ev.user_id));
  const what = [
    enrollments ? `stopped ${enrollments === 1 ? "their follow-ups" : `${enrollments} sequences`}` : null,
    unsent ? `cancelled ${unsent} scheduled email${unsent === 1 ? "" : "s"}` : null,
  ].filter(Boolean).join(" and ") || "marked the lead bounced";
  await admin.from("agent_actions").insert({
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

async function handleAlert(admin: SupabaseClient, ev: AgentEvent) {
  const p = ev.payload ?? {};
  const alert = {
    alert_type: String(p.alert_type ?? ""),
    severity: String(p.severity ?? ""),
    sending_account_id: typeof p.sending_account_id === "string" ? p.sending_account_id : null,
  };
  if (!alertPausesMailbox(alert)) {
    await finish(admin, [ev.id], "skipped", {
      reason: "Not a mailbox outage. New sends wait for approval while the alert is open; replies continue.",
    });
    return;
  }
  const { data: mailbox } = await admin
    .from("sending_accounts")
    .select("id, email, status")
    .eq("id", alert.sending_account_id!)
    .eq("user_id", ev.user_id)
    .maybeSingle();
  const box = mailbox as { id: string; email?: string | null; status?: string | null } | null;
  if (!box || box.status !== "active") {
    await finish(admin, [ev.id], "skipped", { reason: "That mailbox is not active." });
    return;
  }
  const label = alert.alert_type.replace(/_/g, " ");
  await admin
    .from("sending_accounts")
    .update({ status: "paused", paused_reason: `Paused by your agent: ${label} alert.`, updated_at: new Date().toISOString() })
    .eq("id", box.id)
    .eq("user_id", ev.user_id)
    .eq("status", "active");
  const agent = pickDeliverabilityAgent(await loadBuilds(admin, ev.user_id));
  await admin.from("agent_actions").insert({
    user_id: ev.user_id,
    agent_config_id: agent?.id ?? null,
    action_type: "mailbox_paused",
    status: "completed",
    description: `${box.email ?? "A mailbox"} had a critical ${label} alert, so I paused sending from it. Turn it back on in Deliverability once it is fixed.`,
    metadata: { phase: "event", event_id: ev.id, alert_id: ev.ref_id, sending_account_id: box.id },
  });
  await notifyDeliverabilityAlert(ev.user_id, {
    alertType: alert.alert_type,
    title: `Paused ${box.email ?? "a mailbox"}`,
    detail: `A critical ${label} alert. Your agent stopped sending from it until it is fixed.`,
  });
  await finish(admin, [ev.id], "done", { paused_mailbox: box.id }, agent?.id ?? null);
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  const authFail = requireServiceRole(req);
  if (authFail) return authFail;

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(supabaseUrl, serviceKey);
  const body = await req.json().catch(() => ({})) as { batch?: number };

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

  for (const ev of others) {
    try {
      if (ev.kind === "bounce") await handleBounce(admin, ev);
      else if (ev.kind === "deliverability_alert") await handleAlert(admin, ev);
      else await finish(admin, [ev.id], "skipped", { reason: "Unknown event kind." });
    } catch (e) {
      await retryLater(admin, [ev], (e as Error).message.slice(0, 300));
    }
  }

  // Reply runs take a while; run up to four users at a time.
  const users = [...repliesByUser.entries()];
  for (let i = 0; i < users.length; i += 4) {
    await Promise.allSettled(
      users.slice(i, i + 4).map(([userId, evs]) =>
        handleReplies(admin, supabaseUrl, serviceKey, userId, evs).catch((e) =>
          retryLater(admin, evs, (e as Error).message.slice(0, 300))
        )
      ),
    );
  }

  return json({ claimed: events.length, replyUsers: users.length, other: others.length });
});
