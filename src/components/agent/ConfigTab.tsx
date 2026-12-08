import { useState, useEffect } from "react";
import { Link } from "react-router-dom";
import { supabase } from "@/integrations/supabase/client";
import { toast } from "sonner";
import { Panel, PanelBody, PanelHeader, PanelTitle } from "@/components/dashboard/Panel";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Switch } from "@/components/ui/switch";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Plus, Trash2, Loader2, Save } from "lucide-react";
import type { AgentConfig } from "@/pages/Agent";
import { ProspectingSourceHelper, type ICPSnapshot } from "@/components/agent/ProspectingSourceHelper";
import { ObjectionLibrary } from "@/components/agent/ObjectionLibrary";
import {
  AGENT_ROLES,
  AGENT_TOOL_GROUPS,
  roleDescription,
  type AgentRole,
} from "@/components/agent/AgentRoles";
import { Checkbox } from "@/components/ui/checkbox";
import { useSubscription } from "@/hooks/use-subscription";
import { capToolsToPlan, isToolOnPlan } from "@/lib/agent-tier-tools";
import { toolsAfterSwitchToCustom } from "@/lib/custom-build-switch";
import { AgentMissionsSection } from "@/components/agent/AgentMissionsSection";
import { CustomBuildPromptDialog, type CustomBuildDraft } from "@/components/agent/CustomBuildPromptDialog";
import type { PlanType } from "@/lib/plan-features";


interface ConfigTabProps {
  config: AgentConfig | null;
  userId: string | null;
  onSaved: (config: AgentConfig) => void;
  /** Another agent already reports to this one, so it is already a team lead. */
  hasEmployees: boolean;
}

const OBJECTION_PRESETS = [
  { key: "too_expensive", label: "Too expensive" },
  { key: "not_right_time", label: "Not the right time" },
  { key: "have_solution", label: "Already have a solution" },
  { key: "need_to_think", label: "Need to think about it" },
];

const TONE_OPTIONS = [
  { value: "professional", label: "Professional" },
  { value: "friendly", label: "Friendly" },
  { value: "direct", label: "Direct" },
  { value: "casual", label: "Casual" },
];

