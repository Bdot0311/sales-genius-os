export type AgentRole = "lead_gen" | "outreach" | "replies" | "full_cycle" | "custom";

export const AGENT_ROLES: {
  value: AgentRole;
  label: string;
  description: string;
}[] = [
  {
    value: "full_cycle",
    label: "Full cycle",
    description: "Sources leads, sends first touches and handles replies",
  },
  {
    value: "lead_gen",
    label: "Lead gen",
    description: "Only sources and enriches new leads matching your ICP",
  },
  {
    value: "outreach",
    label: "Outreach",
    description: "Only writes and sends first-touch emails",
  },
  {
    value: "replies",
    label: "Replies",
    description: "Only classifies and answers inbound replies",
  },
  {
    value: "custom",
    label: "Custom build",
    description: "You pick exactly which actions this agent is allowed to take",
  },
];

export const roleLabel = (role?: string | null) =>
  AGENT_ROLES.find((r) => r.value === role)?.label ?? "Full cycle";

export const roleDescription = (role?: string | null) =>
  AGENT_ROLES.find((r) => r.value === role)?.description ??
  AGENT_ROLES[0].description;

/**
 * Mirrors supabase/functions/_shared/agent-tool-scope.ts. Keep both in sync:
 * the edge function is what actually enforces scope, this list is the UI for
 * custom builds.
 */
