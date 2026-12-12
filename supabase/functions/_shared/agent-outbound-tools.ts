// Agent tools for the outbound areas that had no agent coverage: ICP,
// sequences/enrollments, inbox triage, mailboxes and deliverability, templates,
// objections, campaign briefs and performance stats.
//
// Every tool here is registered in agent-tool-scope.ts and the custom-build UI
// (src/components/agent/AgentRoles.ts). src/lib/agent-tool-coverage.test.ts fails
// if a tool is defined in one place and not the others.

import { LOW_CONFIDENCE, OUTCOME_LABELS, isOutcomeLabel } from "./reply-labels.ts";
import { toSignalFacts, type SignalEventRow } from "./signal-facts.ts";
import { AGENT_CHANNEL_KINDS, queueAgentChannelAction, type AgentChannelKind } from "./channel-agent.ts";
import { allowedActions, clampDailyCap } from "./visitor-automation.ts";
import { featureEnabled, VISITOR_FLAG } from "./visitor-identity.ts";
import {
  AGENT_MISSIONS_FLAG,
  canEditMission,
  clampLeadCap,
  clampSendCap,
  clampSpendCap,
  nextRunAt,
  normalizeDays,
  parseClock,
  safeTimeZone,
  type MissionActor,
} from "./agent-mission-logic.ts";

type Admin = { from: (t: string) => any };
type ToolEvent = { name: string; label: string; status: "ok" | "error"; detail?: string };

const fn = (name: string, description: string, properties: Record<string, unknown> = {}, required: string[] = []) => ({
  type: "function",
  function: { name, description, parameters: { type: "object", properties, required } },
});
const str = { type: "string" };
const num = { type: "number" };
const strList = { type: "array", items: { type: "string" } };

const ICP_FIELDS = [
  "name", "industries", "target_titles", "seniority_levels", "geographies", "departments",
  "company_size_min", "company_size_max", "pain_points", "buying_signals", "intent_keywords",
  "exclude_industries", "exclude_titles", "exclude_domains", "exclude_geographies", "disqualifiers", "notes",
];
const BRIEF_FIELDS = ["name", "offer", "proof", "pain_by_persona", "forbidden_claims", "replaces"];
const TEMPLATE_FIELDS = ["name", "goal", "suggested_subject", "trigger_context", "social_proof"];
const OBJECTION_FIELDS = ["label", "type", "competitor_name", "talk_track", "positioning", "proof_points", "do_not_say", "trigger_terms", "strengths", "weaknesses"];
const REPLY_CLASSES = ["interested", "meeting_request", "not_interested", "objection", "out_of_office", "referral", "unsubscribe", "question", "other"];

