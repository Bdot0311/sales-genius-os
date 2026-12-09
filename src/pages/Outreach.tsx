import { useState, useEffect, useCallback, useRef, useMemo } from "react";
import { useLocation } from "react-router-dom";
import { Analytics } from "@/lib/analytics";
import { DashboardLayout } from "@/components/dashboard/DashboardLayout";
import { PageHeader } from "@/components/dashboard/PageHeader";
import { Chip, Panel, PanelBody, PanelHeader, SectionLabel } from "@/components/dashboard/Panel";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue, SelectGroup, SelectLabel } from "@/components/ui/select";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { supabase } from "@/integrations/supabase/client";
import { useToast } from "@/hooks/use-toast";
import { ToastAction } from "@/components/ui/toast";
import { Loader2, Send, Sparkles, CalendarPlus, Settings2, Image, Upload, Wand2, Mail, FileText, Save, Shuffle, Check, X, Keyboard, Clock, AlertTriangle, Monitor, Smartphone } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import DOMPurify from "dompurify";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Calendar } from "@/components/ui/calendar";
import { format } from "date-fns";
import { cn } from "@/lib/utils";
import { SentEmailsTable } from "@/components/outreach/SentEmailsTable";
import { EmailDraftsTable } from "@/components/outreach/EmailDraftsTable";
import { Badge } from "@/components/ui/badge";
import { debounce } from "@/lib/utils";
import { EmailTemplateManager, UserEmailTemplate } from "@/components/outreach/EmailTemplateManager";
import { EmailPerformanceStats } from "@/components/outreach/EmailPerformanceStats";
import { EmailUsagePanel } from "@/components/outreach/EmailUsagePanel";

import { FollowUpSuggestion, FollowUpData } from "@/components/outreach/FollowUpSuggestion";
import { BarChart3, ListOrdered, Layout, Users } from "lucide-react";
import { LeadMultiSelect } from "@/components/outreach/LeadMultiSelect";
import { MultiLeadFields, MultiLeadEmails } from "@/components/outreach/MultiLeadCompose";
import { adoptUnassignedDraft, emptyComposeDraft, mergeSavedComposeDrafts, updateComposeDraft, type ComposeDrafts, type LeadComposeDraft } from "@/lib/outreach-compose-state";
import { stripHtmlToText, useLeadFirstTouch } from "@/lib/outreach-plain-text";
import { outreachLeadPages } from "@/lib/outreach-lead-pages";
import { BulkSendDialog } from "@/components/outreach/BulkSendDialog";
import { EmailQualityChecker, blockerSummary, redQualityRows, scoreEmailQuality } from "@/components/outreach/EmailQualityChecker";
import { EmailRubricPanel } from "@/components/outreach/EmailRubricPanel";
import { EmailAuditPanel } from "@/components/outreach/EmailAuditPanel";
import { readGeneratedEmail, readGeneratedSubject, stripLeadingSubject } from "@/lib/read-generated-email";
import { applyEmailQualityFix } from "@/lib/email-quality-fixes";
import { edgeErrorMessage } from "@/lib/edge-error";
import { bodyViolations, evaluateStoredSnapshots, repairToApprovedFacts } from "../../supabase/functions/_shared/evidence-contract";
import { repairShouting, shoutingTokens } from "../../supabase/functions/_shared/email-deliverability";
import { LeadResearchPanel, type LeadResearch } from "@/components/outreach/LeadResearchPanel";
import { SequencesList, MessageBlocksList } from "@/components/sequences";
import { AiSequenceBuilder } from "@/components/sequences/AiSequenceBuilder";
import { generateComplianceFooter, validateSenderDomain, checkSendTimeCompliance, parseSpintax } from "@/lib/compliance";
import { AlertCircle, Ban, ChevronLeft, ChevronRight } from "lucide-react";

// Opener words for the cold email framework
const OPENER_WORDS = [
  { value: "saw", label: "Saw", example: "Saw you recently raised..." },
  { value: "noticed", label: "Noticed", example: "Noticed you just expanded..." },
  { value: "you", label: "You", example: "You recently hired..." },
  { value: "how", label: "How", example: "How are you handling..." },
  { value: "spoke", label: "Spoke", example: "Spoke to [name] and..." },
  { value: "referred", label: "Referred", example: "Referred by [name]..." },
  { value: "remember", label: "Remember", example: "Remember when we met..." },
];

// Email templates for quick selection
const EMAIL_TEMPLATES = [
  {
    value: "introduction",
    label: "Cold Introduction",
    description: "First contact introduction",
    goal: "introduction",
    suggestedSubject: "quick q about {company}",
    category: "standard",
  },
  {
    value: "three_ideas",
    label: "Three Ideas",
    description: "Three specific applications grounded in this prospect's research and your offer",
    goal: "introduction",
    suggestedSubject: "ideas for {company}",
    category: "standard",
  },
  {
    value: "one_sentence",
    label: "One Sentence",
    description: "One researched application and a simple question in a single sentence",
    goal: "introduction",
    suggestedSubject: "{company} idea",
    category: "standard",
  },
  {
    value: "qualifying_question",
    label: "Qualifying Question",
    description: "Subject asks one yes/no question about the problem your offer solves; body tells them not to reply if it doesn't apply, and offers to show how you do it if it does",
    goal: "introduction",
    suggestedSubject: "quick question for {company}",
    category: "standard",
  },
  {
    value: "follow_up",
    label: "Follow-up",
    description: "Follow up on previous outreach",
    goal: "follow-up",
    suggestedSubject: "re: {company}",
    category: "standard",
  },
  {
    value: "meeting_request",
    label: "Meeting Request",
    description: "Request a quick call or meeting",
    goal: "meeting",
    suggestedSubject: "quick call — {company}?",
    category: "standard",
  },
  {
    value: "demo_invite",
    label: "Demo Invite",
    description: "Invite to see a product demo",
    goal: "demo",
    suggestedSubject: "15-min demo for {company}?",
    category: "standard",
  },
  {
    value: "proposal",
    label: "Proposal",
    description: "Send a proposal or offer",
    goal: "proposal",
    suggestedSubject: "proposal for {company}",
    category: "standard",
  },
  {
    value: "signal_funding",
    label: "Just Raised Funding",
    description: "They recently announced a funding round — ideal time to reach new budget holders",
    goal: "introduction",
    suggestedSubject: "congrats on the raise — quick q",
    category: "signal",
  },
  {
    value: "signal_new_exec",
    label: "New Executive Hire",
    description: "New leader just joined — they're evaluating tools and building their stack",
    goal: "introduction",
    suggestedSubject: "re: building your stack at {company}",
    category: "signal",
  },
  {
    value: "signal_job_posting",
    label: "Hiring Signal",
    description: "They're hiring for a role your product helps with — strong intent signal",
    goal: "introduction",
    suggestedSubject: "{company}'s {job} hire — quick thought",
    category: "signal",
  },
  {
    value: "signal_competitor",
    label: "Competitor Customer",
    description: "They're using a competitor — make the case to switch",
    goal: "introduction",
    suggestedSubject: "switching from {competitor}?",
    category: "signal",
  },
  {
    value: "signal_expansion",
    label: "Company Expansion",
    description: "They're expanding — new office, new market, or headcount growth",
    goal: "introduction",
    suggestedSubject: "scaling {company}'s outbound",
    category: "signal",
  },
  {
    value: "signal_dogfood",
    label: "Using a Competitor",
    description: "They are currently using a competitor product",
    goal: "introduction",
    suggestedSubject: "a better alternative to {competitor}",
    category: "signal",
  },
];

// AI auto-pick: choose the best template from EMAIL_TEMPLATES based on the lead's
// research data (funding, exec hires, hiring, expansion, etc.). Falls back to the
// cold introduction template when no buying signal is detected.
type EmailTemplate = (typeof EMAIL_TEMPLATES)[number];

// Where the sending signature comes from.
type SignatureSource = "gmail" | "custom" | "none";

function pickBestTemplate(lead: any): { template: EmailTemplate; reason: string } {
  const intro = EMAIL_TEMPLATES.find((t) => t.value === "introduction")!;
  if (!lead) return { template: intro, reason: "no lead data yet" };

  const byValue = (v: string) => EMAIL_TEMPLATES.find((t) => t.value === v) || intro;

  // Flatten any signal/news-shaped data the lead carries
  const signals = Array.isArray(lead.intent_signals) ? lead.intent_signals : [];
  const news = Array.isArray(lead.news) ? lead.news : [];
  const haystackParts: string[] = [];
  for (const s of [...signals, ...news]) {
    if (!s) continue;
    if (typeof s === "string") { haystackParts.push(s); continue; }
    haystackParts.push(String(s.category || s.type || ""));
    haystackParts.push(String(s.title || s.headline || s.summary || ""));
  }
  if (lead.funding_stage) haystackParts.push(String(lead.funding_stage));
  if (lead.notes) haystackParts.push(String(lead.notes));
  const hay = haystackParts.join(" ").toLowerCase();

  const has = (re: RegExp) => re.test(hay);

  // Priority order — strongest commercial signal wins
  if (lead.funding_total || lead.funding_stage || has(/\bfund(ing|ed)?\b|\braised?\b|\bseries [a-h]\b|\bseed round\b|\bipo\b/)) {
    return { template: byValue("signal_funding"), reason: "recent funding round detected" };
  }
  if (has(/\b(new|appointed|hired|joined)\s+(ceo|cto|cmo|cfo|chro|coo|cro|vp|head of|chief)\b|leadership change|exec(utive)? hire/)) {
    return { template: byValue("signal_new_exec"), reason: "recent executive hire" };
  }
  if (has(/\bhiring\b|\bjob (post|open)|\bopen role|\brecruit/) || lead.is_hiring) {
    return { template: byValue("signal_job_posting"), reason: "actively hiring for relevant roles" };
  }
  if (has(/\bexpan(d|sion|ding)\b|\bnew (office|market|region)\b|\blaunch(ed|ing)?\b|\bopen(ed|ing)? .* office\b/)) {
    return { template: byValue("signal_expansion"), reason: "company expansion detected" };
  }
  if (has(/\bmerger\b|\bacquir(ed|ition)\b|\bpartnership\b/)) {
    return { template: byValue("signal_new_exec"), reason: "M&A / partnership signal — likely stack changes" };
  }

  return { template: intro, reason: "no strong buying signal — cold intro" };
}

function getBestSendTime(lead: any): string {
  const loc = ((lead?.location || '') + ' ' + (lead?.company_location || '')).toLowerCase();
  let tz = 'America/New_York';
  if (/nyc|new york|est/.test(loc)) tz = 'America/New_York';
  else if (/los angeles|san francisco|pst|seattle|portland/.test(loc)) tz = 'America/Los_Angeles';
  else if (/chicago|cst|dallas|houston/.test(loc)) tz = 'America/Chicago';
  else if (/london|uk|england/.test(loc)) tz = 'Europe/London';
  const label = tz.split('/')[1]?.replace('_', ' ') || 'ET';
  return `Best time: Tue–Thu, 8–10am ${label}`;
}

function scoreSubjectLine(subject: string, lead?: any): { score: number; flags: string[] } {
  if (!subject) return { score: 100, flags: [] };
  let score = 100;
  const flags: string[] = [];

  if (subject.length > 60) { score -= 20; flags.push('Over 60 characters'); }
  if (subject.length > 0 && subject.length < 10) { score -= 20; flags.push('Too short'); }
  if (/^re:|^fwd:/i.test(subject)) { score -= 25; flags.push('Fake reply/forward prefix'); }
  if (/\b[A-Z]{3,}\b/.test(subject)) { score -= 15; flags.push('All-caps words'); }

  if (lead) {
    const firstName = lead.contact_name?.split(' ')[0]?.toLowerCase() || '';
    const company = lead.company_name?.toLowerCase() || '';
    const sub = subject.toLowerCase();
    if ((firstName && sub.includes(firstName)) || (company && sub.includes(company))) {
      score += 10;
    }
  }

  score = Math.max(0, Math.min(100, score));
  return { score, flags };
}

interface EmailVariant {
  id: string;
  subject: string;
  body: string;
  label?: string;
}

interface EmailDraft {
  id: string;
  subject: string | null;
  body: string | null;
  tone: string | null;
  trigger_context: string | null;
  opener_word: string | null;
  lead_id: string | null;
  updated_at: string;
  leads?: { contact_name: string; company_name: string } | null;
}

const PLACEHOLDER_TOKEN_REGEX = /\[(?:name|company|first\s*name|full\s*name)\]|\{\{\s*(?:name|company|first\s*name|full\s*name)\s*\}\}|\{(?:name|company|first\s*name|full\s*name)\}|<(?:name|company|first\s*name|full\s*name)>/gi;

function cleanLeadValue(value: unknown) {
  return typeof value === "string" ? value.trim() : "";
}

function buildLeadPersonalizationFact(lead?: any) {
  const company = cleanLeadValue(lead?.company_name);
  const jobTitle = cleanLeadValue(lead?.job_title);
  const industry = cleanLeadValue(lead?.industry);
  const employeeCount = cleanLeadValue(lead?.employee_count || lead?.company_size);

  if (company && jobTitle && employeeCount) return `${jobTitle} at ${company} with a ${employeeCount}-person team`;
  if (company && jobTitle) return `${jobTitle} at ${company}`;
  if (company && industry) return `${company}'s ${industry} team`;
  if (company) return company;
  if (jobTitle && industry) return `${jobTitle} leaders in ${industry}`;
  if (jobTitle) return `${jobTitle} leaders`;
  if (industry) return `${industry} teams`;
  return "this account";
}

function applyPersonalizationFixLocally(email: string, lead?: any) {
  const company = cleanLeadValue(lead?.company_name);
  const firstName = cleanLeadValue(lead?.contact_name).split(/\s+/)[0] || "there";
  const leadFact = buildLeadPersonalizationFact(lead);
  const teamReference = company ? `the team at ${company}` : leadFact;
  const businessReference = company || leadFact;

  return email
    .replace(PLACEHOLDER_TOKEN_REGEX, (match) => {
      const lower = match.toLowerCase();
      if (lower.includes("first") || lower.includes("name")) return firstName;
      if (lower.includes("company")) return businessReference;
      return leadFact;
    })
    .replace(/\byour company\b/gi, businessReference)
    .replace(/\byour business\b/gi, businessReference)
    .replace(/\byour team\b/gi, teamReference)
    .replace(/\bsomeone like you\b/gi, leadFact)
    .replace(/\bcompanies like yours\b/gi, company ? `companies like ${company}` : leadFact)
    .replace(/\bteams like yours\b/gi, company ? `teams like ${company}` : teamReference);
}