export const AGENT_TOOL_GROUPS: {
  label: string;
  /**
   * `always` marks a tool in CORE_TOOLS: every build has it, so the box is
   * shown ticked and locked rather than left off the page.
   *
   * Reading lead labels was one of those. It is how "leads with no response"
   * is answered, every agent could already do it, and nothing on this screen
   * said so — so a follow-up build looked like it could only see sent email,
   * and behaved that way. A capability nobody can see is one nobody relies on.
   */
  tools: { name: string; label: string; always?: true }[];
}[] = [
  {
    label: "Leads",
    tools: [
      { name: "find_leads", label: "Source new leads" },
      { name: "find_youtube_creators", label: "Find YouTube creators" },
      { name: "search_companies", label: "Search companies" },
      { name: "verify_email", label: "Check an email address" },
      { name: "enrich_leads", label: "Enrich leads" },
      { name: "research_leads", label: "Research leads" },
      { name: "score_leads", label: "Score against ICP" },
      { name: "update_lead", label: "Update lead records" },
      { name: "delete_leads", label: "Delete leads" },
    ],
  },
  {
    label: "Outreach",
    tools: [
      { name: "draft_outreach", label: "Draft emails" },
      { name: "draft_sequence", label: "Draft sequences" },
      { name: "start_bulk_run", label: "Set up bulk runs (you approve)" },
      { name: "list_bulk_runs", label: "See bulk runs" },
      { name: "control_bulk_run", label: "Pause, resume or cancel bulk runs" },
      { name: "list_drafts", label: "Review drafts" },
      { name: "list_mailboxes", label: "See connected inboxes" },
      { name: "send_drafts", label: "Send drafts" },
      { name: "send_outreach", label: "Send a one-off email" },
      { name: "schedule_drafts", label: "Schedule sends" },
      { name: "list_scheduled_emails", label: "See scheduled sends" },
      { name: "cancel_scheduled_email", label: "Cancel scheduled sends" },
      { name: "delete_drafts", label: "Delete drafts" },
      { name: "list_sequences", label: "See sequences" },
      { name: "enroll_lead_in_sequence", label: "Enroll leads in sequences" },
      { name: "list_sequence_enrollments", label: "See sequence enrollments" },
      { name: "update_enrollment", label: "Pause, resume or stop a lead's sequence" },
      { name: "update_sequence_status", label: "Activate or pause sequences" },
    ],
  },
  {
    label: "Replies",
    tools: [
      { name: "list_recent_replies", label: "Read inbound replies" },
      { name: "list_sent_emails", label: "Read sent inbox history" },
      { name: "get_email_thread", label: "Read a full email thread" },
      { name: "list_channel_messages", label: "Read WhatsApp and LinkedIn messages" },
      { name: "send_channel_message", label: "Send WhatsApp and LinkedIn messages" },
      { name: "classify_reply", label: "Tag replies and mark read" },
      { name: "list_reply_labels", label: "Read reply outcome labels" },
      { name: "set_reply_label", label: "Correct a reply's outcome label" },
      { name: "delete_inbox_threads", label: "Delete inbox threads" },
    ],
  },
  {
    label: "Targeting & campaign assets",
    tools: [
      { name: "list_icp_profiles", label: "Read ICP profiles" },
      { name: "update_icp_profile", label: "Edit ICP targeting" },
      { name: "apply_won_deal_icp", label: "Set the ICP from won deals" },
      { name: "list_signals", label: "Read buying signals" },
      { name: "refresh_signals", label: "Re-read a job board for new hires" },
      { name: "list_visitor_sites", label: "Read visitor sites" },
      { name: "list_visitor_companies", label: "Read identified visitor companies" },
      { name: "save_visitor_site", label: "Edit visitor site settings" },
      { name: "save_visitor_rule", label: "Edit visitor automation rules" },
      { name: "list_agent_missions", label: "Read agent missions" },
      { name: "save_agent_mission", label: "Create or edit agent missions" },
      { name: "set_agent_mission_status", label: "Pause or resume agent missions" },
      { name: "list_campaign_briefs", label: "Read campaign briefs" },
      { name: "save_campaign_brief", label: "Create or edit campaign briefs" },
      { name: "list_email_templates", label: "Read email templates" },
      { name: "save_email_template", label: "Create or edit templates" },
      { name: "list_objections", label: "Read objection library" },
      { name: "save_objection", label: "Create or edit objection talk tracks" },
    ],
  },
  {
    label: "Deliverability & performance",
    tools: [
      { name: "list_sending_accounts", label: "See mailbox health" },
      { name: "update_sending_account", label: "Pause mailboxes or change limits" },
      { name: "list_deliverability_alerts", label: "Read deliverability alerts" },
      { name: "resolve_deliverability_alert", label: "Resolve deliverability alerts" },
      { name: "get_outbound_stats", label: "Read open and reply rates" },
    ],
  },
  {
    label: "CRM",
    tools: [
      { name: "list_leads", label: "Read lead labels and stages", always: true },
      { name: "find_lead_issues", label: "Find CRM data problems" },
      { name: "list_deals", label: "See pipeline deals" },
      { name: "analyse_won_deals", label: "Read what won deals share" },
      { name: "create_deal", label: "Create deals" },
      { name: "update_deal", label: "Update deals" },
      { name: "delete_deal", label: "Delete deals" },
    ],
  },
  {
    label: "Autonomy",
    tools: [{ name: "run_full_agent", label: "Trigger a full agent run" }],
  },
  {
    label: "Team",
    // Growth, Pro and Elite. The agents it leads are the ones whose
    // "Reports to" is set to this agent.
    tools: [{ name: "delegate_to_agent", label: "Lead a team (hand work to agents that report to it)" }],
  },
  {
    label: "Skills",
    // list_agent_skills is core, so it is not offered here: every build
    // already has it. Only the ability to change the list is a grant.
    tools: [
      { name: "save_agent_skill", label: "Write a custom skill" },
      { name: "delete_agent_skill", label: "Delete a custom skill" },
    ],
  },
];

export const ALL_AGENT_TOOL_NAMES = AGENT_TOOL_GROUPS.flatMap((g) =>
  g.tools.map((t) => t.name),
);

export const agentToolLabel = (name: string) =>
  AGENT_TOOL_GROUPS.flatMap((g) => g.tools).find((t) => t.name === name)?.label ?? name;