export const OUTBOUND_TOOL_DEFS = [
  fn("list_icp_profiles", "List the account's ICP (ideal customer profile) definitions."),
  /*
   * Signals had no agent tooling at all. Ninety-four tools were registered and
   * not one of them could read `signal_events` or ask a detector to look
   * again, so an agent asked "why now for this company" had to answer from the
   * lead record — the standing description — while the dated, sourced evidence
   * sat in a table it could not see. `AGENTS.md` exists to stop exactly that.
   *
   * Read and refresh, the pair that rule asks for. Refresh covers hiring only,
   * because the news and tech detectors spend a third-party credit per
   * uncached lookup and an agent should not be able to spend those in a loop.
   */
  fn("list_signals", "Read the detected buying signals for a lead: hiring, funding, tech-stack changes and news, each with its date, source and weight. This is the dated evidence an email can open on, as opposed to the lead's standing description.", {
    lead_id: str, limit: num,
  }, ["lead_id"]),
  fn("refresh_signals", "Re-read a lead's public job board now and record any new hiring signal. Free and safe to call; it reads public ATS boards and spends no credits. Does not refresh news or tech-stack signals, which cost credits per lookup.", {
    lead_id: str,
  }, ["lead_id"]),
  fn("update_icp_profile", "Edit an ICP profile: target industries, titles, seniority, geographies, company size, pains, signals and exclusions. Pass only fields to change; list fields replace the old list.", {
    icp_id: str, name: str, industries: strList, target_titles: strList, seniority_levels: strList, geographies: strList,
    departments: strList, company_size_min: num, company_size_max: num, pain_points: strList, buying_signals: strList,
    intent_keywords: strList, exclude_industries: strList, exclude_titles: strList, exclude_domains: strList,
    exclude_geographies: strList, disqualifiers: strList, notes: str,
  }, ["icp_id"]),
  fn("list_sequence_enrollments", "List leads enrolled in sequences with status, current step and next send time.", {
    sequence_id: str, status: { type: "string", enum: ["active", "paused", "completed", "stopped"] }, limit: num,
  }),
  fn("update_enrollment", "Pause, resume or stop one lead's sequence enrollment.", {
    enrollment_id: str, action: { type: "string", enum: ["pause", "resume", "stop"] }, reason: str,
  }, ["enrollment_id", "action"]),
  fn("update_sequence_status", "Activate or pause a whole sequence.", {
    sequence_id: str, status: { type: "string", enum: ["active", "paused", "draft"] },
  }, ["sequence_id", "status"]),
  fn("classify_reply", "Set an inbound reply's classification and/or mark it read.", {
    reply_id: str, classification: { type: "string", enum: REPLY_CLASSES }, read: { type: "boolean" },
  }, ["reply_id"]),
  fn("list_reply_labels", "List outcome labels on replies: what each reply was classified as, who labelled it (the classifier or a person), and which ones are too uncertain to trust. Use low_confidence_only to find the ones worth a human eye.", {
    sent_email_id: str, label: { type: "string", enum: [...OUTCOME_LABELS] }, low_confidence_only: { type: "boolean" }, limit: num,
  }),
  fn("set_reply_label", "Correct the outcome label on a reply. A correction always beats the classifier and is never overwritten by a re-analysis, so only set it when the reply really says so.", {
    reply_analysis_id: str, label: { type: "string", enum: [...OUTCOME_LABELS] },
    objection_type: str, note: str,
  }, ["reply_analysis_id", "label"]),
  fn("list_sending_accounts", "List connected sending mailboxes with status, daily limit, sent today, reputation score and warm-up."),
  fn("update_sending_account", "Pause or resume a sending mailbox, or change its daily send limit.", {
    account_id: str, status: { type: "string", enum: ["active", "paused"] }, daily_limit: num, reason: str,
  }, ["account_id"]),
  fn("list_deliverability_alerts", "List open deliverability alerts (blacklists, bounces, auth problems, reputation drops).", { include_resolved: { type: "boolean" } }),
  fn("resolve_deliverability_alert", "Mark a deliverability alert resolved after the cause was dealt with.", { alert_id: str }, ["alert_id"]),
  fn("list_email_templates", "List the account's saved email templates."),
  fn("save_email_template", "Create a template, or update one when template_id is given.", {
    template_id: str, name: str, goal: str, suggested_subject: str, trigger_context: str, social_proof: str,
  }),
  fn("list_objections", "List the objection and competitor library (talk tracks, positioning, do-not-say)."),
  fn("save_objection", "Create an objection/competitor entry, or update one when objection_id is given.", {
    objection_id: str, label: str, type: { type: "string", enum: ["objection", "competitor"] }, competitor_name: str,
    talk_track: str, positioning: str, proof_points: strList, do_not_say: strList, trigger_terms: strList, strengths: strList, weaknesses: strList,
  }),
  fn("list_campaign_briefs", "List campaign briefs (offer, proof, pain by persona, forbidden claims)."),
  fn("save_campaign_brief", "Create a campaign brief, or update one when brief_id is given.", {
    brief_id: str, name: str, offer: str, proof: str, pain_by_persona: str, forbidden_claims: str, replaces: str,
  }),
  fn("get_outbound_stats", "Outbound performance for the last N days: sent, failed, opened, clicked, replied and rates, overall and per sending mailbox.", { days: num }),
  fn("list_visitor_sites", "List this workspace's Visitor Intelligence sites, domains, consent mode and whether the snippet has been seen. Empty when the feature is off."),
  fn("list_visitor_companies", "List companies identified from website visits, plus Unknown visitors and the reason. Does not invent a company or a score.", {
    limit: num,
  }),
  fn("save_visitor_site", "Create or update a Visitor Intelligence site: allowed domains, consent mode, excluded paths and IPs, retention. Does not turn the feature on; an admin grant does that.", {
    site_id: str, name: str, allowed_domains: strList, consent_mode: { type: "string", enum: ["required", "not_required"] },
    excluded_paths: strList, excluded_ips: strList, retention_days: num, enabled: { type: "boolean" },
  }),
  fn("save_visitor_rule", "Create or update a visitor automation rule. Actions are find_contacts, enrich, research, score, draft and enroll. Enroll is paused until a person resumes it. There is no send action.", {
    rule_id: str, site_id: str, name: str, enabled: { type: "boolean" }, page_types: strList, event_names: strList,
    min_confidence: num, actions: strList, sequence_id: str, daily_cap: num,
  }),
  fn("list_agent_missions", "List standing agent missions, their status, caps and the latest run summary. Empty when agent missions are off for this workspace."),
  fn("save_agent_mission", "Create or update one standing mission for an agent: goal, schedule, send window and daily caps. Sends follow the account agent mode. Does not turn the feature on.", {
    mission_id: str, agent_config_id: str, icp_profile_id: str, sequence_id: str, name: str, goal: str,
    timezone: str, days_of_week: { type: "array", items: { type: "number" } },
    run_hour: num, run_minute: num, send_window_start: str, send_window_end: str,
    daily_lead_cap: num, daily_send_cap: num, daily_spend_cap_usd: num,
  }),
  fn("set_agent_mission_status", "Pause, resume or stop a standing mission.", {
    mission_id: str, status: { type: "string", enum: ["active", "paused", "stopped"] }, reason: str,
  }),
  /*
   * WhatsApp and LinkedIn (multichannel part 5). Read a lead's messages on
   * those channels, and queue one message there with the same checks as a
   * manual send. On Ask before acting the message is a draft the owner sends
   * from the lead; on Full autonomy it is queued for the gateway.
   */
  fn("list_channel_messages", "Read a lead's WhatsApp and LinkedIn conversation, oldest first, with any message still waiting to send.", {
    lead_id: str, channel: { type: "string", enum: ["whatsapp", "linkedin"] }, limit: num,
  }, ["lead_id"]),
  fn("send_channel_message", "Send one WhatsApp message, LinkedIn DM or LinkedIn invite (with an optional note of up to 300 characters) to a lead. Leave body empty and the message is written for this lead from their research and conversation, with the same fact and banned-phrase checks as email; only pass body when the user dictated the exact words. Set no_note true for an invite without a note. Needs a connected account on that channel; a first WhatsApp message needs the lead's consent. Follows the account agent mode: a draft on Ask before acting, queued on Full autonomy. draft_only true always leaves it as a draft.", {
    lead_id: str, kind: { type: "string", enum: AGENT_CHANNEL_KINDS }, body: str,
    goal: { type: "string", enum: ["introduction", "follow_up", "meeting", "after_accept"] },
    instruction: str, no_note: { type: "boolean" }, draft_only: { type: "boolean" },
  }, ["lead_id", "kind"]),
];