/** Gmail thread a studio send enters when this lead has already replied in one. */
async function repliedGmailThreadId(leadId: string): Promise<string | undefined> {
  const { data: repliedThread } = await supabase
    .from('sent_emails')
    .select('gmail_thread_id')
    .eq('lead_id', leadId)
    .not('replied_at', 'is', null)
    .not('gmail_thread_id', 'is', null)
    .order('replied_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  const id = repliedThread?.gmail_thread_id;
  return typeof id === 'string' && id ? id : undefined;
}

const Outreach = () => {
  const { toast } = useToast();
  const location = useLocation();
  const [activeTab, setActiveTab] = useState(() => {
    const tab = new URLSearchParams(location.search).get("tab");
    return ["compose", "sequences", "blocks", "sent", "drafts", "performance"].includes(tab ?? "")
      ? (tab as string)
      : "compose";
  });
  const [leads, setLeads] = useState<any[]>([]);
  /*
   * Two pieces of state for one idea.
   *
   * selectedLeadIds is the campaign: who this email is for. selectedLead is
   * the one currently on screen, and it is always a member of that set.
   *
   * Splitting them is what makes this a change of about thirty lines rather
   * than of the fifty-two places that read selectedLead. Every one of those
   * still means "the lead being previewed", which is exactly what it meant
   * before; what is new is that there can be others behind it.
   */
  const [selectedLead, setSelectedLead] = useState("");
  // Gmail thread Send Now enters when this lead has already replied.
  // Empty while that lookup is in flight, and when there is no such thread.
  const [replyThreadId, setReplyThreadId] = useState<string | undefined>();
  const activeLeadRef = useRef(selectedLead);
  activeLeadRef.current = selectedLead;
  const [selectedLeadIds, setSelectedLeadIds] = useState<string[]>([]);
  // Opened by Send when the selection is more than one person, never by a
  // button of its own. See the mount at the end of this component.
  const [bulkSendOpen, setBulkSendOpen] = useState(false);
  const [emailTone, setEmailTone] = useState("professional");
  const [openerWord, setOpenerWord] = useState("");
  const [composeDrafts, setComposeDrafts] = useState<ComposeDrafts>({});
  const updateLeadCompose = useCallback((leadId: string, patch: Partial<LeadComposeDraft>) => {
    setComposeDrafts((current) => updateComposeDraft(current, leadId, patch));
  }, []);
  useEffect(() => {
    if (selectedLead) setComposeDrafts((prev) => adoptUnassignedDraft(prev, selectedLead));
  }, [selectedLead]);
  const currentCompose = composeDrafts[selectedLead] ?? emptyComposeDraft;
  const triggerContext = currentCompose.trigger;
  const subjectLine = currentCompose.subject;
  const generatedEmail = currentCompose.body;
  const currentDraftId = currentCompose.draftId;
  const setTriggerContext = (trigger: string) => updateLeadCompose(selectedLead, { trigger });
  const setSubjectLine = (subject: string) => updateLeadCompose(selectedLead, { subject });
  const setGeneratedEmail = (body: string) => updateLeadCompose(selectedLead, { body });
  const setCurrentDraftId = (draftId: string | null) => updateLeadCompose(selectedLead, { draftId });
  const selectedComposeLeads = selectedLeadIds.map((id) => leads.find((lead) => lead.id === id)).filter((lead): lead is NonNullable<typeof lead> => Boolean(lead));
  const [businessDescription, setBusinessDescription] = useState("");
  const [isGeneratingSubject, setIsGeneratingSubject] = useState(false);
  const [isGeneratingTrigger, setIsGeneratingTrigger] = useState(false);

  // Per-lead website research brief (shared engine with the AI SDR agent).
  const [leadResearch, setLeadResearch] = useState<LeadResearch | null>(null);
  const [trustedPayloads, setTrustedPayloads] = useState<unknown[]>([]);
  const [researchLoading, setResearchLoading] = useState(false);
  const [researchRefreshing, setResearchRefreshing] = useState(false);

  const [isGenerating, setIsGenerating] = useState(false);
  const [generatingLeadId, setGeneratingLeadId] = useState<string | null>(null);
  const [fixingCheck, setFixingCheck] = useState<string | null>(null);
  const [isSending, setIsSending] = useState(false);
  const [signature, setSignature] = useState("");
  const [senderProfileName, setSenderProfileName] = useState("");
  const [signatureDialogOpen, setSignatureDialogOpen] = useState(false);
  const [isSavingSignature, setIsSavingSignature] = useState(false);
  // Signature is optional: pull from Gmail, write a custom one, or skip entirely.
  const [signatureSource, setSignatureSource] = useState<SignatureSource | null>(null);
  const [isFetchingGmailSignature, setIsFetchingGmailSignature] = useState(false);
  const [isUploadingLogo, setIsUploadingLogo] = useState(false);
  const [isSavingDraft, setIsSavingDraft] = useState(false);
  const [sentCount, setSentCount] = useState(0);
  const [draftsCount, setDraftsCount] = useState(0);
  // "auto" means the AI picks the best template from the lead's research signals.
  // Any explicit value overrides the auto-pick.
  const [selectedTemplate, setSelectedTemplate] = useState("auto");
  const [emailVariants, setEmailVariants] = useState<EmailVariant[]>([]);
  const [isGeneratingVariants, setIsGeneratingVariants] = useState(false);
  const [showVariantPicker, setShowVariantPicker] = useState(false);
  const [currentTemplateId, setCurrentTemplateId] = useState<string | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(true);
  const [use4SentenceFramework, setUse4SentenceFramework] = useState(false);
  const [showFollowUpSuggestion, setShowFollowUpSuggestion] = useState(false);
  const [lastSentEmailInfo, setLastSentEmailInfo] = useState<{
    leadId: string;
    leadName: string;
    leadEmail: string;
    companyName: string;
    subject: string;
    /** The email that was actually sent, so a follow-up can avoid restating it. */
    body: string;
    jobTitle?: string;
    industry?: string;
    companyDescription?: string;
    technologies?: string[];
  } | null>(null);
  
  // Multi-sender state
  const [connectedAccounts, setConnectedAccounts] = useState<Array<{ id: string; email: string }>>([]);
  const [selectedSenderId, setSelectedSenderId] = useState("");
  
  // Schedule state
  const [scheduleDate, setScheduleDate] = useState<Date | undefined>(undefined);
  const [scheduleTime, setScheduleTime] = useState("09:00");
  const [isScheduling, setIsScheduling] = useState(false);
  const [schedulePopoverOpen, setSchedulePopoverOpen] = useState(false);

  // Daily email limit state
  const [dailyEmailLimit, setDailyEmailLimit] = useState(10);
  const [dailyEmailsSent, setDailyEmailsSent] = useState(0);
  const [isSavingLimit, setIsSavingLimit] = useState(false);

  // Follow-up reminders state
  const [dueFollowUps, setDueFollowUps] = useState<Array<{ id: string; subject: string; lead_id: string | null; due_date: string }>>([]);

  // P0.1 — Plain text first-touch toggle. A replied lead starts warm so the
  // HTML signature is kept. Every other lead, and a lookup that fails, starts
  // as a first touch. Changing leads resets the choice; moving the switch
  // sticks even if that lookup comes back later.
  const [isFirstTouch, setIsFirstTouch] = useLeadFirstTouch(selectedLead, async (leadId) => {
    const { data, error } = await supabase
      .from("sent_emails")
      .select("id")
      .eq("lead_id", leadId)
      .not("replied_at", "is", null)
      .limit(1);
    return { data, error };
  });

  // P1.2 — Auto-queue follow-up
  const [autoQueueFollowUp, setAutoQueueFollowUp] = useState(false);

  // P3.1 — Mobile preview
  const [previewMode, setPreviewMode] = useState<"desktop" | "mobile">("desktop");

  // Compliance state
  const [complianceSettings, setComplianceSettings] = useState({
    physicalAddress: "",
    includeUnsubscribe: true,
    includeComplianceFooter: true,
    userId: "",
  });
  const [domainWarnings, setDomainWarnings] = useState<string[]>([]);
  const [sendTimeWarning, setSendTimeWarning] = useState<string | null>(null);
  const [useSpintax, setUseSpintax] = useState(false);

  useEffect(() => {
    loadLeads();
    loadSignature();
    loadBusinessDescription();
    loadCounts();
    loadConnectedAccounts();
    loadDailyEmailLimit();
    loadDueFollowUps();
    loadComplianceSettings();
  }, []);

  // Completed background drafts are owner-scoped and read back into the same
  // recipient slots used by the composer. Local edits always win over polling.
  useEffect(() => {
    if (selectedLeadIds.length < 2) return;
    let cancelled = false;
    let reading = false;
    const refresh = async () => {
      if (reading) return;
      reading = true;
      try {
        const { data: { user } } = await supabase.auth.getUser();
        if (!user || cancelled) return;
        const saved: Array<{ id: string; lead_id: string | null; subject: string | null; body: string | null; trigger_context: string | null }> = [];
        for (let offset = 0; offset < selectedLeadIds.length; offset += 100) {
          const { data, error } = await supabase.from("email_drafts")
            .select("id, lead_id, subject, body, trigger_context")
            .eq("user_id", user.id).in("lead_id", selectedLeadIds.slice(offset, offset + 100))
            .order("updated_at", { ascending: false });
          if (error) throw error;
          saved.push(...(data ?? []));
        }
        if (!cancelled) setComposeDrafts((current) => mergeSavedComposeDrafts(current, saved));
      } catch (error) {
        if (!cancelled) console.warn("Could not refresh Studio drafts", error instanceof Error ? error.message : "Draft read failed");
      } finally {
        reading = false;
      }
    };
    void refresh();
    const interval = window.setInterval(() => void refresh(), 10000);
    return () => { cancelled = true; window.clearInterval(interval); };
  }, [selectedLeadIds]);

  // Prefill compose from navigation state (e.g. AI Sequence Builder → Open in Compose)
  useEffect(() => {
    const state = (location?.state as any) || null;
    if (!state) return;
    const { prefillSubject, prefillBody } = state;
    if (prefillSubject || prefillBody) {
      if (prefillSubject) setSubjectLine(String(prefillSubject));
      if (prefillBody) setGeneratedEmail(String(prefillBody));
      setActiveTab("compose");
      // Clear the state so refresh/back doesn't re-apply it
      try { window.history.replaceState({ ...window.history.state, usr: null }, ""); } catch {}
    }
  }, [location?.state]);

  const loadDueFollowUps = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const now = new Date().toISOString();
    const { data } = await supabase
      .from("activities")
      .select("id, subject, lead_id, due_date")
      .eq("user_id", user.id)
      .eq("type", "follow_up")
      .eq("completed", false)
      .lte("due_date", now)
      .order("due_date", { ascending: true })
      .limit(5);
    if (data) setDueFollowUps(data);
  };

  const dismissFollowUpReminder = async (id: string) => {
    await supabase.from("activities").update({ completed: true }).eq("id", id);
    setDueFollowUps(prev => prev.filter(f => f.id !== id));
  };

  const loadDailyEmailLimit = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { data } = await supabase
      .from('subscriptions')
      .select('daily_email_limit, daily_emails_sent, daily_emails_reset_at')
      .eq('user_id', user.id)
      .eq('status', 'active')
      .maybeSingle();
    if (data) {
      const now = new Date();
      const resetAt = data.daily_emails_reset_at ? new Date(data.daily_emails_reset_at) : new Date(0);
      const todayMidnight = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()));
      setDailyEmailLimit(data.daily_email_limit || 10);
      setDailyEmailsSent(resetAt < todayMidnight ? 0 : (data.daily_emails_sent || 0));
    }
  };

  const saveDailyLimit = async (newLimit: number) => {
    if (newLimit < 1) return;
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    setIsSavingLimit(true);
    const { error } = await supabase
      .from('subscriptions')
      .update({ daily_email_limit: newLimit } as any)
      .eq('user_id', user.id)
      .eq('status', 'active');
    setIsSavingLimit(false);
    if (!error) {
      setDailyEmailLimit(newLimit);
      toast({ title: "Daily limit updated", description: `Set to ${newLimit} emails/day` });
    }
  };

  const loadConnectedAccounts = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const { data } = await supabase
      .from('integrations')
      .select('id, connected_email')
      .eq('user_id', user.id)
      .eq('integration_id', 'google')
      .eq('is_active', true);
    
    if (data && data.length > 0) {
      const accounts = data.map(row => ({
        id: row.id,
        email: row.connected_email || 'Unknown account',
      }));
      setConnectedAccounts(accounts);
      // Auto-select first account if none selected
      if (!selectedSenderId && accounts.length > 0) {
        setSelectedSenderId(accounts[0].id);
      }
    }
  };

  // Keyboard shortcuts: Ctrl+G to generate, Ctrl+Enter to send
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Only trigger when on compose tab and not in a text input that needs these keys

      // Ctrl+G to generate email
      if (activeTab === "compose" && e.ctrlKey && e.key === 'g') {
        e.preventDefault();
        if (!isGenerating && selectedLead) {
          generateForSelection();
        }
      }

      // Ctrl+Enter to send email
      if (activeTab === "compose" && e.ctrlKey && e.key === 'Enter') {
        e.preventDefault();
        if (!isSending && selectedLead && generatedEmail) {
          sendEmail();
        }
      }

      // Ctrl+S to save draft
      if (activeTab === "compose" && e.ctrlKey && e.key === 's') {
        e.preventDefault();
        if (!isSavingDraft && (selectedLead || subjectLine || generatedEmail)) {
          saveDraft();
        }
      }

      // Ctrl+D to switch to drafts tab
      if (e.ctrlKey && e.key === 'd') {
        e.preventDefault();
        setActiveTab("drafts");
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [activeTab, isGenerating, isSending, selectedLead, generatedEmail, isSavingDraft, subjectLine]);

  const loadCounts = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    const [sentResult, draftsResult] = await Promise.all([
      supabase.from('sent_emails').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
      supabase.from('email_drafts').select('id', { count: 'exact', head: true }).eq('user_id', user.id),
    ]);
    setSentCount(sentResult.count || 0);
    setDraftsCount(draftsResult.count || 0);
  };

  const loadLeads = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    try {
      const data = await outreachLeadPages((from, to) => supabase.from("leads").select("*").eq("user_id", user.id).order("id").range(from, to));
      setLeads(data);
    } catch (error) {
      toast({ title: "Could not load leads", description: error instanceof Error ? error.message : "Please retry.", variant: "destructive" });
    }
  };

  const loadSignature = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    
    const { data } = await supabase
      .from("profiles")
      .select("email_signature, signature_source, full_name, email")
      .eq("id", user.id)
      .maybeSingle();
    
    if (data?.email_signature) {
      setSignature(data.email_signature);
    }
    setSignatureSource(
      (data?.signature_source as SignatureSource | null) ?? (data?.email_signature ? "custom" : null),
    );

    const defaultName = data?.full_name?.trim() || data?.email?.split("@")[0] || user.email?.split("@")[0] || "";
    setSenderProfileName(defaultName);
  };

  // Pull the signature the user already has configured in Gmail.
  const importGmailSignature = async () => {
    setIsFetchingGmailSignature(true);
    try {
      const { data, error } = await supabase.functions.invoke("gmail-signature", { body: {} });
      if (error) throw error;
      if (data?.error) throw new Error(data.error);
      if (!data?.signature) {
        toast({
          title: "No Gmail signature found",
          description: data?.message ?? "Add one in Gmail, or write a custom signature here.",
        });
        return;
      }
      setSignature(data.signature);
      setSignatureSource("gmail");
      await supabase
        .from("profiles")
        .update({ signature_source: "gmail", email_signature: data.signature })
        .eq("id", (await supabase.auth.getUser()).data.user!.id);
      toast({
        title: "Gmail signature connected",
        description: "Outreach Studio and the AI SDR will use your Gmail signature.",
      });
    } catch (e: any) {
      toast({ title: "Couldn't read your Gmail signature", description: e.message, variant: "destructive" });
    } finally {
      setIsFetchingGmailSignature(false);
    }
  };

  const loadComplianceSettings = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    const { data } = await supabase
      .from("profiles")
      .select("*")
      .eq("id", user.id)
      .maybeSingle();

    if (data) {
      const profileData = data as Record<string, unknown>;
      setComplianceSettings({
        physicalAddress: (profileData.physical_address as string) || "",
        includeUnsubscribe: profileData.include_unsubscribe !== false,
        includeComplianceFooter: profileData.include_compliance_footer !== false,
        userId: user.id,
      });
    }
  };

  const formatNameFromEmail = (email: string) => {
    const localPart = email.split("@")[0] || "";
    return localPart
      .replace(/[._-]+/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
      .join(" ");
  };

  const getSenderName = () => {
    if (senderProfileName.trim()) {
      return senderProfileName.trim();
    }

    const selectedAccountEmail =
      connectedAccounts.find((account) => account.id === selectedSenderId)?.email ||
      connectedAccounts[0]?.email || "";

    return formatNameFromEmail(selectedAccountEmail);
  };

  const resolveSenderName = async () => {
    const currentSenderName = getSenderName();
    if (currentSenderName) {
      return currentSenderName;
    }

    const { data: { user } } = await supabase.auth.getUser();
    return formatNameFromEmail(user?.email || "");
  };

  const escapeRegExp = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const stripTrailingPlaceholderName = (body: string) => {
    const lines = body.trimEnd().split(/\r?\n/);

    while (lines.length > 0 && !lines[lines.length - 1].trim()) {
      lines.pop();
    }

    if (lines.length === 0) return "";

    const lastLine = lines[lines.length - 1].trim();
    const isPlaceholderName = /^(?:\[name\]|\{name\}|\{\{\s*name\s*\}\}|<name>|name)$/i.test(lastLine);

    if (!isPlaceholderName) {
      return body.trimEnd();
    }

    lines.pop();

    while (lines.length > 0 && !lines[lines.length - 1].trim()) {
      lines.pop();
    }

    const trailingLine = lines[lines.length - 1]?.trim() || "";
    const isSignOff = /^(best(?: regards)?|regards|thanks|thank you|sincerely|cheers)[\s,!.:-]*$/i.test(trailingLine);

    return isSignOff ? lines.join("\n") : body.trimEnd();
  };

  const sanitizeGeneratedEmailBody = (body: string) => {
    const withoutPlaceholders = body
      .replace(/\[(?:name|company|first\s*name|full\s*name)\]/gi, "")
      .replace(/\{\{\s*(?:name|company|first\s*name|full\s*name)\s*\}\}/gi, "")
      .replace(/\{(?:name|company|first\s*name|full\s*name)\}/gi, "")
      .replace(/<(?:name|company|first\s*name|full\s*name)>/gi, "")
      .replace(/[ \t]+\n/g, "\n");

    return stripTrailingPlaceholderName(withoutPlaceholders).trim();
  };

  const hasSenderAsOwnLine = (content: string, senderName: string) => {
    if (!senderName) return false;
    const senderLineRegex = new RegExp(`(^|\\n)\\s*${escapeRegExp(senderName)}\\s*(\\n|$)`, "i");
    return senderLineRegex.test(content);
  };

  const appendSenderLine = (body: string, senderName: string) => {
    const trimmedBody = stripTrailingPlaceholderName(body);
    if (!senderName || hasSenderAsOwnLine(trimmedBody, senderName)) {
      return trimmedBody;
    }

    const lines = trimmedBody.split(/\r?\n/);
    let lastNonEmptyIndex = -1;

    for (let i = lines.length - 1; i >= 0; i--) {
      if (lines[i].trim()) {
        lastNonEmptyIndex = i;
        break;
      }
    }

    if (lastNonEmptyIndex >= 0) {
      const signOffLine = lines[lastNonEmptyIndex].trim();
      const isSignOff = /^(best(?: regards)?|regards|thanks|thank you|sincerely)[\s,!.:-]*$/i.test(signOffLine);

      if (isSignOff) {
        const hasTextAfterSignOff = lines.slice(lastNonEmptyIndex + 1).some((line) => line.trim().length > 0);
        if (!hasTextAfterSignOff) {
          return [...lines.slice(0, lastNonEmptyIndex + 1), senderName].join("\n");
        }
      }
    }

    return `${trimmedBody}\n${senderName}`;
  };

  const buildEmailBodyWithSignature = (baseEmailBody: string, resolvedSenderName?: string, firstTouch?: boolean, leadId?: string) => {
    const senderName = (resolvedSenderName ?? getSenderName()).trim();
    const normalizedSender = senderName.toLowerCase();
    const useFirstTouch = firstTouch !== undefined ? firstTouch : isFirstTouch;

    // Apply spintax if enabled
    let processedBody = useSpintax ? parseSpintax(baseEmailBody) : baseEmailBody;

    const rawSignature = signature
      .replace(/width=["']150["']/gi, 'width="320"')
      .replace(/max-width:\s*150px/gi, 'max-width:320px');

    // First-touch mode strips HTML for better inbox placement, but if the
    // signature is image-only (e.g. just a logo) stripping yields an empty
    // string and the signature disappears entirely. Fall back to the raw HTML
    // signature in that case so users always see their signature appended.
    const strippedSignature = stripHtmlToText(rawSignature);
    const signatureForEmail = useFirstTouch
      ? (strippedSignature.trim().length > 0 ? strippedSignature : rawSignature)
      : rawSignature;

    const signatureText = signatureForEmail
      .replace(/<[^>]+>/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .toLowerCase();

    const signatureHasSender = normalizedSender && signatureText.includes(normalizedSender);
    const cleanedBaseEmailBody = stripTrailingPlaceholderName(processedBody);
    const bodyWithSender = signatureHasSender
      ? cleanedBaseEmailBody
      : appendSenderLine(cleanedBaseEmailBody, senderName);

    let emailBody = signatureForEmail ? `${bodyWithSender}\n\n${signatureForEmail}` : bodyWithSender;

    // Add compliance footer
    if (complianceSettings.includeComplianceFooter && complianceSettings.physicalAddress) {
      const footer = generateComplianceFooter({
        includeUnsubscribe: complianceSettings.includeUnsubscribe,
        includePhysicalAddress: true,
        userId: complianceSettings.userId,
        leadId,
        physicalAddress: complianceSettings.physicalAddress,
      });
      if (footer) {
        emailBody = `${emailBody}\n\n---\n${footer}`;
      }
    }

    return emailBody;
  };

  const loadBusinessDescription = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    
    const { data } = await supabase
      .from("profiles")
      .select("business_description")
      .eq("id", user.id)
      .single();
    
    if (data?.business_description) {
      setBusinessDescription(data.business_description);
    }
  };

  const saveBusinessDescription = async (value: string) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;
    
    await supabase
      .from("profiles")
      .update({ business_description: value } as any)
      .eq("id", user.id);
  };

  const debouncedSaveBusinessDescription = useCallback(
    debounce((value: string) => saveBusinessDescription(value), 1000),
    []
  );

  const handleBusinessDescriptionChange = (value: string) => {
    setBusinessDescription(value);
    debouncedSaveBusinessDescription(value);
  };

  const saveSignature = async () => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    setIsSavingSignature(true);
    try {
      // Use upsert so it works even if the profile row doesn't exist yet
      const { error } = await supabase
        .from("profiles")
        .update({ email_signature: signature, signature_source: signature ? "custom" : "none" })
        .eq("id", user.id);
      setSignatureSource(signature ? "custom" : "none");

      if (error) throw error;

      // Verify it was actually persisted
      const { data: check } = await supabase
        .from("profiles")
        .select("email_signature")
        .eq("id", user.id)
        .maybeSingle();

      if (signature && !check?.email_signature) {
        throw new Error("Signature did not save — check Supabase RLS policies on the profiles table.");
      }

      toast({
        title: "Signature saved",
        description: "Your email signature has been updated",
      });
      setSignatureDialogOpen(false);
    } catch (error: any) {
      toast({
        title: "Error saving signature",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setIsSavingSignature(false);
    }
  };

  const handleLogoUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast({
        title: "Invalid file type",
        description: "Please upload an image file (PNG, JPG, etc.)",
        variant: "destructive",
      });
      return;
    }

    if (file.size > 2 * 1024 * 1024) {
      toast({
        title: "File too large",
        description: "Please upload an image smaller than 2MB",
        variant: "destructive",
      });
      return;
    }

    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    setIsUploadingLogo(true);
    try {
      const fileExt = file.name.split('.').pop();
      const fileName = `${user.id}/logo-${Date.now()}.${fileExt}`;

      const { error: uploadError } = await supabase.storage
        .from('signature-logos')
        .upload(fileName, file, { upsert: true });

      if (uploadError) throw uploadError;

      const { data: { publicUrl } } = supabase.storage
        .from('signature-logos')
        .getPublicUrl(fileName);

      const imgHtml = `<img src="${publicUrl}" alt="Email signature logo" width="320" style="display:block;max-width:320px;width:100%;height:auto;margin-top:8px;" />`;

      setSignature(prev => prev ? `${prev}\n${imgHtml}` : imgHtml);

      toast({
        title: "Logo uploaded",
        description: "Your logo has been added to the signature",
      });
    } catch (error: any) {
      toast({
        title: "Error uploading logo",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setIsUploadingLogo(false);
      event.target.value = '';
    }
  };

  // Overrides exist because callers save immediately after setState, and the
  // closure still holds the pre-edit value at that point. An applied rubric fix
  // used to change the textarea and persist nothing.
  const saveDraft = async (overrides?: { subject?: string; body?: string }) => {
    const { data: { user } } = await supabase.auth.getUser();
    if (!user) return;

    setIsSavingDraft(true);
    try {
      const draftData = {
        user_id: user.id,
        lead_id: selectedLead || null,
        subject: (overrides?.subject ?? subjectLine) || null,
        body: (overrides?.body ?? generatedEmail) || null,
        tone: emailTone,
        trigger_context: triggerContext || null,
        opener_word: openerWord || null,
        updated_at: new Date().toISOString(),
      };

      if (currentDraftId) {
        const { error } = await supabase
          .from('email_drafts')
          .update(draftData)
          .eq('id', currentDraftId);
        if (error) throw error;
      } else {
        const { data, error } = await supabase
          .from('email_drafts')
          .insert(draftData)
          .select()
          .single();
        if (error) throw error;
        setCurrentDraftId(data.id);
      }

      toast({
        title: "Draft saved",
        description: "Your email draft has been saved",
      });
      loadCounts();
    } catch (error: any) {
      toast({
        title: "Error saving draft",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setIsSavingDraft(false);
    }
  };

  const loadDraft = (draft: EmailDraft) => {
    focusLead(draft.lead_id || "");
    updateLeadCompose(draft.lead_id || "", { draftId: draft.id, subject: draft.subject || "", body: draft.body || "", trigger: draft.trigger_context || "" });
    setEmailTone(draft.tone || "professional");
    setOpenerWord(draft.opener_word || "");
    setActiveTab("compose");
    toast({
      title: "Draft loaded",
      description: "Your draft has been loaded into the composer",
    });
  };

  const generateSubjectLine = async (leadId = selectedLead) => {
    if (!leadId) {
      toast({
        title: "Select a lead first",
        description: "Please select a lead to generate a subject line",
        variant: "destructive",
      });
      return;
    }

    setIsGeneratingSubject(true);
    try {
      const lead = leads.find((l) => l.id === leadId);
      const template = selectedTemplate === "auto" ? pickBestTemplate(lead).template : resolveActiveTemplate();
      const { data, error } = await supabase.functions.invoke("generate-email", {
        body: {
          lead,
          tone: emailTone,
          goal: "subject_only",
          templateGoal: template?.goal || "introduction",
          templateValue: template?.value || "",
          templateDescription: template?.description || "",
          triggerContext: (composeDrafts[leadId] ?? emptyComposeDraft).trigger,
          openerWord: openerWord === "auto" ? "" : openerWord,
          businessDescription,
        },
      });

      // A 200 carrying { error } is a refusal with a reason, not a success.
      // Reading .email off it threw a type error that was then shown to the
      // user in place of the explanation sitting next to it.
      updateLeadCompose(leadId, { subject: readGeneratedSubject(data, error) });
      toast({
        title: "Subject line generated",
        description: "AI has created a subject line for you",
      });
    } catch (error: any) {
      toast({
        title: "Error generating subject",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setIsGeneratingSubject(false);
    }
  };

  const generateTriggerContext = async (leadId = selectedLead) => {
    if (!leadId) {
      toast({
        title: "Select a lead first",
        description: "Please select a lead to generate trigger context",
        variant: "destructive",
      });
      return;
    }

    setIsGeneratingTrigger(true);
    try {
      const lead = leads.find((l) => l.id === leadId);
      const { data, error } = await supabase.functions.invoke("generate-email", {
        body: {
          lead,
          tone: emailTone,
          goal: "trigger_context",
          openerWord: openerWord === "auto" ? "" : openerWord,
          businessDescription,
        },
      });

      updateLeadCompose(leadId, { trigger: readGeneratedEmail(data, error).trim() });
      toast({
        title: "Trigger context generated",
        description: "AI created a personalized opener for you",
      });
    } catch (error: any) {
      toast({
        title: "Error generating trigger",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setIsGeneratingTrigger(false);
    }
  };


  /** Choose who the campaign is for, keeping the preview pointed at a member. */
  const chooseLeads = (ids: string[]) => {
    setSelectedLeadIds(ids);
    if (ids.length === 0) setSelectedLead("");
    else if (!ids.includes(selectedLead)) setSelectedLead(ids[0]);
  };

  /** Put one lead on screen, and make it the whole selection. */
  const focusLead = (id: string) => {
    setSelectedLead(id);
    setSelectedLeadIds(id ? [id] : []);
  };

  /*
   * Writing for everyone selected.
   *
   * Handed to the same queue the agent drafts through, rather than looped here.
   * The Bulk Send dialog this replaces ran its generations in the browser, so
   * closing the tab stopped the batch partway with no record of where it got
   * to; the queue survives navigation, reports into the shell banner, resolves
   * the goal per lead and skips anyone who already has a draft.
   */
  const queueDraftsForSelection = async () => {
    const template = resolveActiveTemplate();
    setIsGenerating(true);
    try {
      const { data, error } = await supabase.functions.invoke("queue-draft-batch", {
        body: {
          lead_ids: selectedLeadIds,
          goal: template?.goal || "introduction",
          request_text: `Outreach Studio — ${selectedLeadIds.length} leads`,
          // The one-lead path sends these on the generate-email call. The queue
          // used to keep only the goal, so a batch was written without the
          // offer, template, tone or opener the composer was showing.
          templateValue: template?.value || "",
          tone: emailTone,
          openerWord: openerWord === "auto" ? "" : openerWord,
          use4SentenceFramework,
          businessDescription,
        },
      });
      if (error) throw error;
      if (data?.error) throw new Error(String(data.error));

      const queued = Number(data?.queued ?? 0);
      const alreadyQueued = Number(data?.already_queued ?? 0);
      if (queued === 0 && alreadyQueued > 0) {
        toast({
          title: "Already in the queue",
          description: `All ${alreadyQueued} of these are already waiting to be drafted.`,
        });
        return;
      }
      toast({
        title: `Drafting ${queued} ${queued === 1 ? "email" : "emails"}`,
        description:
          `They are written in the background and appear in Drafts as they finish, ` +
          `so you can close this tab.` +
          (alreadyQueued > 0 ? ` ${alreadyQueued} were already queued.` : ""),
      });
    } catch (e) {
      toast({
        title: "Could not start the batch",
        description: e instanceof Error ? e.message : "Please try again.",
        variant: "destructive",
      });
    } finally {
      setIsGenerating(false);
    }
  };

  /** One lead writes here and now; many go to the queue. */
  const generateForSelection = () =>
    selectedLeadIds.length > 1 ? queueDraftsForSelection() : generateEmail();

  const generateEmail = async (opts: { allowThinResearch?: boolean; leadId?: string } = {}) => {
    const leadId = opts.leadId ?? selectedLead;
    const draft = composeDrafts[leadId] ?? emptyComposeDraft;
    if (!leadId || isGenerating) {
      toast({
        title: "Missing information",
        description: "Please select a lead to generate a personalized email",
        variant: "destructive",
      });
      return;
    }

    const allowedTones = ["professional", "friendly", "casual", "formal"];
    if (!allowedTones.includes(emailTone)) {
      toast({
        title: "Invalid input",
        description: "Invalid email tone selected",
        variant: "destructive",
      });
      return;
    }

    setIsGenerating(true);
    setGeneratingLeadId(leadId);
    try {
      const lead = leads.find((l) => l.id === leadId);
      // Use the goal from the active template — AI-picked when in auto mode
      const template = selectedTemplate === "auto" ? pickBestTemplate(lead).template : resolveActiveTemplate();
      const goal = template?.goal || "introduction";

      // Resolve sender name up front so it can be passed to the edge function
      const resolvedSender = await resolveSenderName();
      if (resolvedSender && !senderProfileName.trim()) setSenderProfileName(resolvedSender);

      // If no subject line, generate one tailored to the template goal
      let finalSubjectLine = draft.subject;
      if (!finalSubjectLine) {
        const { data: subjectData, error: subjectError } = await supabase.functions.invoke("generate-email", {
          body: {
            lead,
            tone: emailTone,
            goal: "subject_only",
            templateGoal: goal,
            templateValue: template?.value || "",
            templateDescription: template?.description || "",
            triggerContext: draft.trigger,
            openerWord: openerWord === "auto" ? "" : openerWord,
            businessDescription,
            senderName: resolvedSender,
          },
        });
        if (subjectError) throw subjectError;
        finalSubjectLine = readGeneratedSubject(subjectData, subjectError);
      }

      // Generate the email body using the actual template goal
      const { data, error } = await supabase.functions.invoke("generate-email", {
        body: {
          lead,
          tone: emailTone,
          goal,
          templateValue: template?.value || "",
          templateDescription: template?.description || "",
          subjectLine: finalSubjectLine,
          triggerContext: draft.trigger,
          openerWord: openerWord === "auto" ? "" : openerWord,
          businessDescription,
          use4SentenceFramework,
          senderName: resolvedSender,
          senderCompany: resolvedSender ? businessDescription?.split(/[\n.]/)[0]?.trim() : "",
          // Gate on research completeness unless the user chose to override.
          blockOnThinResearch: opts.allowThinResearch !== true,
        },
      });

      if (error) throw error;

      // Soft block: research too thin to personalize safely.
      if (data?.error_code === "research_required") {
        toast({
          title: "Research required before a draft",
          description: data.error || "Nothing was drafted because retrieved evidence for this company is missing.",
          variant: "destructive",
        });
        return;
      }
      if (data?.error_code === "research_too_thin") {
        if (data?.research && activeLeadRef.current === leadId) setLeadResearch(data.research as LeadResearch);
        toast({
          title: "Research too thin to personalize",
          description: data.error,
          action: (
            <ToastAction altText="Generate anyway" onClick={() => generateEmail({ allowThinResearch: true, leadId })}>
              Generate anyway
            </ToastAction>
          ),
        });
        return;
      }
      const emailBody = appendSenderLine(sanitizeGeneratedEmailBody(readGeneratedEmail(data, error)), resolvedSender);
      updateLeadCompose(leadId, { body: emailBody, subject: typeof data?.subject === "string" && data.subject.trim() ? data.subject.trim() : finalSubjectLine });
      if (data?.research && activeLeadRef.current === leadId) {
        setLeadResearch({
          ...(data.research as LeadResearch),
          sources: Array.isArray(data.research_sources) ? data.research_sources : (data.research as any).sources ?? [],
          researched_at: data.researched_at ?? null,
        });
      }
      Analytics.firstEmailGenerated();
      toast({
        title: "Email generated",
        description: "AI created a personalized sales email designed to book meetings",
      });
    } catch (error: any) {
      // FunctionsHttpError bodies contain the real message from the edge function
      let description = error.message;
      try {
        const body = await error.context?.json?.();
        if (body?.error) description = body.error;
      } catch {}
      toast({
        title: "Error generating email",
        description,
        variant: "destructive",
      });
    } finally {
      setIsGenerating(false);
      setGeneratingLeadId(null);
    }
  };

  const handleQualityFix = async (checkLabel: string) => {
    if (!generatedEmail || fixingCheck) return;
    setFixingCheck(checkLabel);
    const leadForFix = leads.find((l) => l.id === selectedLead);
    const { data: authData } = await supabase.auth.getUser();
    const fixDecision = evaluateStoredSnapshots({
      userId: authData.user?.id ?? "",
      leadId: selectedLead,
      company: leadForFix?.company_name ?? "",
      websiteHost: (() => {
        const raw = String((leadForFix as { company_website?: string } | undefined)?.company_website ?? "");
        try { return new URL(raw.includes("://") ? raw : `https://${raw}`).hostname.replace(/^www\./, ""); }
        catch { return null; }
      })(),
      now: new Date().toISOString(),
      stored: trustedPayloads,
    });
    // The writing rules are no longer built here. generate-email applies them
    // itself for a precision edit, from _shared/email-rules.ts — posting them
    // from the browser made the client a third copy that drifted from the two
    // server-side ones.

    // Surgical, targeted instructions per check — only touch what's broken
    const fixInstructions: Record<string, string> = {
      'Spam Risk': `TASK: Remove spam-trigger words only. Identify words like "free", "guarantee", "winner", "act now", "limited time", "special promotion", "earn money", "risk free" and replace each with a plain business equivalent. Change as FEW words as possible — do not rewrite sentences that don't contain spam words.`,
      'Length': `TASK: Adjust the word count to 50–70 words. If over 70 words, cut the most generic or redundant sentence. If under 40 words, add one specific detail about the prospect's situation. Do not change the opening line or the CTA.`,
      'Readability': `TASK: Simplify sentence structure only. Find any sentence over 20 words and split it or shorten it. Replace multi-syllable words (e.g. "utilize" → "use", "facilitate" → "help", "leverage" → "use"). Do not change the meaning or the CTA.`,
      'CTA': `TASK: Fix the call-to-action only. Replace the current ask with a single low-friction question on the last content line before the sign-off. Use one of: "Worth a look?", "Open to seeing it?", "Worth a quick chat?", "Should I send a 2-minute breakdown?", or "Want to compare to your current process?" — pick whichever fits the email's tone. Do not change the opening or body.`,
      'Placeholders': `TASK: Fill the unresolved merge fields only. Replace each placeholder token with the real value from the lead data — company name, first name, role, industry. If a value is not available, delete the sentence that needed it rather than guessing. Do not invent facts. Change nothing else.`,
      'Credibility': `TASK: Remove or soften unverified claims only. Find percentage stats, multiplier claims (3x, 4x), benchmark numbers, or phrases like "teams cut ramp time" and either remove them or replace with a specific but unquantified outcome (e.g. "3x faster" → "noticeably faster"). Change nothing else.`,
      'Naturalness': `TASK: Rewrite the opening line only (the first sentence after "Hi [Name],"). It must NOT start with: "I noticed", "I hope", "I wanted", "Just", "I came across", "I was", "I've been". Start with a direct observation about their company or role — something that shows you understand their world right now. Keep the rest of the email exactly as-is.`,
      'Links': `TASK: Remove URLs and hyperlinks only. Find all instances of http://, https://, href= and remove them. If a URL was inline, replace it with a plain-text description of what it was linking to. Change nothing else.`,
      'Images': `TASK: Remove HTML image tags only. Delete every <img ...> tag from the email. Change nothing else.`,
      'You-focus': `TASK: Flip sentence subjects where possible. Find sentences that start with "I" or "We" and rewrite them to start from the prospect's perspective ("Your team", "You", "Your workflow"). Aim to convert at least 2 "I/We" sentences. Keep all facts and the CTA identical.`,
      'CTA position': `TASK: Move the CTA to the last line before the sign-off only. Find the question or call-to-action sentence and move it to immediately before the sender's name. Reorder sentences if needed but do not rewrite them. The sign-off (sender name) stays last.`,
      'Pitch': `TASK: Remove the sentence that explains what you or your company does. Find any sentence using "we help", "we built", "our platform", "we provide" or naming your own product, and delete it. Replace nothing — the email works better without it. Keep the opening observation and the closing question exactly as they are.`,
      'Mechanism': `TASK: Add the bridge, one sentence only. The email names something you noticed about them but never says why it causes a problem. After the observation sentence, add one sentence stating the problem that situation usually produces and why. Do not touch the opening line or the CTA, and add nothing else.`,
      'Name match': `TASK: Correct the company and contact names only. Every mention must match the lead record exactly, including its capitalisation. Change nothing else — not one other word.`,
      'Signature': `TASK: This is a manual fix — the HTML signature block is too long relative to the email body. Return the email body unchanged and append this note on a new line at the very end: "[Tip: Shorten your signature in Settings → Email Signature to improve deliverability]"`,
    };

    // The instruction is built from the finding, not from a list kept here.
    //
    // This used to hold its own eleven-phrase copy of BANNED_PHRASES, purely
    // so the model could be told what to remove. The panel detected with one
    // list and the fix looked up from another, so a phrase the server banned
    // and this file did not produced a fix instruction naming phrases that
    // were not in the email — and the edit failed with "could not fix".
    //
    // The finding already carries the matched text and the rule's own fix, so
    // every rule in _shared is fixable without a line being added here.
    const row = scoreEmailQuality(subjectLine, generatedEmail, isFirstTouch).checks
      .find((check) => check.label === checkLabel);
    const evidence = row?.findings.map((f) => f.evidence).filter(Boolean).join("; ") ?? "";
    let instruction = fixInstructions[checkLabel];
    if (row?.findings.length) {
      const rule = row.findings[0];
      instruction =
        (instruction ?? `TASK: ${rule.fix}`) +
        `\n\nWHAT TRIGGERED THIS: ${evidence}` +
        `\nWHY IT COSTS REPLIES: ${rule.why}` +
        `\nChange as FEW words as possible. Do not rewrite anything the issue does not touch.`;
    }
    if (!instruction) {
      instruction = `Fix only the following issue and nothing else: ${checkLabel}`;
    }
    const lead = leads.find((l) => l.id === selectedLead);

    // Routed through saveDraft so a quality fix and a rubric fix persist the
    // same way. The old version returned early when no draft row existed yet,
    // so a fix applied before the first save was silently kept in memory only;
    // saveDraft inserts in that case instead of dropping the edit.
    const persistFixedDraft = async (fixedBody: string, nextSubject = subjectLine) => {
      setGeneratedEmail(fixedBody);
      setSubjectLine(nextSubject);
      await saveDraft({ body: fixedBody, subject: nextSubject });
    };
    if (checkLabel === "Naturalness") {
      const shouted = shoutingTokens(generatedEmail);
      if (!shouted.length) {
        // Not a capital run. Fall through to the same editor as the other rows.
      } else {
      const fixed = repairShouting(generatedEmail);
      if (fixed !== generatedEmail && !shoutingTokens(fixed).length) {
        await persistFixedDraft(fixed);
        toast({ title: "Naturalness fixed", description: `Lowercased ${shouted.join(", ")}. Acronyms were left as written.` });
        setFixingCheck(null);
        return;
      }
      toast({ title: "Could not fix naturalness", description: `${shouted.join(", ")} is still in capitals. The draft was not changed.`, variant: "destructive" });
      setFixingCheck(null);
      return;
      }
    }
    if (checkLabel === "Mechanism") {
      toast({
        title: "Could not add a bridge",
        description: "A connecting pain is not an approved fact, so it was not invented. The draft was not changed.",
        variant: "destructive",
      });
      setFixingCheck(null);
      return;
    }
    if (checkLabel === "Ungrounded prospect claim") {
      const blocked = bodyViolations(generatedEmail, fixDecision, senderProfileName || "", subjectLine, String(lead?.company_name ?? ""));
      toast({
        title: "Could not fix ungrounded prospect claim",
        description: blocked[0] || "Regenerate the draft from research. The current text was not changed.",
        variant: "destructive",
      });
      setFixingCheck(null);
      return;
    }

    if (checkLabel === 'Placeholders') {
      const fixed = applyPersonalizationFixLocally(generatedEmail, lead).trim();
      if (fixed && fixed !== generatedEmail.trim()) {
        try {
          await persistFixedDraft(fixed);
          toast({ title: "Placeholders filled", description: "The draft was updated and saved." });
          return;
        } catch (err) {
          console.error('Fix persistence failed:', err);
        } finally {
          setFixingCheck(null);
        }
      }
    }

    // Readability's score is bucketed in coarse steps (grade <=8 -> 100, 9-11 -> 65,
    // >=12 -> 20), so a genuine simplification from grade 10 to 9 leaves the score
    // unchanged and used to be rejected as "did not improve the draft". For
    // readability, judge improvement by the actual reading grade dropping (parsed
    // from the "Grade N" message); every other check uses the bucketed score.
    const gradeOf = (c?: { message?: string }): number | null => {
      const m = c?.message?.match(/Grade\s+(\d+)/i);
      return m ? Number(m[1]) : null;
    };
    const checkImproved = (
      before?: { score: number; message?: string },
      after?: { score: number; message?: string },
    ): boolean => {
      if (checkLabel === 'Readability') {
        const b = gradeOf(before), a = gradeOf(after);
        if (b != null && a != null) return a < b;
      }
      return !after || after.score > (before?.score ?? 0);
    };

    const localFixed = applyEmailQualityFix(generatedEmail, checkLabel);
    const beforeCheck = scoreEmailQuality(subjectLine, generatedEmail, isFirstTouch).checks.find((check) => check.label === checkLabel);
    const afterCheck = scoreEmailQuality(subjectLine, localFixed, isFirstTouch).checks.find((check) => check.label === checkLabel);
    const localImproved = localFixed !== generatedEmail.trim() && checkImproved(beforeCheck, afterCheck);

    if (localImproved) {
      try {
        await persistFixedDraft(localFixed);
        toast({ title: `${checkLabel} fixed`, description: afterCheck ? afterCheck.message : "The issue was removed and the draft was saved." });
      } catch (err: any) {
        console.error('Fix persistence failed:', err);
        toast({ title: "Draft changed but could not be saved", description: err?.message || "Save the draft before leaving this page.", variant: "destructive" });
      } finally {
        setFixingCheck(null);
      }
      return;
    }

    try {
      const { data, error } = await supabase.functions.invoke('generate-email', {
        body: {
          lead,
          tone: emailTone,
          goal: 'custom',
          customInstruction: `You are a precision editor for cold outbound emails. Your job is to make ONE targeted fix and leave everything else exactly as-is.

CURRENT EMAIL BODY:
---
${generatedEmail}
---

${instruction}


Return ONLY the corrected email body. No subject line. No explanation. No "Here is the rewritten email:" prefix. Just the email body text starting with the greeting.`,
          isFirstTouch,
          businessDescription,
        }
      });

      if (error) throw new Error(await edgeErrorMessage(error, "The email writer could not be reached. The draft was not changed."));
      // generate-email refuses with status 200 and { error } (research held,
      // rubric unavailable, an unbacked claim). Reading only data.email turned
      // every one of those into "The rewrite was empty", which hid the reason.
      if (typeof data?.error === "string" && data.error.trim()) {
        throw new Error(`${data.error.trim()} The draft was not changed.`);
      }

      let fixed = data?.email || data?.body || '';
      // Strip any accidental subject line prefix
      fixed = fixed.replace(/^Subject:\s*.+\n+/i, '').trim();
      // Strip any "Here is the rewritten email:" style preambles
      fixed = fixed.replace(/^(?:here is|here's|below is|the (?:updated|revised|rewritten|fixed) email[:\s]*)\n+/i, '').trim();

      const proof = fixDecision.facts.map((fact) => fact.span).join("\n");
      const beforeAll = scoreEmailQuality(subjectLine, generatedEmail, isFirstTouch, undefined, proof);
      const afterAll = scoreEmailQuality(subjectLine, fixed, isFirstTouch, undefined, proof);
      const aiCheck = afterAll.checks.find((check) => check.label === checkLabel);
      const aiImproved = fixed && fixed !== generatedEmail.trim() && checkImproved(beforeCheck, aiCheck);
      const newProblems = afterAll.checks.filter((check) => check.status !== "green" && beforeAll.checks.find((row) => row.label === check.label)?.status === "green");
      if (!fixed) throw new Error("The rewrite was empty. The draft was not changed.");
      if (fixed === generatedEmail.trim()) throw new Error(`The rewrite was identical, so ${checkLabel} is still there. The draft was not changed.`);
      if (newProblems.length) throw new Error(`The rewrite added ${newProblems[0].label}: ${newProblems[0].message}. The draft was not changed.`);
      const stillBlocked = bodyViolations(fixed, fixDecision, senderProfileName || "", subjectLine, String(lead?.company_name ?? ""));
      if (stillBlocked.length) throw new Error(`${stillBlocked[0]} The draft was not changed.`);
      if (!aiImproved) throw new Error(`${checkLabel} is still: ${aiCheck?.message || "unresolved"}. The draft was not changed.`);
      await persistFixedDraft(fixed);
      toast({ title: `${checkLabel} fixed`, description: aiCheck ? aiCheck.message : "The draft was updated and saved." });
    } catch (err: any) {
      console.error('Fix failed:', err);
      toast({
        title: `Could not fix ${checkLabel.toLowerCase()}`,
        description: err?.message || "The draft was left unchanged. Try editing this item manually.",
        variant: "destructive",
      });
    } finally {
      setFixingCheck(null);
    }
  };

  // Auto-pick result for the currently selected lead — recomputed when the lead changes.
  const autoPick = useMemo(() => {
    const lead = leads.find((l) => l.id === selectedLead);
    return pickBestTemplate(lead);
  }, [selectedLead, leads]);

  // Load the stored research brief whenever the selected lead changes. Reads the
  // lead row directly (cheap) — the scrape only happens on Refresh or generation.
  useEffect(() => {
    let cancelled = false;
    if (!selectedLead) {
      setLeadResearch(null);
      return;
    }
    (async () => {
      setResearchLoading(true);
      const { data } = await supabase
        .from("leads")
        .select("research_brief, research_sources, research_confidence, researched_at")
        .eq("id", selectedLead)
        .maybeSingle();
      if (cancelled) return;
      const brief = (data?.research_brief as LeadResearch | null) || null;
      setLeadResearch(
        brief
          ? {
              ...brief,
              sources: (data?.research_sources as string[] | null) ?? brief.sources ?? [],
              confidence: (data?.research_confidence as string | null) ?? brief.confidence ?? null,
              researched_at: (data?.researched_at as string | null) ?? null,
            }
          : null,
      );
      const snaps = await (supabase as unknown as { from: (table: string) => { select: (columns: string) => { eq: (column: string, value: string) => Promise<{ data: { payload?: unknown }[] | null }> } } })
        .from("research_snapshots")
        .select("payload")
        .eq("lead_id", selectedLead);
      if (!cancelled) setTrustedPayloads((snaps.data ?? []).map((row) => row.payload).filter(Boolean));
      setResearchLoading(false);
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedLead]);

  // The thread send-email looks up for this lead. Cleared first so a previous
  // lead's reply cannot relax the rubric while this lookup is in flight.
  useEffect(() => {
    let cancelled = false;
    if (!selectedLead) {
      setReplyThreadId(undefined);
      return;
    }
    setReplyThreadId(undefined);
    void repliedGmailThreadId(selectedLead).then(
      (id) => { if (!cancelled) setReplyThreadId(id); },
      () => { if (!cancelled) setReplyThreadId(undefined); },
    );
    return () => { cancelled = true; };
  }, [selectedLead]);

  // Run (or re-run) website research for the selected lead.
  const runLeadResearch = async (force = false) => {
    if (!selectedLead) return;
    setResearchRefreshing(true);
    try {
      const { data, error } = await supabase.functions.invoke("research-lead", {
        body: { leadId: selectedLead, force },
      });
      if (error) throw error;
      if (data?.brief) {
        setLeadResearch({
          ...(data.brief as LeadResearch),
          sources: Array.isArray(data.sources) ? data.sources : [],
          confidence: data.confidence ?? null,
          researched_at: data.researched_at ?? null,
        });
        toast({ title: "Research updated", description: "Pulled fresh findings from their website." });
      } else {
        toast({
          title: "Couldn't research this lead",
          description: data?.error || "No readable website found for this company.",
          variant: "destructive",
        });
      }
    } catch (e: any) {
      toast({ title: "Research failed", description: e?.message || "Try again", variant: "destructive" });
    } finally {
      setResearchRefreshing(false);
    }
  };

  // Resolve the template that should actually drive generation, honoring auto mode.
  const resolveActiveTemplate = (): EmailTemplate => {
    if (selectedTemplate === "auto") return autoPick.template;
    return EMAIL_TEMPLATES.find((t) => t.value === selectedTemplate) || autoPick.template;
  };

  const handleTemplateSelect = (templateValue: string) => {
    setSelectedTemplate(templateValue);
    if (templateValue === "auto") return; // AI picks at generate-time; don't preset subject
    const template = EMAIL_TEMPLATES.find(t => t.value === templateValue);
    if (template && selectedLead) {
      const lead = leads.find(l => l.id === selectedLead);
      if (lead) {
        const populatedSubject = template.suggestedSubject
          .replace('{company}', lead.company_name || 'your company')
          .replace('{name}', lead.contact_name?.split(' ')[0] || 'there');
        setSubjectLine(populatedSubject);
      }
    }
  };

  const generateABVariants = async () => {
    if (!selectedLead) {
      toast({
        title: "Select a lead first",
        description: "Please select a lead to generate email variants",
        variant: "destructive",
      });
      return;
    }

    setIsGeneratingVariants(true);
    setShowVariantPicker(true);
    setEmailVariants([]);

    try {
      const lead = leads.find((l) => l.id === selectedLead);

      // Pick 3 diverse templates to compare — anchor + 2 different styles.
      // Anchor on the active template (AI-picked when in auto mode, manual otherwise).
      const currentTemplate = resolveActiveTemplate();
      const otherTemplates = EMAIL_TEMPLATES.filter(t => t.value !== currentTemplate.value);

      // Prefer variety: pick one standard and one signal if possible
      const standards = otherTemplates.filter(t => t.category === 'standard');
      const signals = otherTemplates.filter(t => t.category === 'signal');

      const pick = (arr: typeof EMAIL_TEMPLATES) =>
        arr[Math.floor(Math.random() * arr.length)];

      const templateA = currentTemplate || EMAIL_TEMPLATES[0];
      const templateB = standards.length > 0 ? pick(standards) : pick(otherTemplates);
      // For C: pick a signal if we have one and it's not already B, otherwise another standard
      const signalCandidates = signals.filter(t => t.value !== templateB.value);
      const templateC = signalCandidates.length > 0
        ? pick(signalCandidates)
        : pick(otherTemplates.filter(t => t.value !== templateB.value));

      const variantTemplates = [templateA, templateB, templateC];

      const variantPromises = variantTemplates.map(async (tmpl, idx) => {
        // Generate subject
        const { data: subjectData } = await supabase.functions.invoke("generate-email", {
          body: {
            lead,
            tone: emailTone,
            goal: "subject_only",
            templateGoal: tmpl.goal,
            templateDescription: tmpl.description,
            templateValue: tmpl.value,
            triggerContext,
            openerWord: openerWord === "auto" ? "" : openerWord,
            variantNum: idx + 1,
            businessDescription,
          },
        });
        const subject = subjectData?.email?.replace(/^Subject:\s*/i, '').trim() || tmpl.suggestedSubject;

        // Generate body
        const { data: bodyData } = await supabase.functions.invoke("generate-email", {
          body: {
            lead,
            tone: emailTone,
            goal: tmpl.goal,
            templateDescription: tmpl.description,
            templateValue: tmpl.value,
            subjectLine: subject,
            triggerContext,
            openerWord: openerWord === "auto" ? "" : openerWord,
            variantNum: idx + 1,
            businessDescription,
            use4SentenceFramework,
          },
        });

        return {
          id: `variant-${idx + 1}`,
          subject,
          body: sanitizeGeneratedEmailBody(stripLeadingSubject(bodyData?.email || '')),
          // Attach label so the picker can show which template each variant used
          label: tmpl.label,
        };
      });

      const variants = await Promise.all(variantPromises);
      setEmailVariants(variants);

      toast({
        title: "3 angles generated",
        description: `${variantTemplates.map(t => t.label).join(' · ')}`,
      });
    } catch (error: any) {
      toast({
        title: "Error generating variants",
        description: error.message,
        variant: "destructive",
      });
      setShowVariantPicker(false);
    } finally {
      setIsGeneratingVariants(false);
    }
  };

  const selectVariant = async (variant: EmailVariant) => {
    setSubjectLine(variant.subject);
    const senderName = await resolveSenderName();
    setGeneratedEmail(appendSenderLine(sanitizeGeneratedEmailBody(variant.body), senderName));
    setShowVariantPicker(false);
    setEmailVariants([]);
    toast({
      title: "Variant selected",
      description: "Email variant applied to composer",
    });
  };

  const sendEmail = async () => {
    if (!selectedLead || !generatedEmail) {
      toast({
        title: "Missing information",
        description: "Please generate an email first",
        variant: "destructive",
      });
      return;
    }

    setIsSending(true);
    try {
      const lead = leads.find((l) => l.id === selectedLead);
      
      if (!lead.contact_email) {
        throw new Error('Lead does not have an email address');
      }

      if (connectedAccounts.length === 0) {
        toast({
          title: "No email accounts connected",
          description: "Please connect a Google account in the Integrations page first.",
          variant: "destructive",
        });
        setIsSending(false);
        return;
      }

      const senderAccountId = selectedSenderId || connectedAccounts[0]?.id;

      // Check send-time compliance
      const sendTimeCheck = checkSendTimeCompliance(scheduleDate || new Date());
      if (!sendTimeCheck.isCompliant && !scheduleDate) {
        setSendTimeWarning(sendTimeCheck.reason || "Outside recommended send window");
      } else {
        setSendTimeWarning(null);
      }

      const senderName = await resolveSenderName();
      const fullEmailBody = buildEmailBodyWithSignature(generatedEmail, senderName, undefined, lead.id);
      const quality = scoreEmailQuality(subjectLine, fullEmailBody, isFirstTouch, {
        company: lead.company_name,
        contactName: lead.contact_name,
      });

      const failingRows = redQualityRows(quality);
      if (failingRows.length > 0) {
        // The card paints a warning red. Sending past that showed a failing
        // draft as ready. The gate uses the same rows, on the body that
        // would actually go out, including the signature.
        const detail = quality.blockers.length > 0
          ? blockerSummary(quality.blockers)
          : failingRows.map((row) => `${row.label}: ${row.message}`).join("; ");
        toast({
          title: "Email needs edits before sending",
          description: `Fix first — ${detail}.`,
          variant: "destructive",
        });
        setIsSending(false);
        return;
      }

      // When this lead has replied, the email is an answer in their thread,
      // not new cold outreach. Send it into that Gmail thread; the server
      // verifies the reply and picks the mailbox that holds the thread.
      const sendThreadId = await repliedGmailThreadId(selectedLead);

      const { data, error } = await supabase.functions.invoke('send-email', {
        body: {
          to: lead.contact_email,
          subject: subjectLine,
          body: fullEmailBody,
          integrationId: 'google',
          integrationRowId: sendThreadId ? undefined : senderAccountId,
          leadId: selectedLead,
          templateId: currentTemplateId,
          threadId: sendThreadId,
        }
      });

      // Every non-2xx carries its reason in the body; supabase-js only exposes
      // "returned a non-2xx status code". Unpack it whatever the status.
      if (error) {
        const { reportSendFailure } = await import("@/lib/handle-send-error");
        await reportSendFailure(error);
        setIsSending(false);
        return;
      }
      const errCtx: any = (error as any)?.context;
      if (errCtx?.status === 429) {
        try {
          const payload = await errCtx.json();
          const { showSendError } = await import("@/lib/handle-send-error");
          showSendError(429, payload);
        } catch {
          toast({ title: "Send limit reached", description: "Upgrade your plan to keep sending.", variant: "destructive" });
        }
        setIsSending(false);
        return;
      }
      if (error) throw error;

      
      // Store info for follow-up suggestion before clearing form
      const sentLeadInfo = {
        leadId: selectedLead,
        leadName: lead.contact_name,
        leadEmail: lead.contact_email,
        companyName: lead.company_name,
        subject: subjectLine,
        body: fullEmailBody,
        jobTitle: lead.job_title,
        industry: lead.industry,
        companyDescription: lead.company_description,
        technologies: lead.technologies,
      };
      
      Analytics.firstSequenceSent();
      toast({
        title: "Email sent!",
        description: `Email sent to ${lead.contact_name} at ${lead.contact_email}`,
      });
      
      // Clear form and delete draft if exists
      if (currentDraftId) {
        await supabase.from('email_drafts').delete().eq('id', currentDraftId);
        setCurrentDraftId(null);
      }
      setGeneratedEmail("");
      chooseLeads([]);
      setSubjectLine("");
      setTriggerContext("");
      setOpenerWord("");
      setCurrentTemplateId(null);
      loadCounts();
      setDailyEmailsSent(prev => prev + 1);
      
      // Auto-queue follow-up or show suggestion
      setLastSentEmailInfo(sentLeadInfo);
      if (autoQueueFollowUp) {
        // Silently generate and save follow-up as draft
        try {
          const { data: fuData } = await supabase.functions.invoke("generate-followup-suggestion", {
            body: {
              leadId: sentLeadInfo.leadId,
              leadName: sentLeadInfo.leadName,
              companyName: sentLeadInfo.companyName,
              originalSubject: sentLeadInfo.subject,
              jobTitle: sentLeadInfo.jobTitle,
              industry: sentLeadInfo.industry,
              // Without these the follow-up signed off with the LEAD's first
              // name, and had no way to avoid restating what touch 1 said.
              senderName: getSenderName(),
              originalBody: sentLeadInfo.body,
            },
          });
          // The function answers { suggestion: {...} }. This read one level too
          // high, so suggestedBody was always undefined and every auto-queued
          // draft was filed with an empty body — invisible, because the insert
          // succeeded and the toast still claimed success.
          const followUp = fuData?.suggestion;
          if (followUp?.suggestedBody) {
            const { data: { user } } = await supabase.auth.getUser();
            if (user) {
              await supabase.from('email_drafts').insert({
                user_id: user.id,
                lead_id: sentLeadInfo.leadId,
                subject: `[FU] ${followUp.suggestedSubject || 're: ' + sentLeadInfo.subject}`,
                body: followUp.suggestedBody,
                tone: emailTone,
                updated_at: new Date().toISOString(),
              });
              toast({ title: "Follow-up auto-queued to drafts for Day 3" });
              loadCounts();
            }
          } else if (fuData?.error) {
            // Say so rather than silently filing nothing.
            toast({ title: "Could not draft a follow-up", description: fuData.error });
          }
        } catch (_) {
          // Non-fatal — don't block the send success flow
        }
      } else {
        setShowFollowUpSuggestion(true);
      }
    } catch (error: any) {
      toast({
        title: "Error sending email",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setIsSending(false);
    }
  };

  const scheduleEmail = async () => {
    if (!selectedLead || !generatedEmail || !scheduleDate) {
      toast({
        title: "Missing information",
        description: "Please select a lead, generate an email, and pick a schedule date",
        variant: "destructive",
      });
      return;
    }

    setIsScheduling(true);
    try {
      const lead = leads.find((l) => l.id === selectedLead);
      if (!lead?.contact_email) throw new Error("Lead does not have an email address");

      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      // Combine date + time
      const [hours, minutes] = scheduleTime.split(":").map(Number);
      const scheduledAt = new Date(scheduleDate);
      scheduledAt.setHours(hours, minutes, 0, 0);

      if (scheduledAt <= new Date()) {
        toast({
          title: "Invalid schedule time",
          description: "Please select a future date and time",
          variant: "destructive",
        });
        setIsScheduling(false);
        return;
      }

      const senderName = await resolveSenderName();
      const fullEmailBody = buildEmailBodyWithSignature(generatedEmail, senderName);

      // Helper: convert plain text lines to HTML, collapsing sign-off + name
      const textLinesToHtml = (text: string) => {
        const lines = text.split('\n');
        const result: string[] = [];
        for (let i = 0; i < lines.length; i++) {
          const line = lines[i].trim();
          if (!line) { result.push(''); continue; }
          const isSignOff = /^(best(?: regards)?|regards|thanks|thank you|sincerely|cheers)[\s,!.:-]*$/i.test(line);
          if (isSignOff) {
            const block = [line];
            let j = i + 1;
            while (j < lines.length && !lines[j].trim()) j++;
            while (j < lines.length && lines[j].trim()) { block.push(lines[j].trim()); j++; }
            result.push(`<p style="margin:0">${block.join('<br>')}</p>`);
            i = j - 1;
          } else {
            result.push(`<p>${line}</p>`);
          }
        }
        return result.join('\n');
      };

      // Format body as HTML while preserving signature HTML blocks
      const isHtml = fullEmailBody.trim().startsWith('<') &&
        (fullEmailBody.includes('<html') || fullEmailBody.includes('<div') || fullEmailBody.includes('<p') || fullEmailBody.includes('<br'));
      const containsHtml = /<[a-z][\s\S]*>/i.test(fullEmailBody);

      let formattedBody: string;
      if (isHtml) {
        formattedBody = fullEmailBody;
      } else if (containsHtml) {
        const firstHtmlIndex = fullEmailBody.search(/<[a-z][\s\S]*>/i);
        const textPart = fullEmailBody.substring(0, firstHtmlIndex);
        const htmlPart = fullEmailBody.substring(firstHtmlIndex);
        formattedBody = textLinesToHtml(textPart) + '\n' + htmlPart;
      } else {
        formattedBody = textLinesToHtml(fullEmailBody);
      }

      const htmlBody = `<!DOCTYPE html>
<html><head><meta charset="utf-8"><style>body{font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;line-height:1.6;color:#333;max-width:600px;margin:0 auto;padding:20px}p{margin:0 0 16px}img{max-width:100%;height:auto}</style></head><body>
${formattedBody}
</body></html>`;

      const { error } = await supabase.from("sent_emails").insert({
        user_id: user.id,
        lead_id: selectedLead,
        to_email: lead.contact_email,
        subject: subjectLine,
        body_html: htmlBody,
        body_text: fullEmailBody,
        template_id: currentTemplateId || null,
        status: "scheduled",
        scheduled_at: scheduledAt.toISOString(),
        // The column defaults to now(); an unsent email must not carry a send time.
        sent_at: null,
      });

      if (error) throw error;

      toast({
        title: "Email scheduled!",
        description: `Email to ${lead.contact_name} scheduled for ${format(scheduledAt, "PPP 'at' p")}`,
      });

      // Clear form
      if (currentDraftId) {
        await supabase.from("email_drafts").delete().eq("id", currentDraftId);
        setCurrentDraftId(null);
      }
      setGeneratedEmail("");
      chooseLeads([]);
      setSubjectLine("");
      setTriggerContext("");
      setOpenerWord("");
      setCurrentTemplateId(null);
      setScheduleDate(undefined);
      setScheduleTime("09:00");
      setSchedulePopoverOpen(false);
      loadCounts();
    } catch (error: any) {
      toast({
        title: "Error scheduling email",
        description: error.message,
        variant: "destructive",
      });
    } finally {
      setIsScheduling(false);
    }
  };

  const scheduleCalendarMeeting = async () => {
    if (!selectedLead) {
      toast({
        title: "Missing information",
        description: "Please select a lead first",
        variant: "destructive",
      });
      return;
    }

    try {
      const { data: { user } } = await supabase.auth.getUser();
      if (!user) throw new Error("Not authenticated");

      const lead = leads.find((l) => l.id === selectedLead);
      
      const { error } = await supabase.from("activities").insert({
        subject: `Meeting with ${lead.contact_name}`,
        type: "meeting",
        lead_id: selectedLead,
        user_id: user.id,
        description: `Follow-up meeting scheduled via email`,
      });

      if (error) throw error;

      toast({
        title: "Added to calendar",
        description: "Meeting has been added to your calendar",
      });
    } catch (error: any) {
      toast({
        title: "Error adding to calendar",
        description: error.message,
        variant: "destructive",
      });
    }
  };

  const clearForm = () => {
    setComposeDrafts({});
    chooseLeads([]);
    setOpenerWord("");
  };

  const handleSetupFollowUp = (suggestion: FollowUpData) => {
    if (!lastSentEmailInfo) return;
    
    // Set up the compose form with follow-up content
    focusLead(lastSentEmailInfo.leadId);
    updateLeadCompose(lastSentEmailInfo.leadId, { subject: suggestion.suggestedSubject, body: appendSenderLine(suggestion.suggestedBody, getSenderName()), trigger: suggestion.triggerContext, draftId: null });
    setSelectedTemplate("follow_up");
    
    // Dismiss the suggestion
    setShowFollowUpSuggestion(false);
    setLastSentEmailInfo(null);
    
    toast({
      title: "Follow-up ready!",
      description: "Email composer has been set up with your follow-up. Edit and send when ready.",
    });
  };

  const handleDismissFollowUp = () => {
    setShowFollowUpSuggestion(false);
    setLastSentEmailInfo(null);
  };

  /*
   * Bulk sending, reached through the composer rather than beside it.
   *
   * It keeps its own machinery -- the velocity throttle, the daily-cap
   * accounting, the per-lead error reporting -- because that machinery is
   * correct and reimplementing it would be a second send path, which is the
   * failure this whole merge exists to undo. What changes is the way in: the
   * selection comes from the field above, so it sends to the people the
   * composer is writing for and nobody else.
   */
  const bulkSend = (
    <BulkSendDialog
      open={bulkSendOpen}
      onOpenChange={setBulkSendOpen}
      leads={leads.filter((l) => selectedLeadIds.includes(l.id))}
      initialSelectedIds={selectedLeadIds}
      initialSubject={subjectLine}
      initialBody={generatedEmail}
      dailyEmailLimit={dailyEmailLimit}
      dailyEmailsSent={dailyEmailsSent}
      connectedAccounts={connectedAccounts}
      selectedSenderId={selectedSenderId}
      emailTone={emailTone}
      openerWord={openerWord}
      businessDescription={businessDescription}
      signature={signature}
      senderName={getSenderName()}
      emailGoal={resolveActiveTemplate().goal || "introduction"}
      templateDescription={resolveActiveTemplate().description || ""}
      templateValue={resolveActiveTemplate().value || ""}
      complianceSettings={complianceSettings}
      useSpintax={useSpintax}
      onComplete={() => {
        loadCounts();
        loadDailyEmailLimit();
      }}
      onDailyLimitChange={async (newLimit) => {
        await saveDailyLimit(newLimit);
      }}
    />
  );

  return (
    <DashboardLayout>
      {bulkSend}
      <PageHeader
        title="Outreach Studio"
        description="Generate cold emails from proven frameworks, then send them from your own mailbox."
        actions={
          <>
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant={showShortcuts ? "secondary" : "outline"}
                    size="sm"
                    onClick={() => setShowShortcuts(!showShortcuts)}
                    className="hidden md:flex"
                  >
                    <Keyboard className="w-4 h-4" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>
                  <p>{showShortcuts ? "Hide" : "Show"} keyboard shortcuts</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
            <Dialog open={signatureDialogOpen} onOpenChange={setSignatureDialogOpen}>
              <DialogTrigger asChild>
                <Button variant="outline" size="sm">
                  <Settings2 className="mr-1.5 h-3.5 w-3.5" />
                  {signature ? "Edit signature" : "Add signature"}
                </Button>
              </DialogTrigger>
            <DialogContent className="max-w-2xl">
              <DialogHeader>
                <DialogTitle>Email Signature</DialogTitle>
              </DialogHeader>
              {signatureSource === null ? (
                /* Step 1 — do you already have a signature in Gmail? */
                <div className="space-y-4">
                  <p className="text-sm text-muted-foreground">
                    Do you already have a signature set up in Gmail? If so, Outreach Studio and the AI SDR
                    will use it — no need to retype it here.
                  </p>
                  <div className="grid gap-3 sm:grid-cols-2">
                    <Button
                      variant="outline"
                      className="h-auto flex-col items-start gap-1 p-4 text-left"
                      onClick={importGmailSignature}
                      disabled={isFetchingGmailSignature}
                    >
                      <span className="flex items-center gap-2 font-medium">
                        {isFetchingGmailSignature && <Loader2 className="w-4 h-4 animate-spin" />}
                        Yes — use my Gmail signature
                      </span>
                      <span className="text-xs text-muted-foreground whitespace-normal">
                        We pull it straight from your connected mailbox.
                      </span>
                    </Button>
                    <Button
                      variant="outline"
                      className="h-auto flex-col items-start gap-1 p-4 text-left"
                      onClick={() => setSignatureSource("custom")}
                    >
                      <span className="font-medium">No — add one here</span>
                      <span className="text-xs text-muted-foreground whitespace-normal">
                        Write a signature we append to every send.
                      </span>
                    </Button>
                  </div>
                  <div className="flex justify-end">
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={async () => {
                        setSignatureSource("none");
                        const { data: { user } } = await supabase.auth.getUser();
                        if (user) await supabase.from("profiles").update({ signature_source: "none" }).eq("id", user.id);
                        setSignatureDialogOpen(false);
                        toast({ title: "No signature", description: "Emails will send without a signature." });
                      }}
                    >
                      Skip — no signature
                    </Button>
                  </div>
                </div>
              ) : signatureSource === "gmail" ? (
                /* Gmail-sourced signature: read-only preview + switch option */
                <div className="space-y-4">
                  <div className="rounded-lg border bg-muted/40 p-3 text-sm">
                    Using your <span className="font-medium">Gmail signature</span>. Outreach Studio and the AI
                    SDR append it automatically and refresh it from Gmail on every send.
                  </div>
                  {signature && (
                    <div>
                      <Label className="text-[0.8125rem] font-medium text-muted-foreground">Preview</Label>
                      <div
                        className="mt-2 p-4 border rounded-lg bg-background prose prose-sm max-w-none"
                        dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(signature.replace(/\n/g, "<br/>")) }}
                      />
                    </div>
                  )}
                  <div className="flex flex-wrap justify-end gap-2">
                    <Button variant="outline" onClick={importGmailSignature} disabled={isFetchingGmailSignature}>
                      {isFetchingGmailSignature ? (
                        <>
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                          Refreshing...
                        </>
                      ) : (
                        "Refresh from Gmail"
                      )}
                    </Button>
                    <Button variant="ghost" onClick={() => setSignatureSource("custom")}>
                      Use a custom signature instead
                    </Button>
                    <Button onClick={() => setSignatureDialogOpen(false)}>Done</Button>
                  </div>
                </div>
              ) : (
              <div className="space-y-4">
                <div>
                  <Label className="text-[0.8125rem] font-medium text-foreground">Your signature</Label>
                  <Textarea
                    value={signature}
                    onChange={(e) => setSignature(e.target.value)}
                    placeholder={`Best regards,
John Doe
Sales Director | Company Name
📧 john@company.com | 📞 (555) 123-4567
🌐 www.company.com

For logos, use HTML:
<img src="https://your-logo-url.com/logo.png" alt="Company Logo" width="150" />`}
                    className="min-h-[200px] font-mono text-sm"
                  />
                </div>
                <div className="flex items-center gap-3 p-3 bg-muted/50 rounded-lg">
                  <div className="flex-1">
                    <p className="text-sm text-muted-foreground flex items-center gap-2">
                      <Image className="w-4 h-4" />
                      Upload your logo or company image
                    </p>
                  </div>
                  <div>
                    <Input
                      type="file"
                      accept="image/*"
                      onChange={handleLogoUpload}
                      className="hidden"
                      id="logo-upload"
                      disabled={isUploadingLogo}
                    />
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => document.getElementById('logo-upload')?.click()}
                      disabled={isUploadingLogo}
                    >
                      {isUploadingLogo ? (
                        <>
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                          Uploading...
                        </>
                      ) : (
                        <>
                          <Upload className="w-4 h-4 mr-2" />
                          Upload Logo
                        </>
                      )}
                    </Button>
                  </div>
                </div>
                {signature && (
                  <div>
                    <Label className="text-[0.8125rem] font-medium text-muted-foreground">Preview</Label>
                    <div 
                      className="mt-2 p-4 border rounded-lg bg-background prose prose-sm max-w-none"
                      dangerouslySetInnerHTML={{ __html: DOMPurify.sanitize(signature.replace(/\n/g, '<br/>')) }}
                    />
                  </div>
                )}
                <div className="flex justify-end gap-2">
                  <Button variant="outline" onClick={() => setSignatureDialogOpen(false)}>
                    Cancel
                  </Button>
                  <Button onClick={saveSignature} disabled={isSavingSignature}>
                    {isSavingSignature ? (
                      <>
                        <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        Saving...
                      </>
                    ) : (
                      "Save Signature"
                    )}
                  </Button>
                 </div>
              </div>
              )}
            </DialogContent>
            </Dialog>
          </>
        }
      />
      <div className="space-y-4 pt-4">
        {/* Collapsible Keyboard Shortcuts Card */}
        {showShortcuts && (
          <div className="hidden md:flex items-center justify-between px-4 py-3 bg-muted/50 border rounded-lg animate-fade-in">
            <div className="flex items-center gap-4 text-sm text-muted-foreground">
              <Keyboard className="w-4 h-4 text-primary" />
              <span className="font-medium text-foreground">Shortcuts:</span>
              <div className="flex items-center gap-4">
                <span className="flex items-center gap-1.5">
                  <kbd className="px-2 py-1 bg-background border rounded text-xs font-mono shadow-sm">Ctrl+G</kbd>
                  <span>Generate</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <kbd className="px-2 py-1 bg-background border rounded text-xs font-mono shadow-sm">Ctrl+S</kbd>
                  <span>Save</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <kbd className="px-2 py-1 bg-background border rounded text-xs font-mono shadow-sm">Ctrl+Enter</kbd>
                  <span>Send</span>
                </span>
                <span className="flex items-center gap-1.5">
                  <kbd className="px-2 py-1 bg-background border rounded text-xs font-mono shadow-sm">Ctrl+D</kbd>
                  <span>Drafts</span>
                </span>
              </div>
            </div>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setShowShortcuts(false)}
              className="h-7 w-7 p-0 text-muted-foreground hover:text-foreground"
            >
              <X className="w-4 h-4" />
            </Button>
          </div>
        )}

        {/* AI Follow-up Suggestion */}
        {showFollowUpSuggestion && lastSentEmailInfo && (
          <FollowUpSuggestion
            leadId={lastSentEmailInfo.leadId}
            leadName={lastSentEmailInfo.leadName}
            leadEmail={lastSentEmailInfo.leadEmail}
            companyName={lastSentEmailInfo.companyName}
            originalSubject={lastSentEmailInfo.subject}
            originalBody={lastSentEmailInfo.body}
            senderName={getSenderName()}
            jobTitle={lastSentEmailInfo.jobTitle}
            industry={lastSentEmailInfo.industry}
            companyDescription={lastSentEmailInfo.companyDescription}
            technologies={lastSentEmailInfo.technologies}
            onSetupFollowUp={handleSetupFollowUp}
            onDismiss={handleDismissFollowUp}
          />
        )}

        <Tabs value={activeTab} onValueChange={setActiveTab}>
          <div className="overflow-x-auto scrollbar-hide">
          <TabsList>
            <TabsTrigger value="compose" className="flex items-center gap-2">
              <Sparkles className="w-4 h-4" />
              Compose
            </TabsTrigger>
            <TabsTrigger value="sequences" className="flex items-center gap-2">
              <ListOrdered className="w-4 h-4" />
              Sequences
            </TabsTrigger>
            <TabsTrigger value="blocks" className="flex items-center gap-2">
              <Layout className="w-4 h-4" />
              Blocks
            </TabsTrigger>
            <TabsTrigger value="sent" className="flex items-center gap-2">
              <Mail className="w-4 h-4" />
              Sent
              {sentCount > 0 && (
                <Badge variant="secondary" className="ml-1 text-xs">{sentCount}</Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="drafts" className="flex items-center gap-2">
              <FileText className="w-4 h-4" />
              Drafts
              {draftsCount > 0 && (
                <Badge variant="secondary" className="ml-1 text-xs">{draftsCount}</Badge>
              )}
            </TabsTrigger>
            <TabsTrigger value="performance" className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4" />
              Performance
            </TabsTrigger>
          </TabsList>
          </div>

          <TabsContent value="compose" className="mt-6">
            <div className="mb-4">
              <EmailUsagePanel variant="compact" />
            </div>
            {/* Follow-up due reminders */}

            {/* One panel, not a stack of amber slabs.
                Every reminder was its own tinted, bordered box with a bell
                emoji, so five follow-ups painted five amber bars across the top
                of the page and the urgency stopped meaning anything. They are
                rows under one heading; the count is what says how much is
                waiting. */}
            {dueFollowUps.length > 0 && (
              <Panel className="mb-4">
                <PanelHeader
                  title="Follow-ups due"
                  meta={`${dueFollowUps.length} waiting`}
                />
                <div>
                  {dueFollowUps.map(fu => {
                    const lead = leads.find(l => l.id === fu.lead_id);
                    return (
                      <div
                        key={fu.id}
                        className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border/30 px-4 py-2.5 last:border-b-0 sm:px-5"
                      >
                        <div className="min-w-0 flex-1">
                          <p className="truncate text-[0.8125rem] text-foreground">
                            {lead ? `${lead.contact_name} · ${lead.company_name}` : "Follow-up due"}
                          </p>
                          <p className="mt-0.5 truncate text-[0.6875rem] text-muted-foreground">{fu.subject}</p>
                        </div>
                        <div className="flex shrink-0 gap-1">
                          {lead && (
                            <Button
                              size="sm"
                              variant="outline"
                              className="h-7 text-[0.6875rem]"
                              onClick={() => {
                                focusLead(lead.id);
                                setSelectedTemplate("follow_up");
                                dismissFollowUpReminder(fu.id);
                              }}
                            >
                              Compose
                            </Button>
                          )}
                          <Button
                            size="sm"
                            variant="ghost"
                            className="h-7 text-[0.6875rem] text-muted-foreground"
                            onClick={() => dismissFollowUpReminder(fu.id)}
                          >
                            Done
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </Panel>
            )}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
              <Panel>
                <PanelHeader
                  title="Email configuration"
                  actions={
                    <>
                      <EmailTemplateManager
                      currentTemplate={{
                        goal: resolveActiveTemplate().goal,
                        suggestedSubject: subjectLine,
                        triggerContext,
                      }}
                      onLoadTemplate={(template: UserEmailTemplate) => {
                        if (template.suggested_subject) setSubjectLine(template.suggested_subject);
                        if (template.trigger_context) setTriggerContext(template.trigger_context);
                        if (template.goal) {
                          const matchingTemplate = EMAIL_TEMPLATES.find(t => t.goal === template.goal);
                          if (matchingTemplate) setSelectedTemplate(matchingTemplate.value);
                        }
                        setCurrentTemplateId(template.id);
                      }}
                      />
                      {currentDraftId && (
                        <Button variant="ghost" size="sm" onClick={clearForm}>
                          New email
                        </Button>
                      )}
                    </>
                  }
                />
                <PanelBody className="space-y-4">
                  {/* Send From selector */}
                  <div>
                    <Label className="text-[0.8125rem] font-medium text-foreground">
                      Send from
                      {connectedAccounts.length === 0 && (
                        <span className="ml-2 text-xs text-destructive">No accounts connected</span>
                      )}
                    </Label>
                    {connectedAccounts.length > 0 ? (
                      <Select value={selectedSenderId} onValueChange={setSelectedSenderId}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select sending account" />
                        </SelectTrigger>
                        <SelectContent>
                          {connectedAccounts.map((account) => (
                            <SelectItem key={account.id} value={account.id}>
                              <div className="flex items-center gap-2">
                                <Mail className="w-3 h-3 text-muted-foreground" />
                                {account.email}
                              </div>
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <p className="text-sm text-muted-foreground mt-1">
                        Connect a Google account in{" "}
                        <a href="/integrations" className="text-primary underline">Integrations</a>
                        {" "}to start sending.
                      </p>
                    )}

                    {/* Domain validation warnings */}
                    {selectedSenderId && (() => {
                      const account = connectedAccounts.find(a => a.id === selectedSenderId);
                      if (!account) return null;
                      const validation = validateSenderDomain(account.email);
                      if (!validation.isPersonal) return null;
                      return (
                        <div className="mt-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2 text-xs">
                          <div className="flex items-start gap-1.5">
                            <AlertTriangle className="w-3.5 h-3.5 text-amber-400 mt-0.5 flex-shrink-0" />
                            <div className="text-amber-400">
                              <p className="font-medium">Personal email detected</p>
                              <ul className="list-disc list-inside mt-1 space-y-0.5">
                                {validation.warnings.map((w, i) => <li key={i}>{w}</li>)}
                              </ul>
                            </div>
                          </div>
                        </div>
                      );
                    })()}
                  </div>

                  {/* Send time compliance warning */}
                  {sendTimeWarning && (
                    <div className="flex items-start gap-2 rounded-md border border-amber-500/30 bg-amber-500/10 p-2">
                      <Clock className="w-4 h-4 text-amber-400 mt-0.5 flex-shrink-0" />
                      <p className="text-xs text-amber-400">{sendTimeWarning}</p>
                    </div>
                  )}

                  <div>
                    <Label className="text-[0.8125rem] font-medium text-foreground">
                      {selectedLeadIds.length > 1 ? "Leads" : "Lead"}
                    </Label>
                    {/* A set, not a value. Bulk Send was this field with a
                        second generator and a second send loop bolted to it. */}
                    <LeadMultiSelect leads={leads} value={selectedLeadIds} onChange={chooseLeads} />

                    {/* Which of them is on screen. Only drawn when there is
                        more than one, because with one there is nothing to
                        step through. */}
                    {selectedLeadIds.length > 1 && (
                      <div className="mt-2 flex items-center justify-between gap-2 rounded-md border border-border/40 bg-muted/20 px-2 py-1.5">
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2"
                          onClick={() => {
                            const i = selectedLeadIds.indexOf(selectedLead);
                            setSelectedLead(selectedLeadIds[(i - 1 + selectedLeadIds.length) % selectedLeadIds.length]);
                          }}
                          aria-label="Previous lead"
                        >
                          <ChevronLeft className="h-3.5 w-3.5" />
                        </Button>
                        <span className="text-[0.6875rem] tabular-nums text-muted-foreground">
                          Previewing {Math.max(1, selectedLeadIds.indexOf(selectedLead) + 1)} of {selectedLeadIds.length}
                        </span>
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="h-7 px-2"
                          onClick={() => {
                            const i = selectedLeadIds.indexOf(selectedLead);
                            setSelectedLead(selectedLeadIds[(i + 1) % selectedLeadIds.length]);
                          }}
                          aria-label="Next lead"
                        >
                          <ChevronRight className="h-3.5 w-3.5" />
                        </Button>
                      </div>
                    )}

                    {/* Lead profile card — shows what the AI will personalize with */}
                    {selectedLead && (() => {
                      const lead = leads.find(l => l.id === selectedLead);
                      if (!lead) return null;
                      const tags = [
                        lead.job_title,
                        lead.industry,
                        lead.seniority,
                        lead.company_size || lead.employee_count,
                      ].filter(Boolean);
                      const techs = lead.technologies?.slice(0, 3) || [];
                      return (
                        /* Three pill treatments lived in this one box — a
                           tinted primary one for a fact, a "secondary" one for
                           a tool, a green one for the score — which made three
                           kinds of the same thing. And two emoji stood in for
                           labels, which is a picture doing a word's job. */
                        <div className="mt-2 space-y-2 rounded-lg border border-border/40 bg-muted/20 p-3">
                          <SectionLabel>What the agent will personalise from</SectionLabel>
                          <div className="flex flex-wrap gap-1.5">
                            {tags.map((tag, i) => <Chip key={i}>{tag}</Chip>)}
                            {techs.map((tech, i) => <Chip key={`t${i}`}>{tech}</Chip>)}
                            {lead.icp_score > 0 && <Chip selected>ICP {lead.icp_score}/100</Chip>}
                          </div>
                          {lead.company_description && (
                            <p className="line-clamp-1 text-[0.6875rem] text-muted-foreground">{lead.company_description}</p>
                          )}
                          {lead.notes && (
                            <p className="line-clamp-1 text-[0.6875rem] text-muted-foreground">
                              <span className="text-muted-foreground/60">Your note</span> {lead.notes}
                            </p>
                          )}
                          {tags.length === 0 && techs.length === 0 && (
                            <p className="text-[0.6875rem] leading-relaxed text-amber-400">
                              Almost nothing is known about this lead, so the email will be generic. Enrich it first.
                            </p>
                          )}
                        </div>
                      );
                    })()}

                    {/* Website research brief — what the AI actually read about them */}
                    {selectedLead && (
                      <LeadResearchPanel
                        className="mt-2"
                        research={leadResearch}
                        loading={researchLoading}
                        refreshing={researchRefreshing}
                        onRefresh={() => runLeadResearch(true)}
                        emptyMessage="Not researched yet. Generating an email reads this prospect's website first, or hit Refresh to research now."
                      />
                    )}
                  </div>


                  <div>
                    <Label className="text-[0.8125rem] font-medium text-foreground">
                      Template
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="ml-1 text-muted-foreground cursor-help">ⓘ</span>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-xs">
                            <p>Choose a template to guide the AI's email structure and purpose</p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </Label>
                    <Select value={selectedTemplate} onValueChange={handleTemplateSelect}>
                      <SelectTrigger>
                        <SelectValue placeholder="AI Auto-Pick (recommended)" />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="auto">
                          <div className="flex flex-col">
                            <span className="flex items-center gap-1.5">
                              <Sparkles className="h-3.5 w-3.5 text-primary" />
                              AI Auto-Pick
                              <span className="text-[10px] uppercase tracking-wide text-primary/80 ml-1">Recommended</span>
                            </span>
                            <span className="text-xs text-muted-foreground">
                              Picks the right template from each lead's research signals
                            </span>
                          </div>
                        </SelectItem>
                        <SelectGroup>
                          <SelectLabel>— Standard —</SelectLabel>
                          {EMAIL_TEMPLATES.filter(t => t.category === "standard").map((template) => (
                            <SelectItem key={template.value} value={template.value}>
                              <div className="flex flex-col">
                                <span>{template.label}</span>
                                <span className="text-xs text-muted-foreground">{template.description}</span>
                              </div>
                            </SelectItem>
                          ))}
                        </SelectGroup>
                        <SelectGroup>
                          <SelectLabel>— Intent Signals —</SelectLabel>
                          {EMAIL_TEMPLATES.filter(t => t.category === "signal").map((template) => (
                            <SelectItem key={template.value} value={template.value}>
                              <div className="flex flex-col">
                                <span className="flex items-center gap-1">
                                  <span>⚡</span>
                                  {template.label}
                                </span>
                                <span className="text-xs text-muted-foreground">{template.description}</span>
                              </div>
                            </SelectItem>
                          ))}
                        </SelectGroup>
                      </SelectContent>
                    </Select>
                    {selectedTemplate === "auto" && selectedLead && (
                      <div className="mt-2 flex items-start gap-2 rounded-md border border-primary/20 bg-primary/5 px-3 py-2 text-xs">
                        <Sparkles className="h-3.5 w-3.5 text-primary shrink-0 mt-0.5" />
                        <div className="flex-1 min-w-0">
                          <span className="text-muted-foreground">AI picked </span>
                          <span className="font-medium text-foreground">{autoPick.template.label}</span>
                          <span className="text-muted-foreground"> — {autoPick.reason}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => handleTemplateSelect(autoPick.template.value)}
                          className="text-primary hover:underline shrink-0"
                          title="Lock this template instead of auto-picking"
                        >
                          Override
                        </button>
                      </div>
                    )}
                  </div>

                  {/* P0.1 — First touch toggle */}
                  <div className="flex items-center justify-between gap-3 rounded-lg border border-border/40 bg-muted/20 p-3">
                    <div className="min-w-0">
                      <p className="text-[0.8125rem] font-medium text-foreground">
                        {isFirstTouch ? "First touch, plain text" : "Warm follow-up, HTML allowed"}
                      </p>
                      <p className="mt-1 text-[0.6875rem] leading-relaxed text-muted-foreground">
                        {isFirstTouch
                          ? "HTML is stripped from your signature, which lands in the inbox more often."
                          : "Your HTML signature is kept, for people who already know you."}
                      </p>
                    </div>
                    <Switch
                      checked={!isFirstTouch}
                      onCheckedChange={(v) => setIsFirstTouch(!v)}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <Label className="text-[0.8125rem] font-medium text-foreground">Tone</Label>
                      <Select value={emailTone} onValueChange={setEmailTone}>
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="professional">Professional</SelectItem>
                          <SelectItem value="friendly">Friendly</SelectItem>
                          <SelectItem value="casual">Casual</SelectItem>
                          <SelectItem value="formal">Formal</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>

                    <div>
                      <Label className="text-[0.8125rem] font-medium text-foreground">
                        Opening Word
                        <TooltipProvider>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <span className="ml-1 text-muted-foreground cursor-help">ⓘ</span>
                            </TooltipTrigger>
                            <TooltipContent className="max-w-xs">
                              <p>Start your email with one of these 7 proven words for higher response rates</p>
                            </TooltipContent>
                          </Tooltip>
                        </TooltipProvider>
                      </Label>
                      <Select value={openerWord} onValueChange={setOpenerWord}>
                        <SelectTrigger>
                          <SelectValue placeholder="Auto-select" />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="auto">Auto-select</SelectItem>
                          {OPENER_WORDS.map((word) => (
                            <SelectItem key={word.value} value={word.value}>
                              {word.label} - {word.example}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>

                  {selectedLeadIds.length > 1 ? (
                    <MultiLeadFields leads={selectedComposeLeads} drafts={composeDrafts} activeLeadId={selectedLead} onSelect={setSelectedLead} onChange={updateLeadCompose} field="trigger" generating={isGeneratingTrigger} onGenerate={(id) => void generateTriggerContext(id)} />
                  ) : (<div>
                    <Label className="text-[0.8125rem] font-medium text-foreground">
                      Trigger/Context
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span className="ml-1 text-muted-foreground cursor-help">ⓘ</span>
                          </TooltipTrigger>
                          <TooltipContent className="max-w-xs">
                            <p>Add personalized context like recent funding, job change, company news, or mutual connections</p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </Label>
                    <div className="flex gap-2">
                      <Input
                        value={triggerContext}
                        onChange={(e) => setTriggerContext(e.target.value)}
                        placeholder="e.g., Saw you just raised Series A from Accel..."
                        maxLength={300}
                        className="flex-1"
                      />
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={() => void generateTriggerContext()}
                        disabled={isGeneratingTrigger || !selectedLead}
                        className="shrink-0"
                        aria-label="Generate trigger context"
                      >
                        {isGeneratingTrigger ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Wand2 className="w-4 h-4" />
                        )}
                      </Button>
                    </div>
                    {!selectedLead && (
                      <p className="text-xs text-amber-400 mt-1">
                        ⚠️ Select a lead above to enable AI generation
                      </p>
                    )}
                    <p className="text-xs text-muted-foreground mt-1">
                      This becomes your personalized email opener
                    </p>
                  </div>)}


                  <div>
                    <Label className="text-[0.8125rem] font-medium text-foreground">
                      Your Business
                      <Badge variant="outline" className="ml-2 text-xs">Saved</Badge>
                    </Label>
                    <Textarea
                      value={businessDescription}
                      onChange={(e) => handleBusinessDescriptionChange(e.target.value)}
                      placeholder="e.g., We're an AI-powered revenue operations platform that helps B2B sales teams consolidate prospecting, enrichment, and outreach into one tool..."
                      className="min-h-[80px]"
                      maxLength={500}
                    />
                    <p className="text-xs text-muted-foreground mt-1">
                      Describe what your company does so AI generates emails with real info
                    </p>
                  </div>

                  {selectedLeadIds.length > 1 ? (
                    <MultiLeadFields leads={selectedComposeLeads} drafts={composeDrafts} activeLeadId={selectedLead} onSelect={setSelectedLead} onChange={updateLeadCompose} field="subject" generating={isGeneratingSubject} onGenerate={(id) => void generateSubjectLine(id)} />
                  ) : (<div>
                    <div className="flex items-center justify-between mb-1">
                      <Label className="text-[0.8125rem] font-medium text-foreground">Subject line</Label>
                      {subjectLine && (() => {
                        const lead = leads.find(l => l.id === selectedLead);
                        const { score, flags } = scoreSubjectLine(subjectLine, lead);
                        const color = score >= 80 ? "bg-green-500/15 text-green-400" : score >= 50 ? "bg-yellow-500/15 text-yellow-400" : "bg-destructive/15 text-destructive";
                        return (
                          <TooltipProvider>
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className={`inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium cursor-default ${color}`}>
                                  {score}/100
                                </span>
                              </TooltipTrigger>
                              {flags.length > 0 && (
                                <TooltipContent>
                                  <ul className="text-xs space-y-0.5">
                                    {flags.slice(0, 2).map((f, i) => <li key={i}>• {f}</li>)}
                                  </ul>
                                </TooltipContent>
                              )}
                            </Tooltip>
                          </TooltipProvider>
                        );
                      })()}
                    </div>
                    <div className="flex gap-2">
                      <Input
                        value={subjectLine}
                        onChange={(e) => setSubjectLine(e.target.value)}
                        placeholder="Enter subject line or generate one..."
                        className="flex-1"
                        maxLength={200}
                      />
                      <Button
                        variant="outline"
                        size="icon"
                        onClick={() => void generateSubjectLine()}
                        disabled={isGeneratingSubject || !selectedLead}
                        className="shrink-0"
                        aria-label="Generate subject line"
                      >
                        {isGeneratingSubject ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Wand2 className="w-4 h-4" />
                        )}
                      </Button>
                    </div>
                    {!selectedLead && (
                      <p className="text-xs text-amber-400 mt-1">
                        ⚠️ Select a lead above to enable AI generation
                      </p>
                    )}
                  </div>)}

                  <div className="space-y-3">
                    <div className="flex gap-2">
                      <Button
                        onClick={() => generateForSelection()}
                        disabled={isGenerating || !selectedLead}
                        className="flex-1 bg-gradient-to-r from-primary to-accent hover:opacity-90"
                        size="lg"
                      >
                        {isGenerating ? (
                          <>
                            <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                            Generating...
                          </>
                        ) : (
                          <>
                            <Sparkles className="w-4 h-4 mr-2" />
                            {selectedLeadIds.length > 1 ? `Generate ${selectedLeadIds.length} emails` : "Generate Email"}
                          </>
                        )}
                      </Button>
                      <TooltipProvider>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="outline"
                              size="lg"
                              onClick={generateABVariants}
                              disabled={isGeneratingVariants || !selectedLead}
                            >
                              {isGeneratingVariants ? (
                                <Loader2 className="w-4 h-4 animate-spin" />
                              ) : (
                                <Shuffle className="w-4 h-4" />
                              )}
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>
                            <p>Generate 3 A/B variants to compare</p>
                          </TooltipContent>
                        </Tooltip>
                      </TooltipProvider>
                    </div>
                    <div className="flex items-center justify-center gap-2">
                      <Switch
                        id="framework-toggle"
                        checked={use4SentenceFramework}
                        onCheckedChange={setUse4SentenceFramework}
                      />
                      <label htmlFor="framework-toggle" className="text-xs text-muted-foreground cursor-pointer select-none">
                        {use4SentenceFramework
                          ? "4-sentence framework (observation → pain → solution → CTA)"
                          : "Template-specific structure • Click shuffle for A/B testing"}
                      </label>
                    </div>
                    {/* P1.2 — Auto-queue follow-up */}
                    <div className="flex items-center justify-center gap-2">
                      <Switch
                        id="auto-followup-toggle"
                        checked={autoQueueFollowUp}
                        onCheckedChange={setAutoQueueFollowUp}
                      />
                      <label htmlFor="auto-followup-toggle" className="text-xs text-muted-foreground cursor-pointer select-none">
                        {autoQueueFollowUp ? "Auto-queue follow-up (saves to drafts on send)" : "Auto-queue follow-up"}
                      </label>
                    </div>
                    {!businessDescription && selectedLead && (
                      <p className="text-xs text-amber-400 text-center">
                        ⚠️ Add your business description above for stronger personalization and social proof
                      </p>
                    )}
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        onClick={() => void saveDraft()}
                        disabled={isSavingDraft || (!selectedLead && !subjectLine && !generatedEmail)}
                        className="flex-1"
                      >
                        {isSavingDraft ? (
                          <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                        ) : (
                          <>
                            <Save className="w-4 h-4 mr-2" />
                            {selectedLeadIds.length > 1 ? "Save reviewed draft" : "Save Draft"}
                          </>
                        )}
                      </Button>
                    </div>
                  </div>

                  {/* A/B Variant Picker */}
                  {showVariantPicker && (
                    <div className="mt-4 p-4 border rounded-lg bg-muted/20">
                      <div className="flex items-center justify-between mb-3">
                        <h3 className="font-semibold text-sm">3 angles — pick the best one</h3>
                        <Button
                          variant="ghost"
                          size="icon"
                          className="h-6 w-6"
                          aria-label="Close variant picker"
                          onClick={() => {
                            setShowVariantPicker(false);
                            setEmailVariants([]);
                          }}
                        >
                          <X className="w-4 h-4" />
                        </Button>
                      </div>
                      {isGeneratingVariants ? (
                        <div className="flex items-center justify-center py-8">
                          <Loader2 className="w-6 h-6 animate-spin mr-2" />
                          <span className="text-sm text-muted-foreground">Generating 3 different angles...</span>
                        </div>
                      ) : (
                        <div className="space-y-3">
                          {emailVariants.map((variant, index) => (
                            <div
                              key={variant.id}
                              className="p-3 border rounded-lg bg-background hover:border-primary cursor-pointer transition-colors group"
                              onClick={() => selectVariant(variant)}
                            >
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex-1 min-w-0">
                                  <div className="flex items-center gap-2 mb-1.5">
                                    <Badge variant="outline" className="text-[10px] px-1.5 py-0 shrink-0">
                                      {String.fromCharCode(65 + index)}
                                    </Badge>
                                    {variant.label && (
                                      <span className="text-[10px] text-muted-foreground truncate">
                                        {variant.label}
                                      </span>
                                    )}
                                  </div>
                                  <p className="text-sm font-medium truncate">{variant.subject}</p>
                                  <p className="text-xs text-muted-foreground mt-1 line-clamp-2">
                                    {variant.body.slice(0, 130)}...
                                  </p>
                                </div>
                                <Button variant="ghost" size="icon" className="shrink-0 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 transition-opacity" aria-label="Select this variant">
                                  <Check className="w-4 h-4" />
                                </Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  )}
                </PanelBody>
              </Panel>

              <Panel>
                <PanelHeader title={selectedLeadIds.length > 1 ? `Generated emails (${selectedLeadIds.length})` : "Generated email"} />
                <PanelBody className="space-y-4">
                  {/* The envelope, in the shape an envelope has: a fixed label
                      column so the two values line up instead of starting at
                      wherever their label happened to end. */}
                  {selectedLeadIds.length < 2 && <dl className="space-y-1 rounded-lg border border-border/40 bg-muted/20 p-3">
                    <div className="flex gap-2 text-[0.8125rem]">
                      <dt className="w-14 shrink-0 text-muted-foreground/60">To</dt>
                      <dd className="min-w-0 truncate text-foreground">
                        {leads.find(l => l.id === selectedLead)?.contact_email || (
                          <span className="text-muted-foreground">Pick a lead first</span>
                        )}
                      </dd>
                    </div>
                    <div className="flex gap-2 text-[0.8125rem]">
                      <dt className="w-14 shrink-0 text-muted-foreground/60">Subject</dt>
                      <dd className="min-w-0 text-foreground">
                        {subjectLine || <span className="text-muted-foreground">Not written yet</span>}
                      </dd>
                    </div>
                  </dl>}

                  {/* P0.1 — First touch HTML signature warning */}
                  {isFirstTouch && signature && /<[a-z]/i.test(signature) && (
                    <Alert className="border-yellow-500/40 bg-yellow-500/10">
                      <AlertTriangle className="w-4 h-4 text-yellow-400" />
                      <AlertDescription className="text-yellow-400 text-xs">
                        First-touch plain text mode — HTML signature stripped. Keeps you out of promotions tab.
                      </AlertDescription>
                    </Alert>
                  )}

                  {/* Spintax toggle */}
                  <div className="flex items-center justify-between p-2 border rounded-lg">
                    <div className="flex items-center gap-2">
                      <Shuffle className="w-4 h-4 text-muted-foreground" />
                      <div>
                        <p className="text-sm font-medium">Spintax Variation</p>
                        <p className="text-xs text-muted-foreground">
                          Randomize phrasing {"Hi|Hello|Hey"} to avoid pattern detection
                        </p>
                      </div>
                    </div>
                    <Switch
                      checked={useSpintax}
                      onCheckedChange={setUseSpintax}
                    />
                  </div>

                  <div>
                    {/* P3.1 — Desktop/Mobile preview toggle */}
                    <div className="flex items-center justify-between mb-1.5">
                      <Label className="text-[0.8125rem] font-medium text-foreground">Body</Label>
                      <div className="flex items-center gap-1 rounded-md border p-0.5">
                        <Button
                          variant={previewMode === "desktop" ? "secondary" : "ghost"}
                          size="sm"
                          className="h-6 px-2 text-xs"
                          onClick={() => setPreviewMode("desktop")}
                        >
                          <Monitor className="w-3 h-3 mr-1" />
                          Desktop
                        </Button>
                        <Button
                          variant={previewMode === "mobile" ? "secondary" : "ghost"}
                          size="sm"
                          className="h-6 px-2 text-xs"
                          onClick={() => setPreviewMode("mobile")}
                        >
                          <Smartphone className="w-3 h-3 mr-1" />
                          Mobile
                        </Button>
                      </div>
                    </div>

                    {selectedLeadIds.length > 1 ? (
                      <MultiLeadEmails leads={selectedComposeLeads} drafts={composeDrafts} activeLeadId={selectedLead} onSelect={setSelectedLead} onChange={updateLeadCompose} mode={previewMode} generating={isGenerating} generatingLeadId={generatingLeadId} onGenerate={(id) => void generateEmail({ leadId: id })} />
                    ) : previewMode === "mobile" && generatedEmail ? (
                      <div className="flex justify-center bg-gray-900 rounded-xl p-2 sm:p-4">
                        {/* iPhone mock frame */}
                        <div className="relative w-full max-w-[375px]">

                          {/* Notch bar */}
                          <div className="bg-gray-800 rounded-t-2xl h-6 flex items-center justify-center">
                            <div className="w-16 h-3 bg-gray-700 rounded-full" />
                          </div>
                          {/* Screen */}
                          <div
                            className="overflow-auto rounded-b-2xl border border-gray-700 bg-white p-4"
                            style={{ maxHeight: '400px', fontSize: '14px', lineHeight: '1.5', color: '#333' }}
                          >
                            <div
                              dangerouslySetInnerHTML={{
                                __html: DOMPurify.sanitize(generatedEmail.replace(/\n/g, '<br/>'))
                              }}
                            />
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="flex gap-2 mt-1.5">
                        <Textarea
                          value={generatedEmail}
                          onChange={(e) => setGeneratedEmail(e.target.value)}
                          className="min-h-[280px] flex-1"
                          placeholder="Your personalized sales email will appear here. Click the wand icon to generate with AI..."
                        />
                        <Button
                          variant="outline"
                          size="icon"
                          className="shrink-0 self-start"
                          onClick={() => generateForSelection()}
                          disabled={isGenerating || !selectedLead}
                        >
                          {isGenerating ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Wand2 className="w-4 h-4" />
                          )}
                        </Button>
                      </div>
                    )}
                  </div>
                  {generatedEmail && (
                    <div className="space-y-3">
                      <EmailQualityChecker
                        subject={subjectLine}
                        body={generatedEmail}
                        isFirstTouch={isFirstTouch}
                        onFix={handleQualityFix}
                        fixingCheck={fixingCheck}
                        verifiedProof={(() => {
                          const l = leads.find((x) => x.id === selectedLead);
                          const decision = evaluateStoredSnapshots({
                            userId: complianceSettings.userId,
                            leadId: selectedLead,
                            company: l?.company_name ?? "",
                            websiteHost: (() => {
                              const raw = String((l as { company_website?: string }).company_website ?? "");
                              try { return new URL(raw.includes("://") ? raw : `https://${raw}`).hostname.replace(/^www\./, ""); }
                              catch { return null; }
                            })(),
                            now: new Date().toISOString(),
                            stored: trustedPayloads,
                          });
                          return decision.facts.map((fact) => fact.span).join("\n");
                        })()}
                        lead={(() => { const l = leads.find((x) => x.id === selectedLead); return l ? { company: l.company_name, contactName: l.contact_name } : undefined; })()}
                      />
                      <EmailRubricPanel
                        subject={subjectLine}
                        body={generatedEmail}
                        leadId={selectedLead}
                        threadId={replyThreadId}
                        groundingNote={scoreEmailQuality(subjectLine, generatedEmail, isFirstTouch, undefined, (() => {
                          const l = leads.find((x) => x.id === selectedLead);
                          return evaluateStoredSnapshots({
                            userId: complianceSettings.userId,
                            leadId: selectedLead,
                            company: l?.company_name ?? "",
                            websiteHost: (() => {
                              const raw = String((l as { company_website?: string }).company_website ?? "");
                              try { return new URL(raw.includes("://") ? raw : `https://${raw}`).hostname.replace(/^www\./, ""); }
                              catch { return null; }
                            })(),
                            now: new Date().toISOString(),
                            stored: trustedPayloads,
                          }).facts.map((fact) => fact.span).join("\n");
                        })()).blockers.some((finding) => finding.rule === "ungrounded_prospect_claim")
                          ? "A relevance score does not check those details against retrieved pages, and it does not approve sending while a grounding blocker is present."
                          : null}
                        onApplyBody={(next) => { setGeneratedEmail(next); void saveDraft({ body: next, subject: subjectLine }); }}
                        onApplySubject={(next) => { setSubjectLine(next); void saveDraft({ subject: next, body: generatedEmail }); }}
                        onApplyDraft={(nextSubject, nextBody) => {
                          setSubjectLine(nextSubject);
                          setGeneratedEmail(nextBody);
                          void saveDraft({ subject: nextSubject, body: nextBody });
                        }}
                      />
                      <EmailAuditPanel
                        subject={subjectLine}
                        body={generatedEmail}
                        position={isFirstTouch ? 1 : undefined}
                      />

                      <div className="flex gap-2">
                        <Button
                          className="flex-1"
                          onClick={() =>
                            selectedLeadIds.length > 1 ? setBulkSendOpen(true) : sendEmail()
                          }
                          disabled={isSending || isScheduling || dailyEmailsSent >= dailyEmailLimit}
                        >
                          {isSending ? (
                            <>
                              <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                              Sending...
                            </>
                          ) : (
                            <>
                              <Send className="w-4 h-4 mr-2" />
                              Send Now
                            </>
                          )}
                        </Button>
                        <Popover open={schedulePopoverOpen} onOpenChange={setSchedulePopoverOpen}>
                          <PopoverTrigger asChild>
                            <Button
                              variant="outline"
                              disabled={isSending || isScheduling}
                            >
                              <Clock className="w-4 h-4 mr-2" />
                              Schedule
                            </Button>
                          </PopoverTrigger>
                          <PopoverContent className="w-auto p-4 max-h-[80vh] overflow-y-auto" align="end" side="top">
                            <div className="space-y-3">
                              <p className="text-sm font-medium">Schedule Send</p>
                              <Calendar
                                mode="single"
                                selected={scheduleDate}
                                onSelect={setScheduleDate}
                                disabled={(date) => date < new Date(new Date().setHours(0,0,0,0))}
                                className={cn("p-3 pointer-events-auto")}
                              />
                              <div>
                                <Label className="text-[0.6875rem] text-muted-foreground">Time</Label>
                                <Input
                                  type="time"
                                  value={scheduleTime}
                                  onChange={(e) => setScheduleTime(e.target.value)}
                                  className="mt-1"
                                />
                              </div>
                              {scheduleDate && (
                                <p className="text-xs text-muted-foreground">
                                  Will send on {format(scheduleDate, "PPP")} at {scheduleTime}
                                </p>
                              )}
                              <Button
                                className="w-full"
                                onClick={scheduleEmail}
                                disabled={isScheduling || !scheduleDate}
                              >
                                {isScheduling ? (
                                  <>
                                    <Loader2 className="w-4 h-4 mr-2 animate-spin" />
                                    Scheduling...
                                  </>
                                ) : (
                                  <>
                                    <Clock className="w-4 h-4 mr-2" />
                                    Schedule Email
                                  </>
                                )}
                              </Button>
                            </div>
                          </PopoverContent>
                        </Popover>
                        {subjectLine.toLowerCase().includes("meeting") && (
                          <Button
                            variant="outline"
                            onClick={scheduleCalendarMeeting}
                          >
                            <CalendarPlus className="w-4 h-4 mr-2" />
                            Add to Calendar
                          </Button>
                        )}
                      </div>
                      {/* P2.2 — Send-time intelligence hint */}
                      {selectedLead && (() => {
                        const lead = leads.find(l => l.id === selectedLead);
                        if (!lead) return null;
                        return (
                          <p className="text-xs text-muted-foreground mt-1">
                            {getBestSendTime(lead)}
                          </p>
                        );
                      })()}
                    </div>
                  )}
                </PanelBody>
              </Panel>
            </div>
          </TabsContent>

          <TabsContent value="sent" className="mt-6">
            <Panel>
              <PanelHeader title="Sent emails" meta={sentCount > 0 ? `${sentCount} sent` : undefined} />
              <PanelBody>
                <SentEmailsTable onDeleted={loadCounts} />
              </PanelBody>
            </Panel>
          </TabsContent>

          <TabsContent value="drafts" className="mt-6">
            <Panel>
              <PanelHeader title="Email drafts" meta={draftsCount > 0 ? `${draftsCount} saved` : undefined} />
              <PanelBody>
                <EmailDraftsTable onLoadDraft={loadDraft} onChanged={loadCounts} />
              </PanelBody>
            </Panel>
          </TabsContent>

          <TabsContent value="sequences" className="mt-6 space-y-8">
            <AiSequenceBuilder />
            <SequencesList />
          </TabsContent>

          <TabsContent value="blocks" className="mt-6">
            <MessageBlocksList />
          </TabsContent>

          <TabsContent value="performance" className="mt-6">
            <div className="space-y-4">
              {/* P3.3 / P4.3 — Open tracking warning */}
              <div className="flex items-start gap-3 p-3 rounded-lg bg-amber-500/10 border border-amber-500/20 text-amber-400 text-sm">
                <AlertTriangle className="w-4 h-4 mt-0.5 flex-shrink-0" />
                <span>Open tracking pixels can hurt cold email deliverability. <strong>Reply rate</strong> is your real metric — use opens as directional only.</span>
              </div>
              <EmailUsagePanel />
              <EmailPerformanceStats />
              <p className="text-xs text-muted-foreground text-center">Focus on reply rate as your primary metric.</p>

            </div>
          </TabsContent>
        </Tabs>
      </div>
    </DashboardLayout>
  );
};

export default Outreach;