export function ConfigTab({ config, userId, onSaved, hasEmployees }: ConfigTabProps) {
  const { subscription } = useSubscription();
  const plan = (subscription?.plan ?? "free") as PlanType;
  const [agentName, setAgentName] = useState("");
  const [persona, setPersona] = useState("");
  const [tone, setTone] = useState("professional");
  const [role, setRole] = useState<AgentRole>("full_cycle");
  const [roleInstructions, setRoleInstructions] = useState("");
  const [allowedTools, setAllowedTools] = useState<string[]>([]);
  const [companyContext, setCompanyContext] = useState("");
  const [valueProps, setValueProps] = useState<string[]>([""]);
  const [objectionResponses, setObjectionResponses] = useState<
    Record<string, string>
  >({});
  const [autoReplyInterested, setAutoReplyInterested] = useState(false);
  const [autoHandleObjections, setAutoHandleObjections] = useState(false);
  const [autoBookMeetings, setAutoBookMeetings] = useState(false);
  const [calendlyUrl, setCalendlyUrl] = useState("");
  const [canFindLeads, setCanFindLeads] = useState(false);
  const [canSendOutreach, setCanSendOutreach] = useState(false);
  const [prospectJobTitle, setProspectJobTitle] = useState("");
  const [prospectIndustry, setProspectIndustry] = useState("");
  const [prospectCountry, setProspectCountry] = useState("");
  const [prospectCompanySize, setProspectCompanySize] = useState("");
  const [dailyLeadTarget, setDailyLeadTarget] = useState("10");
  const [maxDailyNewEmails, setMaxDailyNewEmails] = useState("20");
  /**
   * The account-wide send cap, which is a DIFFERENT limit to the one on this
   * screen and is the one that actually stops mail going out.
   *
   * "Max new emails per day" here governs how many first-touch emails the
   * agent composes. subscriptions.daily_email_limit is what send-email
   * enforces, it defaults to 10, and it is edited on the Outreach page. A user
   * set this field to 100, hit the 10/day account cap, and had 25 approved
   * emails refuse to send with no way to tell from this screen why.
   */
  const [accountDailyCap, setAccountDailyCap] = useState<number | null>(null);
  const [icpSnapshot, setIcpSnapshot] = useState<ICPSnapshot | null>(null);
  const [icpProfileId, setIcpProfileId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  // Switching an existing agent from a preset role to Custom build opens the
  // same describe-it step a new custom build gets.
  const [customPromptOpen, setCustomPromptOpen] = useState(false);

  const handleRoleChange = (next: AgentRole) => {
    if (next === "custom" && role !== "custom") {
      setCustomPromptOpen(true);
      return;
    }
    setRole(next);
  };

  const applyCustomDraft = (draft: CustomBuildDraft) => {
    const text = (v: unknown) => (typeof v === "string" ? v.trim() : "");
    setRole("custom");
    setAllowedTools(
      toolsAfterSwitchToCustom({
        tools: Array.isArray(draft.allowed_tools) ? draft.allowed_tools : [],
        hadEmployees: hasEmployees,
        plan,
      }),
    );
    // Only overwrite a field the build actually filled, so a blank from the
    // builder never wipes what this agent already had.
    if (text(draft.role_instructions)) setRoleInstructions(text(draft.role_instructions));
    if (text(draft.persona)) setPersona(text(draft.persona));
    if (text(draft.tone)) setTone(text(draft.tone));
    if (text(draft.company_context)) setCompanyContext(text(draft.company_context));
    if (Array.isArray(draft.value_props) && draft.value_props.length > 0) setValueProps(draft.value_props);
    if (text(draft.prospecting_job_title)) setProspectJobTitle(text(draft.prospecting_job_title));
    if (text(draft.prospecting_industry)) setProspectIndustry(text(draft.prospecting_industry));
    if (text(draft.prospecting_country)) setProspectCountry(text(draft.prospecting_country));
    if (text(draft.prospecting_company_size)) setProspectCompanySize(text(draft.prospecting_company_size));
    setCustomPromptOpen(false);
    toast.success("Custom build filled in. Press Save to keep it.");
  };

  // Populate form from config
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const { data: auth } = await supabase.auth.getUser();
      if (!auth.user) return;
      const { data } = await supabase
        .from("subscriptions")
        .select("daily_email_limit")
        .eq("user_id", auth.user.id)
        .maybeSingle();
      if (!cancelled) setAccountDailyCap((data?.daily_email_limit as number | null) ?? 10);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!config) return;
    setAgentName(config.agent_name ?? "");
    setPersona(config.persona ?? "");
    setTone(config.tone ?? "professional");
    setRole(((config.role as AgentRole) ?? "full_cycle"));
    setRoleInstructions(config.role_instructions ?? "");
    setAllowedTools(config.allowed_tools ?? []);
    setCompanyContext(config.company_context ?? "");
    setValueProps(
      config.value_props && config.value_props.length > 0
        ? config.value_props
        : [""]
    );
    setObjectionResponses(config.objection_responses ?? {});
    setAutoReplyInterested(config.can_reply_interested ?? false);
    setAutoHandleObjections(config.can_handle_objections ?? false);
    setAutoBookMeetings(config.can_book_meetings ?? false);
    setCalendlyUrl(config.calendly_url ?? "");
    setCanFindLeads(config.can_find_leads ?? false);
    setCanSendOutreach(config.can_send_outreach ?? false);
    setProspectJobTitle(config.prospecting_job_title ?? "");
    setProspectIndustry(config.prospecting_industry ?? "");
    setProspectCountry(config.prospecting_country ?? "");
    setProspectCompanySize(config.prospecting_company_size ?? "");
    setIcpSnapshot((config.icp_snapshot as ICPSnapshot | null) ?? null);
    setIcpProfileId(config.icp_profile_id ?? null);
    setDailyLeadTarget(String(config.daily_lead_target ?? 10));
    setMaxDailyNewEmails(String(config.max_daily_new_emails ?? 20));
  }, [config]);

  const handleAddValueProp = () => {
    setValueProps((prev) => [...prev, ""]);
  };

  const handleValuePropChange = (index: number, value: string) => {
    setValueProps((prev) => {
      const updated = [...prev];
      updated[index] = value;
      return updated;
    });
  };

  const handleRemoveValueProp = (index: number) => {
    setValueProps((prev) => prev.filter((_, i) => i !== index));
  };

  const handleObjectionChange = (key: string, value: string) => {
    setObjectionResponses((prev) => ({ ...prev, [key]: value }));
  };

  const handleSave = async () => {
    if (!userId) {
      toast.error("Not authenticated");
      return;
    }
    setSaving(true);
    try {
      const filteredValueProps = valueProps.filter((v) => v.trim().length > 0);
      const payload: Record<string, unknown> = {
        user_id: userId,
        agent_name: agentName.trim() || null,
        persona: persona.trim() || null,
        tone,
        role,
        role_instructions: roleInstructions.trim() || null,
        // The plan tier is the ceiling: never save an action the plan excludes.
        allowed_tools: role === "custom" ? capToolsToPlan(allowedTools, plan) : null,
        company_context: companyContext.trim() || null,
        value_props: filteredValueProps.length > 0 ? filteredValueProps : null,
        objection_responses:
          Object.keys(objectionResponses).length > 0
            ? objectionResponses
            : null,
        can_reply_interested: autoReplyInterested,
        can_handle_objections: autoHandleObjections,
        can_book_meetings: autoBookMeetings,
        calendly_url: autoBookMeetings ? (calendlyUrl.trim() || null) : null,
        can_find_leads: canFindLeads,
        can_send_outreach: canSendOutreach,
        prospecting_job_title: prospectJobTitle.trim() || null,
        prospecting_industry: prospectIndustry.trim() || null,
        prospecting_country: prospectCountry.trim() || null,
        prospecting_company_size: prospectCompanySize.trim() || null,
        icp_profile_id: icpProfileId,
        icp_snapshot: icpSnapshot,
        daily_lead_target: Math.min(Math.max(Number(dailyLeadTarget) || 10, 1), 25),
        max_daily_new_emails: Math.min(Math.max(Number(maxDailyNewEmails) || 20, 0), 100),
      };
      if (config?.id) payload.id = config.id;

      const { data, error } = await (supabase as any)
        .from("agent_configs")
        .upsert(payload, { onConflict: "id" })
        .select("*")
        .maybeSingle();

      if (error) throw error;
      onSaved(data as AgentConfig);
      toast.success("Configuration saved");
    } catch (err) {
      const message = err instanceof Error ? err.message : "Unknown error";
      toast.error(`Failed to save: ${message}`);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 max-w-3xl">
      <CustomBuildPromptDialog
        open={customPromptOpen}
        agentName={agentName}
        onApply={applyCustomDraft}
        onSkip={() => {
          setRole("custom");
          setAllowedTools((current) =>
            toolsAfterSwitchToCustom({ tools: current, hadEmployees: hasEmployees, plan }),
          );
          setCustomPromptOpen(false);
        }}
        onCancel={() => setCustomPromptOpen(false)}
      />
      {/* Identity */}
      <Panel className="border-border/60 bg-card/60">
        <PanelHeader className="pb-3">
          <PanelTitle className="font-semibold">
            Agent Identity
          </PanelTitle>
        </PanelHeader>
        <PanelBody className="space-y-4">
          <div className="space-y-1.5">
            <Label htmlFor="agent-name">Agent Name</Label>
            <Input
              id="agent-name"
              placeholder='e.g. "Alex"'
              value={agentName}
              onChange={(e) => setAgentName(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="agent-role">Role</Label>
            <Select value={role} onValueChange={(v) => handleRoleChange(v as AgentRole)}>
              <SelectTrigger id="agent-role">
                <SelectValue placeholder="Select role" />
              </SelectTrigger>
              <SelectContent>
                {AGENT_ROLES.map((r) => (
                  <SelectItem key={r.value} value={r.value}>
                    {r.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <p className="text-xs text-muted-foreground">{roleDescription(role)}</p>
          </div>
          {role === "custom" && (
            <div className="space-y-3 rounded-lg border border-border/60 bg-card/40 p-3">
              <div className="space-y-1.5">
                <Label>Allowed actions</Label>
                <p className="text-xs text-muted-foreground">
                  This agent can only do what you tick here, in chat and in
                  autonomous runs. Reading leads and its own status is always
                  allowed.
                </p>
                <div className="grid gap-3 sm:grid-cols-2 pt-1">
                  {AGENT_TOOL_GROUPS.map((group) => (
                    <div key={group.label} className="space-y-1.5">
                      <p className="text-xs font-medium">{group.label}</p>
                      {group.tools.map((tool) => {
                        const onPlan = isToolOnPlan(tool.name, plan);
                        // Core to every build: shown ticked and locked, so the
                        // capability is visible rather than merely present.
                        const always = tool.always === true;
                        return (
                          <label
                            key={tool.name}
                            className={`flex items-center gap-2 text-xs ${
                              onPlan
                                ? "text-muted-foreground"
                                : "text-muted-foreground/50 cursor-not-allowed"
                            }`}
                            title={
                              always
                                ? "Every agent can do this — it cannot be turned off"
                                : onPlan
                                  ? undefined
                                  : "Not included on your plan — upgrade to grant this action"
                            }
                          >
                            <Checkbox
                              disabled={!onPlan || always}
                              checked={always || (onPlan && allowedTools.includes(tool.name))}
                              onCheckedChange={(checked) => {
                                if (always) return;
                                setAllowedTools((prev) =>
                                  checked
                                    ? [...prev, tool.name]
                                    : prev.filter((t) => t !== tool.name),
                                );
                              }}
                            />
                            <span>{tool.label}</span>
                            {always && (
                              <span className="text-[10px] text-muted-foreground/70">always on</span>
                            )}
                            {!onPlan && (
                              <Link
                                to="/pricing"
                                className="text-[10px] text-primary underline"
                              >
                                upgrade
                              </Link>
                            )}
                          </label>
                        );
                      })}
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
          <div className="space-y-1.5">
            <Label htmlFor="role-instructions">
              Scope instructions {role === "custom" ? "" : "(optional)"}
            </Label>
            <Textarea
              id="role-instructions"
              rows={3}
              placeholder="What this agent should focus on, and what it must never do."
              value={roleInstructions}
              onChange={(e) => setRoleInstructions(e.target.value)}
            />
            <p className="text-xs text-muted-foreground">
              Added to the agent's instructions on every chat and run.
            </p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="persona">Persona</Label>
            <Textarea
              id="persona"
              placeholder="Professional, consultative, helpful. Focused on understanding the prospect's challenges before pitching."
              rows={4}
              value={persona}
              onChange={(e) => setPersona(e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="tone">Tone</Label>
            <Select value={tone} onValueChange={setTone}>
              <SelectTrigger id="tone">
                <SelectValue placeholder="Select tone" />
              </SelectTrigger>
              <SelectContent>
                {TONE_OPTIONS.map((opt) => (
                  <SelectItem key={opt.value} value={opt.value}>
                    {opt.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="company-context">Company Context</Label>
            <Textarea
              id="company-context"
              placeholder="We help B2B SaaS companies increase pipeline by 3x using AI-powered outbound..."
              rows={3}
              value={companyContext}
              onChange={(e) => setCompanyContext(e.target.value)}
            />
          </div>
        </PanelBody>
      </Panel>

      {/* Lead generation */}
      <Panel className="border-border/60 bg-card/60">
        <PanelHeader className="pb-3">
          <PanelTitle className="font-semibold">
            Lead Generation
          </PanelTitle>
        </PanelHeader>
        <PanelBody className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">Find new leads automatically</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Each run the agent sources fresh prospects matching your targeting below
              </p>
            </div>
            <Switch
              checked={canFindLeads}
              onCheckedChange={setCanFindLeads}
              aria-label="Auto find leads"
            />
          </div>

          {canFindLeads && (
            <>
            <ProspectingSourceHelper
              currentSnapshot={icpSnapshot}
              onApply={(t, snapshot) => {
                if (t.jobTitle) setProspectJobTitle(t.jobTitle);
                if (t.industry) setProspectIndustry(t.industry);
                if (t.country) setProspectCountry(t.country);
                if (t.companySize) setProspectCompanySize(t.companySize);
                setIcpSnapshot(snapshot);
                setIcpProfileId(snapshot.profile_id);
              }}
            />
            {icpSnapshot && (
              <div className="rounded-lg border border-primary/30 bg-primary/5 p-3 space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-sm font-medium">
                    ICP linked: {icpSnapshot.name}
                    {config?.icp_snapshot ? "" : " (unsaved — hit Save)"}
                  </p>
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setIcpSnapshot(null);
                      setIcpProfileId(null);
                    }}
                  >
                    Unlink
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {[
                    icpSnapshot.target_titles.length ? `${icpSnapshot.target_titles.length} titles` : null,
                    icpSnapshot.industries.length ? `${icpSnapshot.industries.length} industries` : null,
                    icpSnapshot.pain_points.length ? `${icpSnapshot.pain_points.length} pain points` : null,
                    icpSnapshot.buying_signals.length ? `${icpSnapshot.buying_signals.length} buying signals` : null,
                    icpSnapshot.exclude_titles.length || icpSnapshot.exclude_industries.length
                      ? "exclusions"
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ") || "Full profile stored"}
                  {" — the agent uses this full context on every run."}
                </p>
                <div className="grid gap-x-4 gap-y-1.5 sm:grid-cols-2 pt-2 text-xs">
                  {[
                    { label: "Job title", value: prospectJobTitle },
                    { label: "Industry", value: prospectIndustry },
                    { label: "Country", value: prospectCountry },
                    { label: "Company size", value: prospectCompanySize },
                  ].map((f) => (
                    <div key={f.label} className="flex justify-between gap-2">
                      <span className="text-muted-foreground">{f.label}</span>
                      <span className="font-medium text-right truncate">
                        {f.value || "Any"}
                      </span>
                    </div>
                  ))}
                </div>
                <p className="text-[11px] text-muted-foreground pt-1">
                  Search filters are imported from this profile. Unlink to edit them manually.
                </p>
              </div>
            )}

            <div className="grid gap-4 sm:grid-cols-2 pt-1">
              {!icpSnapshot && (
                <>
              <div className="space-y-1.5">
                <Label htmlFor="p-title">Job title</Label>
                <Input
                  id="p-title"
                  placeholder="e.g. Head of Sales"
                  value={prospectJobTitle}
                  onChange={(e) => setProspectJobTitle(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-industry">Industry</Label>
                <Input
                  id="p-industry"
                  placeholder="e.g. SaaS"
                  value={prospectIndustry}
                  onChange={(e) => setProspectIndustry(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-country">Country</Label>
                <Input
                  id="p-country"
                  placeholder="e.g. United States"
                  value={prospectCountry}
                  onChange={(e) => setProspectCountry(e.target.value)}
                />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="p-size">Company size</Label>
                <Input
                  id="p-size"
                  placeholder="e.g. 11-50"
                  value={prospectCompanySize}
                  onChange={(e) => setProspectCompanySize(e.target.value)}
                />
              </div>
                </>
              )}
              <div className="space-y-1.5">
                <Label htmlFor="p-target">New leads per run</Label>
                <Input
                  id="p-target"
                  type="number"
                  min={1}
                  max={25}
                  value={dailyLeadTarget}
                  onChange={(e) => setDailyLeadTarget(e.target.value)}
                />
              </div>
            </div>

            </>
          )}

        </PanelBody>
      </Panel>

      {/* Outreach sending */}
      <Panel className="border-border/60 bg-card/60">
        <PanelHeader className="pb-3">
          <PanelTitle className="font-semibold">
            Outreach Sending
          </PanelTitle>
        </PanelHeader>
        <PanelBody className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">Send first-touch emails</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                The agent writes and sends the opening email to uncontacted leads from your Gmail
              </p>
            </div>
            <Switch
              checked={canSendOutreach}
              onCheckedChange={setCanSendOutreach}
              aria-label="Auto send outreach"
            />
          </div>
          {canSendOutreach && (
            <div className="space-y-1.5 pt-1 max-w-xs">
              <Label htmlFor="p-max-emails">Max new emails per day</Label>
              <Input
                id="p-max-emails"
                type="number"
                min={0}
                max={100}
                value={maxDailyNewEmails}
                onChange={(e) => setMaxDailyNewEmails(e.target.value)}
              />
              {accountDailyCap !== null && (
                <p className="text-xs text-muted-foreground">
                  {Number(maxDailyNewEmails) > accountDailyCap ? (
                    <>
                      Your plan sends <strong>{accountDailyCap} emails a day</strong>, so this
                      setting cannot take effect above that. Change the account limit under{" "}
                      <Link to="/dashboard/deliverability" className="underline">
                        Deliverability → Daily send limit
                      </Link>
                      .
                    </>
                  ) : (
                    <>
                      Your plan sends up to {accountDailyCap} a day. To lower it — while warming
                      a domain, say — see{" "}
                      <Link to="/dashboard/deliverability" className="underline">
                        Deliverability → Daily send limit
                      </Link>
                      .
                    </>
                  )}
                </p>
              )}
            </div>
          )}
        </PanelBody>
      </Panel>

      {/* Value Propositions */}
      <Panel className="border-border/60 bg-card/60">
        <PanelHeader className="pb-3">
          <PanelTitle className="font-semibold">
            Value Propositions
          </PanelTitle>
        </PanelHeader>
        <PanelBody className="space-y-3">
          {valueProps.map((vp, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input
                placeholder={`Value prop ${i + 1}`}
                value={vp}
                onChange={(e) => handleValuePropChange(i, e.target.value)}
                className="flex-1"
              />
              <Button
                variant="ghost"
                size="icon"
                onClick={() => handleRemoveValueProp(i)}
                disabled={valueProps.length === 1}
                className="text-muted-foreground hover:text-destructive flex-shrink-0"
                aria-label="Remove value proposition"
              >
                <Trash2 className="w-4 h-4" />
              </Button>
            </div>
          ))}
          <Button
            variant="outline"
            size="sm"
            onClick={handleAddValueProp}
            className="gap-2 mt-1"
          >
            <Plus className="w-4 h-4" />
            Add Value Prop
          </Button>
        </PanelBody>
      </Panel>

      {/* Objection Handling */}
      <ObjectionLibrary />

      {/* Auto-reply settings */}
      <Panel className="border-border/60 bg-card/60">
        <PanelHeader className="pb-3">
          <PanelTitle className="font-semibold">
            Reply Handling
          </PanelTitle>
        </PanelHeader>
        <PanelBody className="space-y-4">
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">Reply to interested prospects</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Automatically send follow-up when a prospect expresses interest
              </p>
            </div>
            <Switch
              checked={autoReplyInterested}
              onCheckedChange={setAutoReplyInterested}
              aria-label="Auto reply to interested"
            />
          </div>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">Handle objections automatically</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Use configured responses to address common objections
              </p>
            </div>
            <Switch
              checked={autoHandleObjections}
              onCheckedChange={setAutoHandleObjections}
              aria-label="Auto handle objections"
            />
          </div>
          <div className="flex items-center justify-between">
            <div>
              <p className="text-sm font-medium">Book meetings automatically</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Send Calendly link when prospect requests a meeting
              </p>
            </div>
            <Switch
              checked={autoBookMeetings}
              onCheckedChange={setAutoBookMeetings}
              aria-label="Auto book meetings"
            />
          </div>

          {autoBookMeetings && (
            <div className="space-y-1.5 pt-1">
              <Label htmlFor="calendly-url">Calendly URL</Label>
              <Input
                id="calendly-url"
                placeholder="https://calendly.com/your-link"
                value={calendlyUrl}
                onChange={(e) => setCalendlyUrl(e.target.value)}
              />
            </div>
          )}
        </PanelBody>
      </Panel>

      {/* Save */}
      {config?.id ? <AgentMissionsSection agentId={config.id} /> : null}

      <div className="flex justify-end pb-4">
        <Button onClick={handleSave} disabled={saving} className="gap-2">
          {saving ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Save className="w-4 h-4" />
          )}
          {saving ? "Saving…" : "Save Configuration"}
        </Button>
      </div>
    </div>
  );
}