export const OUTBOUND_TOOL_NAMES = OUTBOUND_TOOL_DEFS.map((t) => t.function.name);

/**
 * One WhatsApp message or LinkedIn note/message from generate-channel-message,
 * as the service role. Callers check the lead belongs to the account first.
 * Only a message that passed every check comes back.
 */
export async function writeChannelCopy(
  edge: { url: string; serviceKey: string } | undefined,
  input: { lead_id: string; kind: string; goal?: string; instruction?: string; touch_number?: number },
): Promise<{ message: string } | { error: string }> {
  if (!edge?.url || !edge?.serviceKey) return { error: "Message writing is not configured" };
  try {
    const res = await fetch(`${edge.url}/functions/v1/generate-channel-message`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${edge.serviceKey}` },
      body: JSON.stringify(input),
      signal: AbortSignal.timeout(90_000),
    });
    const out = await res.json().catch(() => null) as { message?: string; quality_status?: string; quality_findings?: string[]; error?: string } | null;
    if (!res.ok) return { error: out?.error || `The message could not be written (${res.status})` };
    if (out?.quality_status !== "clear" || !out.message) {
      return { error: out?.quality_findings?.[0] ? `The message did not pass its checks: ${out.quality_findings[0]}` : "The message did not pass its checks" };
    }
    return { message: out.message };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

const pick = (args: Record<string, unknown>, fields: string[]) => {
  const out: Record<string, unknown> = {};
  for (const f of fields) if (args[f] !== undefined && args[f] !== null) out[f] = args[f];
  return out;
};

async function missionActor(admin: Admin, userId: string): Promise<MissionActor> {
  const { data, error } = await admin.from("team_members").select("role").eq("member_user_id", userId).eq("status", "active").limit(1).maybeSingle();
  if (error || !data) return "owner";
  if (data.role === "admin" || data.role === "member") return data.role;
  return "none";
}

async function missionWritesAllowed(admin: Admin, userId: string): Promise<boolean> {
  // Every plan has missions (0158): only the kill switch is checked here.
  const { data: flag } = await admin.from("feature_flags").select("is_enabled").eq("name", AGENT_MISSIONS_FLAG).maybeSingle();
  return flag?.is_enabled === true;
}

/** Service-role writes skip RLS, so the flag and the grant are checked here. */
async function visitorWritesAllowed(admin: Admin, userId: string): Promise<boolean> {
  const { data: flag } = await admin.from("feature_flags").select("is_enabled").eq("name", VISITOR_FLAG).maybeSingle();
  const { data: grant } = await admin.from("visitor_workspace_grants").select("enabled").eq("user_id", userId).maybeSingle();
  return featureEnabled(flag?.is_enabled === true, grant?.enabled === true);
}

/** Returns undefined when `name` is not one of these tools. */
export async function runOutboundTool(
  name: string,
  args: Record<string, any>,
  /*
   * `edge` is passed in rather than read from `Deno.env` here.
   *
   * This module is imported by tests that run under Node, and reaching for a
   * Deno global put `Cannot find name 'Deno'` into the app's typecheck the
   * moment one of them pulled it in. Taking the two values as arguments fixes
   * that and is better anyway: a tool that calls another function can be
   * tested by passing it a URL, with no global to stub.
   */
  ctx: {
    admin: Admin;
    userId: string;
    toolEvents: ToolEvent[];
    edge?: { url: string; serviceKey: string };
    /** The account agent mode. Absent means ask first: channel sends become drafts. */
    autonomous?: boolean;
  },
): Promise<Record<string, unknown> | undefined> {
  if (!OUTBOUND_TOOL_NAMES.includes(name)) return undefined;
  const { admin, userId, toolEvents, edge } = ctx;
  const done = (label: string, error: { message: string } | null | undefined, detail = "", payload: Record<string, unknown> = {}) => {
    toolEvents.push({ name, label: error ? `${label} failed` : label, status: error ? "error" : "ok", detail: error ? error.message : detail });
    return error ? { error: error.message } : { success: true, ...payload };
  };
  const list = async (table: string, cols: string, label: string, key: string, order = "updated_at", limit = 100) => {
    const { data, error } = await admin.from(table).select(cols).eq("user_id", userId).order(order, { ascending: false }).limit(limit);
    return done(label, error, `${data?.length ?? 0}`, { [key]: data ?? [] });
  };
  // Upsert scoped to the user: update by id when given, else insert.
  const save = async (table: string, id: unknown, row: Record<string, unknown>, label: string, required?: string) => {
    if (!Object.keys(row).length) return { error: "Nothing to save" };
    if (id) {
      const { data, error } = await admin.from(table).update(row).eq("id", String(id)).eq("user_id", userId).select("id").maybeSingle();
      if (!error && !data) return { error: "Not found in this account" };
      return done(`Updated ${label}`, error, String(row.name ?? row.label ?? ""), { id: data?.id });
    }
    if (required && !row[required]) return { error: `${required} is required` };
    const { data, error } = await admin.from(table).insert({ ...row, user_id: userId }).select("id").single();
    return done(`Created ${label}`, error, String(row.name ?? row.label ?? ""), { id: data?.id });
  };
  const updateOwned = async (table: string, id: unknown, row: Record<string, unknown>, label: string) => {
    if (!Object.keys(row).length) return { error: "Nothing to update" };
    const { data, error } = await admin.from(table).update(row).eq("id", String(id ?? "")).eq("user_id", userId).select("id").maybeSingle();
    if (!error && !data) return { error: "Not found in this account" };
    return done(label, error, Object.keys(row).join(", "));
  };

  switch (name) {
    case "list_icp_profiles":
      return list("icp_profiles", ["id", ...ICP_FIELDS, "updated_at"].join(", "), "Read ICP profiles", "icp_profiles");
    case "update_icp_profile":
      return updateOwned("icp_profiles", args.icp_id, pick(args, ICP_FIELDS), "Updated ICP");

    case "list_channel_messages": {
      const leadId = String(args.lead_id ?? "");
      const limit = Math.min(Math.max(Number(args.limit) || 30, 1), 100);
      let q = admin.from("channel_messages")
        .select("channel, direction, kind, body_text, classification, occurred_at")
        .eq("user_id", userId).eq("lead_id", leadId)
        .order("occurred_at", { ascending: false }).limit(limit);
      if (args.channel === "whatsapp" || args.channel === "linkedin") q = q.eq("channel", args.channel);
      const { data, error } = await q;
      if (error) return done("Read WhatsApp and LinkedIn messages", error);
      const { data: pending } = await admin.from("channel_actions")
        .select("id, kind, body_text, status, run_after, source")
        .eq("user_id", userId).eq("lead_id", leadId).in("status", ["draft", "queued", "claimed", "sending"])
        .order("created_at", { ascending: false }).limit(10);
      const rows = [...(data ?? [])].reverse();
      return done("Read WhatsApp and LinkedIn messages", null, `${rows.length}`, { messages: rows, pending: pending ?? [] });
    }

    case "send_channel_message": {
      const kind = String(args.kind ?? "") as AgentChannelKind;
      if (!AGENT_CHANNEL_KINDS.includes(kind)) return { error: "kind must be whatsapp_message, linkedin_dm or linkedin_connect" };
      const leadId = String(args.lead_id ?? "");
      let body = String(args.body ?? "").trim();
      let written = false;
      if (!body && !(kind === "linkedin_connect" && args.no_note === true)) {
        // Owner check first: the writer is called with the service role.
        const { data: owned } = await admin.from("leads").select("id").eq("id", leadId).eq("user_id", userId).maybeSingle();
        if (!owned) return done("Write message", { message: "Lead not found in this account" });
        const out = await writeChannelCopy(edge, {
          lead_id: leadId,
          kind,
          goal: typeof args.goal === "string" ? args.goal : undefined,
          instruction: typeof args.instruction === "string" ? args.instruction : undefined,
        });
        if ("error" in out) return done("Write message", { message: out.error });
        body = out.message;
        written = true;
      }
      const res = await queueAgentChannelAction(admin, {
        userId,
        leadId,
        kind,
        body,
        autonomous: ctx.autonomous === true && args.draft_only !== true,
      });
      const label = kind === "whatsapp_message" ? "WhatsApp message" : kind === "linkedin_dm" ? "LinkedIn DM" : "LinkedIn invite";
      if ("error" in res) return done(`Queue ${label}`, { message: res.error });
      return done(res.status === "draft" ? `Drafted ${label}` : `Queued ${label}`, null, res.duplicate ? "already queued" : "", {
        action_id: res.action_id,
        status: res.status,
        body,
        written_for_lead: written,
        note: res.status === "draft" ? "Waiting on the lead for the owner to send or cancel." : "The gateway sends it shortly; the owner can cancel it on the lead until then.",
      });
    }

    case "list_signals": {
      /*
       * Newest first, and the facts rendered the same way the email copy
       * renders them — an agent reading raw metadata would paraphrase
       * `top_role_url` into prose, which is how an unsourced claim gets into
       * an email.
       */
      const { data, error } = await admin.from("signal_events")
        .select("signal_type, occurred_at, source, weight, metadata")
        .eq("lead_id", String(args.lead_id ?? "")).eq("user_id", userId)
        .order("occurred_at", { ascending: false })
        .limit(Math.min(Math.max(Number(args.limit) || 20, 1), 100));
      if (error) return done("Read signals", error);
      const rows = (data ?? []) as SignalEventRow[];
      return done("Read signals", null, `${rows.length}`, {
        signals: rows,
        facts: toSignalFacts(rows).map((f) => ({ fact: f.fact, source: f.source, occurred_at: f.occurred_at })),
      });
    }

    case "refresh_signals": {
      /*
       * The lead is confirmed to belong to this account before the detector is
       * asked, so a lead_id from another account cannot be used to make the
       * platform fetch on its behalf. The detector checks ownership again
       * itself; this is the cheaper refusal.
       */
      const leadId = String(args.lead_id ?? "");
      const { data: lead } = await admin.from("leads").select("id").eq("id", leadId).eq("user_id", userId).maybeSingle();
      if (!lead) return done("Refresh signals", { message: "Lead not found in this account" });

      if (!edge?.url || !edge?.serviceKey) return done("Refresh signals", { message: "Signal refresh is not configured" });
      const { url, serviceKey } = edge;

      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 20_000);
      try {
        const res = await fetch(`${url}/functions/v1/detect-hiring-signals`, {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${serviceKey}` },
          body: JSON.stringify({ leadId }),
          signal: ctrl.signal,
        });
        const out = await res.json().catch(() => null);
        if (!res.ok) return done("Refresh signals", { message: out?.error || `Job board read failed (${res.status})` });
        return done("Refreshed signals", null, out?.signal_type ? String(out.signal_type) : "no change", {
          detected: !!out?.detected,
          deduped: !!out?.deduped,
          signal_type: out?.signal_type ?? null,
          reason: out?.reason ?? null,
        });
      } catch (e) {
        return done("Refresh signals", { message: e instanceof Error ? e.message : String(e) });
      } finally {
        clearTimeout(timer);
      }
    }

    case "list_sequence_enrollments": {
      let q = admin.from("sequence_enrollments")
        .select("id, lead_id, sequence_id, status, current_step, next_action_at, paused_reason, last_activity_at")
        .eq("user_id", userId).order("updated_at", { ascending: false })
        .limit(Math.min(Math.max(Number(args.limit) || 100, 1), 500));
      if (args.sequence_id) q = q.eq("sequence_id", String(args.sequence_id));
      if (args.status) q = q.eq("status", String(args.status));
      const { data, error } = await q;
      return done("Read enrollments", error, `${data?.length ?? 0}`, { enrollments: data ?? [] });
    }
    case "update_enrollment": {
      const action = String(args.action);
      /*
       * Every branch clears paused_until.
       *
       * A reply saying "try me in March" holds an enrollment by setting that
       * date, and resume_due_enrollments brings back anything paused whose
       * date has come. Pausing without clearing it meant the sweep resumed an
       * enrollment the agent had deliberately paused, on a date from an
       * unrelated earlier decision — the agent's pause is not time-boxed, so
       * it must not inherit someone else's clock.
       *
       * Resume and stop clear it too. Neither is reachable by the sweep today
       * (it only takes 'paused'), but leaving a date on a row that is no
       * longer holding is how the next person to pause it inherits a hold
       * nobody asked for.
       */
      const row: Record<string, unknown> =
        action === "pause" ? { status: "paused", paused_until: null, paused_reason: String(args.reason ?? "Paused by agent") }
        : action === "resume" ? { status: "active", paused_until: null, paused_reason: null }
        : action === "stop" ? { status: "stopped", paused_until: null, paused_reason: String(args.reason ?? "Stopped by agent"), completed_at: new Date().toISOString() }
        : {};
      return updateOwned("sequence_enrollments", args.enrollment_id, row, `Enrollment ${action}`);
    }
    case "update_sequence_status":
      if (!["active", "paused", "draft"].includes(String(args.status))) return { error: "status must be active, paused or draft" };
      return updateOwned("email_sequences", args.sequence_id, { status: String(args.status) }, "Updated sequence");

    case "classify_reply": {
      const row: Record<string, unknown> = {};
      if (args.classification) {
        if (!REPLY_CLASSES.includes(String(args.classification))) return { error: `Use one of: ${REPLY_CLASSES.join(", ")}` };
        row.classification = String(args.classification);
      }
      if (typeof args.read === "boolean") row.read = args.read;
      return updateOwned("reply_threads", args.reply_id, row, "Updated reply");
    }

    case "list_reply_labels": {
      /*
       * Read through reply_labels_resolved, not reply_analysis, so the agent
       * sees the same label the inbox shows: a person's correction wins there,
       * and reading the raw classifier column would contradict the screen.
       */
      let q = admin.from("reply_labels_resolved")
        .select("reply_analysis_id, sent_email_id, lead_id, label, objection_type, labeled_by, confidence, labeled_at")
        .eq("user_id", userId)
        .order("labeled_at", { ascending: false })
        .limit(Math.min(Math.max(Math.round(Number(args.limit ?? 50)) || 50, 1), 200));
      if (args.sent_email_id) q = q.eq("sent_email_id", String(args.sent_email_id));
      if (args.label) {
        if (!isOutcomeLabel(args.label)) return { error: `Use one of: ${OUTCOME_LABELS.join(", ")}` };
        q = q.eq("label", String(args.label));
      }
      if (args.low_confidence_only) {
        // A person's label carries confidence 1, so this never returns one.
        q = q.lt("confidence", LOW_CONFIDENCE);
      }
      const { data, error } = await q;
      return done("Read reply labels", error, `${data?.length ?? 0}`, { labels: data ?? [] });
    }

    case "set_reply_label": {
      if (!isOutcomeLabel(args.label)) return { error: `Use one of: ${OUTCOME_LABELS.join(", ")}` };
      // The analysis row must be one this account owns, or an id from anywhere
      // could relabel somebody else's reply.
      const { data: owned, error: ownErr } = await admin
        .from("reply_analysis")
        .select("id, sent_email_id")
        .eq("id", String(args.reply_analysis_id))
        .eq("user_id", userId)
        .maybeSingle();
      if (ownErr) return done("Correct reply label", ownErr, "0");
      if (!owned) return { error: "No reply analysis with that id in this account" };

      const { error } = await admin.from("reply_label_overrides").insert({
        user_id: userId,
        reply_analysis_id: owned.id,
        sent_email_id: owned.sent_email_id ?? null,
        outcome_label: String(args.label),
        objection_type: args.label === "objection" && args.objection_type
          ? String(args.objection_type).slice(0, 60)
          : null,
        note: args.note ? String(args.note).slice(0, 500) : null,
        // An agent acting for the user, not the user: a training export can
        // weight the two differently.
        source: "agent",
      });
      return done("Corrected reply label", error, "1", { label: String(args.label) });
    }

    case "list_sending_accounts":
      return list("sending_accounts", "id, email, provider, status, paused_reason, daily_limit, sent_today, reputation_score, warmup_enabled, last_sent_at", "Read mailboxes", "sending_accounts");
    case "update_sending_account": {
      const row: Record<string, unknown> = {};
      if (args.status) {
        if (!["active", "paused"].includes(String(args.status))) return { error: "status must be active or paused" };
        row.status = String(args.status);
        row.paused_reason = row.status === "paused" ? String(args.reason ?? "Paused by agent") : null;
      }
      if (args.daily_limit !== undefined) {
        const n = Math.round(Number(args.daily_limit));
        if (!Number.isFinite(n) || n < 1 || n > 500) return { error: "daily_limit must be between 1 and 500" };
        row.daily_limit = n;
      }
      return updateOwned("sending_accounts", args.account_id, row, "Updated mailbox");
    }
    case "list_deliverability_alerts": {
      let q = admin.from("deliverability_alerts")
        .select("id, alert_type, severity, status, domain, message, sending_account_id, created_at, resolved_at")
        .eq("user_id", userId).order("created_at", { ascending: false }).limit(100);
      if (!args.include_resolved) q = q.is("resolved_at", null);
      const { data, error } = await q;
      return done("Read deliverability alerts", error, `${data?.length ?? 0}`, { alerts: data ?? [] });
    }
    case "resolve_deliverability_alert":
      return updateOwned("deliverability_alerts", args.alert_id, { status: "resolved", resolved_at: new Date().toISOString() }, "Resolved alert");

    case "list_email_templates":
      return list("user_email_templates", ["id", ...TEMPLATE_FIELDS, "updated_at"].join(", "), "Read templates", "templates");
    case "save_email_template":
      return save("user_email_templates", args.template_id, pick(args, TEMPLATE_FIELDS), "template", "name");
    case "list_objections":
      return list("objection_entries", ["id", ...OBJECTION_FIELDS, "updated_at"].join(", "), "Read objection library", "objections");
    case "save_objection":
      return save("objection_entries", args.objection_id, pick(args, OBJECTION_FIELDS), "objection", "label");
    case "list_campaign_briefs":
      return list("campaign_briefs", ["id", ...BRIEF_FIELDS, "updated_at"].join(", "), "Read campaign briefs", "briefs");
    case "save_campaign_brief":
      return save("campaign_briefs", args.brief_id, pick(args, BRIEF_FIELDS), "campaign brief", "name");

    case "list_visitor_sites":
      return list("visitor_sites", "id, name, allowed_domains, verified_hosts, consent_mode, excluded_paths, excluded_ips, retention_days, enabled, updated_at", "Read visitor sites", "sites");
    case "list_visitor_companies": {
      const { data, error } = await admin.from("visitor_company_matches")
        .select("id, status, classification, company_name, company_domain, confidence, unknown_reason, last_seen, evidence")
        .eq("user_id", userId)
        .order("last_seen", { ascending: false })
        .limit(Math.min(Math.max(Number(args.limit) || 50, 1), 100));
      return done("Read visitor companies", error, `${data?.length ?? 0}`, { companies: data ?? [] });
    }
    case "save_visitor_site": {
      if (!(await visitorWritesAllowed(admin, userId))) return { error: "Visitor Intelligence is off for this workspace." };
      const row: Record<string, unknown> = {};
      if (typeof args.name === "string" && args.name.trim()) row.name = args.name.trim().slice(0, 120);
      if (Array.isArray(args.allowed_domains)) row.allowed_domains = args.allowed_domains.map(String).slice(0, 20);
      if (args.consent_mode === "required" || args.consent_mode === "not_required") row.consent_mode = args.consent_mode;
      if (Array.isArray(args.excluded_paths)) row.excluded_paths = args.excluded_paths.map(String).slice(0, 50);
      if (Array.isArray(args.excluded_ips)) row.excluded_ips = args.excluded_ips.map(String).slice(0, 50);
      if (args.retention_days != null) row.retention_days = Math.max(7, Math.min(365, Math.round(Number(args.retention_days) || 90)));
      if (typeof args.enabled === "boolean") row.enabled = args.enabled;
      if (args.site_id) return updateOwned("visitor_sites", args.site_id, row, "Updated visitor site");
      if (!row.name) row.name = "Website";
      return save("visitor_sites", null, row, "visitor site", "name");
    }
    case "save_visitor_rule": {
      if (!(await visitorWritesAllowed(admin, userId))) return { error: "Visitor Intelligence is off for this workspace." };
      const siteId = String(args.site_id ?? "");
      if (siteId) {
        const { data: owned } = await admin.from("visitor_sites").select("id").eq("id", siteId).eq("user_id", userId).maybeSingle();
        if (!owned) return { error: "Site was not found in this workspace." };
      }
      const actions = allowedActions(Array.isArray(args.actions) ? args.actions.map(String) : ["find_contacts", "enrich", "draft"], args.sequence_id ? String(args.sequence_id) : null);
      const row: Record<string, unknown> = {};
      if (typeof args.name === "string") row.name = args.name.trim().slice(0, 120);
      if (typeof args.enabled === "boolean") row.enabled = args.enabled;
      if (Array.isArray(args.page_types)) row.page_types = args.page_types.map(String).slice(0, 10);
      if (Array.isArray(args.event_names)) row.event_names = args.event_names.map(String).slice(0, 10);
      if (args.min_confidence != null) row.min_confidence = Math.max(0.5, Math.min(0.9, Number(args.min_confidence)));
      if (Array.isArray(args.actions)) row.actions = actions;
      if (typeof args.sequence_id === "string") row.sequence_id = args.sequence_id;
      if (args.daily_cap != null) row.daily_cap = clampDailyCap(Number(args.daily_cap));
      if (args.rule_id) return updateOwned("visitor_rules", args.rule_id, row, "Updated visitor rule");
      if (!args.site_id) return { error: "site_id is required" };
      if (!row.name) return { error: "name is required" };
      return save("visitor_rules", null, { ...row, site_id: String(args.site_id) }, "visitor rule", "name");
    }

    case "list_agent_missions": {
      if (!(await missionWritesAllowed(admin, userId))) return { missions: [], note: "Agent missions are off for this workspace." };
      const { data, error } = await admin.from("agent_missions").select("id, name, goal, mode, status, pause_reason, timezone, days_of_week, run_hour, run_minute, send_window_start, send_window_end, daily_lead_cap, daily_send_cap, daily_spend_cap_usd, next_run_at, agent_config_id").eq("user_id", userId).order("updated_at", { ascending: false }).limit(50);
      return done("Read missions", error, `${data?.length ?? 0}`, { missions: data ?? [] });
    }
    case "save_agent_mission": {
      if (!(await missionWritesAllowed(admin, userId))) return { error: "Agent missions are off for this workspace." };
      const { data: subscription } = await admin.from("subscriptions").select("plan").eq("user_id", userId).maybeSingle();
      const plan = String(subscription?.plan ?? "free");
      const actor = await missionActor(admin, userId);
      if (!canEditMission(actor)) return { error: "You cannot edit missions for this workspace." };
      const leadCap = clampLeadCap(plan, Number(args.daily_lead_cap ?? 10));
      const row: Record<string, unknown> = {
        name: String(args.name ?? "").trim().slice(0, 120),
        goal: String(args.goal ?? "").trim().slice(0, 2000),
        timezone: safeTimeZone(typeof args.timezone === "string" ? args.timezone : "UTC"),
        days_of_week: normalizeDays(Array.isArray(args.days_of_week) ? args.days_of_week.map(Number) : [1, 2, 3, 4, 5]),
        run_hour: Math.max(0, Math.min(23, Math.round(Number(args.run_hour ?? 7)))),
        run_minute: Math.max(0, Math.min(59, Math.round(Number(args.run_minute ?? 0)))),
        send_window_start: parseClock(typeof args.send_window_start === "string" ? args.send_window_start : null, "08:00"),
        send_window_end: parseClock(typeof args.send_window_end === "string" ? args.send_window_end : null, "17:00"),
        daily_lead_cap: leadCap,
        daily_send_cap: clampSendCap(plan, Number(args.daily_send_cap ?? leadCap), leadCap),
        daily_spend_cap_usd: clampSpendCap(Number(args.daily_spend_cap_usd ?? 5)),
      };
      row.next_run_at = nextRunAt({
        from: new Date(),
        timeZone: String(row.timezone),
        daysOfWeek: row.days_of_week as number[],
        hour: Number(row.run_hour),
        minute: Number(row.run_minute),
      }).toISOString();
      if (args.agent_config_id) {
        const { data: owned } = await admin.from("agent_configs").select("id").eq("id", String(args.agent_config_id)).eq("user_id", userId).maybeSingle();
        if (!owned) return { error: "That agent is not in this workspace." };
        row.agent_config_id = String(args.agent_config_id);
      }
      if (args.icp_profile_id) {
        const { data: owned } = await admin.from("icp_profiles").select("id").eq("id", String(args.icp_profile_id)).eq("user_id", userId).maybeSingle();
        if (!owned) return { error: "That ICP is not in this workspace." };
        row.icp_profile_id = String(args.icp_profile_id);
      }
      if (args.sequence_id) {
        const { data: owned } = await admin.from("email_sequences").select("id").eq("id", String(args.sequence_id)).eq("user_id", userId).maybeSingle();
        if (!owned) return { error: "That sequence is not in this workspace." };
        row.sequence_id = String(args.sequence_id);
      }
      const note = args.mode != null
        ? "Saved. Sends follow the agent mode on the AI Agent page, not a per-mission switch."
        : "";
      if (args.mission_id) {
        const saved = await updateOwned("agent_missions", args.mission_id, row, "Updated mission");
        return note ? { ...saved, note } : saved;
      }
      if (!row.agent_config_id) return { error: "agent_config_id is required" };
      if (!row.name || !row.goal) return { error: "name and goal are required" };
      const saved = await save("agent_missions", null, row, "mission", "name");
      return note ? { ...saved, note } : saved;
    }
    case "set_agent_mission_status": {
      if (!(await missionWritesAllowed(admin, userId))) return { error: "Agent missions are off for this workspace." };
      const actor = await missionActor(admin, userId);
      if (!canEditMission(actor)) return { error: "You cannot edit missions for this workspace." };
      const status = String(args.status ?? "");
      if (!["active", "paused", "stopped"].includes(status)) return { error: "status must be active, paused or stopped" };
      const row: Record<string, unknown> = {
        status,
        pause_reason: status === "active" ? null : String(args.reason ?? (status === "paused" ? "Paused by you." : "Stopped.")),
      };
      if (status === "active") {
        const { data: current } = await admin.from("agent_missions").select("timezone, days_of_week, run_hour, run_minute").eq("id", String(args.mission_id ?? "")).eq("user_id", userId).maybeSingle();
        if (current) {
          row.next_run_at = nextRunAt({
            from: new Date(),
            timeZone: String(current.timezone ?? "UTC"),
            daysOfWeek: Array.isArray(current.days_of_week) ? current.days_of_week.map(Number) : [1, 2, 3, 4, 5],
            hour: Number(current.run_hour ?? 7),
            minute: Number(current.run_minute ?? 0),
          }).toISOString();
        }
      }
      return updateOwned("agent_missions", args.mission_id, row, `Mission ${status}`);
    }

    case "get_outbound_stats": {
      const days = Math.min(Math.max(Math.round(Number(args.days) || 30), 1), 365);
      const since = new Date(Date.now() - days * 86400000).toISOString();
      const { data, error } = await admin.from("sent_emails")
        .select("status, opened_at, clicked_at, replied_at, sending_account_id")
        .eq("user_id", userId).gte("created_at", since).limit(20000);
      if (error) return done("Read stats", error);
      type Tally = { sent: number; failed: number; opened: number; clicked: number; replied: number };
      const blank = (): Tally => ({ sent: 0, failed: 0, opened: 0, clicked: 0, replied: 0 });
      const all = blank();
      const per = new Map<string, Tally>();
      for (const r of data ?? []) {
        const t = per.get(r.sending_account_id ?? "unknown") ?? blank();
        for (const x of [all, t]) {
          if (r.status === "failed" || r.status === "bounced") x.failed++;
          else if (r.status === "sent" || r.status === "delivered") x.sent++;
          if (r.opened_at) x.opened++;
          if (r.clicked_at) x.clicked++;
          if (r.replied_at) x.replied++;
        }
        per.set(r.sending_account_id ?? "unknown", t);
      }
      const rate = (n: number, d: number) => (d ? Math.round((n / d) * 1000) / 10 : 0);
      const withRates = (t: Tally) => ({ ...t, open_rate_pct: rate(t.opened, t.sent), reply_rate_pct: rate(t.replied, t.sent) });
      toolEvents.push({ name, label: "Read outbound stats", status: "ok", detail: `${all.sent} sent in ${days}d` });
      return {
        days,
        overall: withRates(all),
        by_sending_account: [...per.entries()].map(([id, t]) => ({ sending_account_id: id, ...withRates(t) })),
        note: "Opens are approximate: some inboxes block or prefetch tracking pixels.",
      };
    }
  }
  return undefined;
}
