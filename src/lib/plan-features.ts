// Plan-based feature gating configuration for OutReign
// All features remain visible - plans control capacity, depth, and throughput
//
// Search-credit limits are not declared here: they come from
// PLAN_SEARCH_LIMITS, the single source of truth that fetch-external-leads
// enforces against. Everything else below is feature gating.
import { CUSTOM_SKILL_LIMITS, PLAN_SEARCH_LIMITS } from '../../supabase/functions/_shared/plan-limits.ts';

export const PLAN_FEATURES = {
  free: {
    name: 'Free',
    price: 0,
    
    // Search credits — see PLAN_SEARCH_LIMITS
    monthlySearchCredits: PLAN_SEARCH_LIMITS.free.monthlySearchCredits,
    dailySearchLimit: PLAN_SEARCH_LIMITS.free.dailySearchLimit,
    exportTier: 'none' as const,
    
    // Lead Intelligence Engine
    maxResultsPerSearch: PLAN_SEARCH_LIMITS.free.maxResultsPerSearch,
    enrichmentLevel: 'none',
    advancedFilters: false,
    apiAccessLeads: false,
    
    // ICP Builder
    icpProfiles: 0,
    icpMatchScoring: false,
    icpLookalike: false,
    
    // AI Outreach Studio
    activeSequences: 0,
    personalizationLevel: 'none',
    aiFirstLines: false,
    multiChannelLogic: false,
    emailQualityChecker: false,
    
    // Email Sequences
    stepsPerSequence: 0,
    sequenceType: 'none' as const,
    sequenceBranching: false,
    sequenceTemplates: false,
    replyAnalysis: false,
    handoffAlerts: 'none' as const,
    relevanceFilter: false,
    messageBlocks: 0,
    engagementStates: 'none' as const,
    sequenceABTesting: 0,
    sequenceAnalytics: 'none' as const,
    
    // Reply Inbox
    unifiedInbox: false,
    inboxAIDrafts: false,
    inboxAutoClassification: false,
    
    // Meeting Automator
    calendarConnections: 0,
    smartRouting: false,
    priorityBooking: false,
    
    // Smart Deal Pipeline
    automatedStageProgression: false,
    revenueForecasting: false,
    customPipelines: false,
    advancedAutomationTriggers: false,
    
    // AI Sales Coach
    coachingLevel: 'view-only',
    coachMessagesPerMonth: 5,
    realTimeAnalysis: 'none',
    liveCoaching: false,
    customPlaybooks: false,
    
    // Automation Builder
    automationRules: 0,
    advancedWorkflows: false,
    conditionalLogicDepth: 0,
    
    // Deliverability
    deliverabilityDashboard: false,
    mailboxWarmup: false,
    dnsHealthChecker: false,
    
    // Analytics Dashboard
    analyticsLevel: 'summary',
    funnelAnalytics: false,
    repPerformance: false,
    customReports: false,
    dataExports: false,
    apiAccessAnalytics: false,
    
    // AI Recommendations
    recommendationLevel: 'none',

    // AI SDR Agent
    aiAgentTier: 'free' as 'free',
    agentBuilds: 1,
    agentMaxDailyReplies: 3,
    agentDailyLeadSourcing: 25,
    // Agent Skills: premade skills are available on every plan; this caps the
    // custom ones an owner can write. -1 is unlimited.
    customSkills: CUSTOM_SKILL_LIMITS.free,
    agentMinDelayMinutes: 120,
    agentAutoSend: false,
    agentDeliverabilityCheck: true,
    agentAutoHandleObjections: false,
    agentAutoBookMeetings: false,
  },

  starter: {
    name: 'Starter',
    price: 39,
    
    // Search credits — see PLAN_SEARCH_LIMITS
    monthlySearchCredits: PLAN_SEARCH_LIMITS.starter.monthlySearchCredits,
    dailySearchLimit: PLAN_SEARCH_LIMITS.starter.dailySearchLimit,
    exportTier: 'standard' as const,
    
    // Lead Intelligence Engine
    maxResultsPerSearch: PLAN_SEARCH_LIMITS.starter.maxResultsPerSearch,
    enrichmentLevel: 'basic',
    advancedFilters: false,
    apiAccessLeads: true,
    
    // ICP Builder
    icpProfiles: 3,
    icpMatchScoring: true,
    icpLookalike: false,
    
    // AI Outreach Studio
    activeSequences: 1,
    personalizationLevel: 'basic',
    aiFirstLines: false,
    multiChannelLogic: false,
    emailQualityChecker: true,
    
    // Email Sequences
    stepsPerSequence: 2,
    sequenceType: 'basic' as const,
    sequenceBranching: false,
    sequenceTemplates: true,
    replyAnalysis: false,
    handoffAlerts: 'none' as const,
    relevanceFilter: false,
    messageBlocks: 3,
    engagementStates: 'basic' as const,
    sequenceABTesting: 0,
    sequenceAnalytics: 'basic' as const,
    
    // Reply Inbox
    unifiedInbox: false,
    inboxAIDrafts: false,
    inboxAutoClassification: false,
    
    // Meeting Automator
    calendarConnections: 1,
    smartRouting: false,
    priorityBooking: false,
    
    // Smart Deal Pipeline
    automatedStageProgression: true,
    revenueForecasting: false,
    customPipelines: false,
    advancedAutomationTriggers: false,
    
    // AI Sales Coach
    coachingLevel: 'basic',
    coachMessagesPerMonth: 50,
    realTimeAnalysis: 'limited',
    liveCoaching: false,
    customPlaybooks: false,
    
    // Automation Builder
    automationRules: 2,
    advancedWorkflows: false,
    conditionalLogicDepth: 0,
    
    // Deliverability
    deliverabilityDashboard: false,
    mailboxWarmup: false,
    dnsHealthChecker: false,
    
    // Analytics Dashboard
    analyticsLevel: 'basic',
    funnelAnalytics: false,
    repPerformance: false,
    customReports: false,
    dataExports: false,
    apiAccessAnalytics: true,
    
    // AI Recommendations
    recommendationLevel: 'basic',

    // AI SDR Agent
    aiAgentTier: 'starter' as 'starter',
    agentBuilds: 1,
    agentMaxDailyReplies: 15,
    agentDailyLeadSourcing: 100,
    // Agent Skills: premade skills are available on every plan; this caps the
    // custom ones an owner can write. -1 is unlimited.
    customSkills: CUSTOM_SKILL_LIMITS.starter,
    agentMinDelayMinutes: 60,
    agentAutoSend: true,
    agentDeliverabilityCheck: true,
    agentAutoHandleObjections: false,
    agentAutoBookMeetings: false,
  },

  growth: {
    name: 'Growth',
    price: 89,
    
    // Search credits — see PLAN_SEARCH_LIMITS
    monthlySearchCredits: PLAN_SEARCH_LIMITS.growth.monthlySearchCredits,
    dailySearchLimit: PLAN_SEARCH_LIMITS.growth.dailySearchLimit,
    exportTier: 'advanced' as const,
    
    // Lead Intelligence Engine
    maxResultsPerSearch: PLAN_SEARCH_LIMITS.growth.maxResultsPerSearch,
    enrichmentLevel: 'standard',
    advancedFilters: false,
    apiAccessLeads: true,
    
    // ICP Builder
    icpProfiles: 10,
    icpMatchScoring: true,
    icpLookalike: true,
    
    // AI Outreach Studio
    activeSequences: 3,
    personalizationLevel: 'basic',
    aiFirstLines: false,
    multiChannelLogic: false,
    emailQualityChecker: true,
    
    // Email Sequences
    stepsPerSequence: 3,
    sequenceType: 'basic' as const,
    sequenceBranching: false,
    sequenceTemplates: true,
    replyAnalysis: false,
    handoffAlerts: 'none' as const,
    relevanceFilter: false,
    messageBlocks: 5,
    engagementStates: 'basic' as const,
    sequenceABTesting: 0,
    sequenceAnalytics: 'basic' as const,
    
    // Reply Inbox
    unifiedInbox: true,
    inboxAIDrafts: true,
    inboxAutoClassification: true,
    
    // Meeting Automator
    calendarConnections: 1,
    smartRouting: false,
    priorityBooking: false,
    
    // Smart Deal Pipeline
    automatedStageProgression: true,
    revenueForecasting: false,
    customPipelines: false,
    advancedAutomationTriggers: false,
    
    // AI Sales Coach
    coachingLevel: 'basic',
    coachMessagesPerMonth: 200,
    realTimeAnalysis: 'limited',
    liveCoaching: false,
    customPlaybooks: false,
    
    // Automation Builder
    automationRules: 5,
    advancedWorkflows: false,
    conditionalLogicDepth: 1,
    
    // Deliverability
    deliverabilityDashboard: true,
    mailboxWarmup: true,
    dnsHealthChecker: true,
    
    // Analytics Dashboard
    analyticsLevel: 'core',
    funnelAnalytics: false,
    repPerformance: false,
    customReports: false,
    dataExports: false,
    apiAccessAnalytics: true,
    
    // AI Recommendations
    recommendationLevel: 'general',

    // AI SDR Agent — Growth tier: monitor + reply to interested only, deliverability check
    aiAgentTier: 'growth' as 'growth',
    agentBuilds: 3,
    agentMaxDailyReplies: 50,
    agentDailyLeadSourcing: 300,
    // Agent Skills: premade skills are available on every plan; this caps the
    // custom ones an owner can write. -1 is unlimited.
    customSkills: CUSTOM_SKILL_LIMITS.growth,
    agentMinDelayMinutes: 30,
    agentAutoSend: true,
    agentDeliverabilityCheck: true,
    agentAutoHandleObjections: true,
    agentAutoBookMeetings: false,
  },

  agency: {
    name: 'Agency',
    price: 249,

    // Search credits — see PLAN_SEARCH_LIMITS
    monthlySearchCredits: PLAN_SEARCH_LIMITS.agency.monthlySearchCredits,
    dailySearchLimit: PLAN_SEARCH_LIMITS.agency.dailySearchLimit,
    exportTier: 'unlimited' as const,

    // Lead Intelligence Engine
    maxResultsPerSearch: PLAN_SEARCH_LIMITS.agency.maxResultsPerSearch,
    enrichmentLevel: 'premium',
    advancedFilters: true,
    apiAccessLeads: true,

    // ICP Builder
    icpProfiles: -1, // unlimited
    icpMatchScoring: true,
    icpLookalike: true,

    // AI Outreach Studio
    activeSequences: -1,
    personalizationLevel: 'premium',
    aiFirstLines: true,
    multiChannelLogic: true,
    emailQualityChecker: true,

    // Email Sequences
    stepsPerSequence: -1,
    sequenceType: 'custom' as const,
    sequenceBranching: true,
    sequenceTemplates: true,
    replyAnalysis: true,
    replyAnalysisCustomSignals: true,
    handoffAlerts: 'webhook' as const,
    relevanceFilter: 'advanced' as const,
    messageBlocks: -1,
    messageBlocksTeamSharing: true,
    engagementStates: 'custom' as const,
    sequenceABTesting: -1,
    sequenceAnalytics: 'premium' as const,

    // Reply Inbox
    unifiedInbox: true,
    inboxAIDrafts: true,
    inboxAutoClassification: true,

    // Meeting Automator
    calendarConnections: -1,
    smartRouting: true,
    priorityBooking: true,

    // Smart Deal Pipeline
    automatedStageProgression: true,
    revenueForecasting: true,
    customPipelines: true,
    advancedAutomationTriggers: true,

    // AI Sales Coach
    coachingLevel: 'premium',
    coachMessagesPerMonth: -1,
    realTimeAnalysis: 'full',
    liveCoaching: true,
    customPlaybooks: true,

    // Automation Builder
    automationRules: -1,
    advancedWorkflows: true,
    conditionalLogicDepth: -1,

    // Deliverability
    deliverabilityDashboard: true,
    mailboxWarmup: true,
    dnsHealthChecker: true,

    // Analytics Dashboard
    analyticsLevel: 'premium',
    funnelAnalytics: true,
    repPerformance: true,
    customReports: true,
    dataExports: true,
    apiAccessAnalytics: true,

    // AI Recommendations
    recommendationLevel: 'predictive',

    // Agency-exclusive features
    whiteLabelPortal: true,
    clientPortalAccess: true,
    agencyReporting: true,
    referralProgram: true,
    priorityAPIAccess: true,

    // AI SDR Agent — Elite tier: all features, highest limits, priority
    aiAgentTier: 'elite' as 'elite',
    agentBuilds: -1,
    agentMaxDailyReplies: 500,
    agentDailyLeadSourcing: -1,
    // Agent Skills: premade skills are available on every plan; this caps the
    // custom ones an owner can write. -1 is unlimited.
    customSkills: CUSTOM_SKILL_LIMITS.agency,
    agentMinDelayMinutes: 5,
    agentAutoSend: true,
    agentDeliverabilityCheck: true,
    agentAutoHandleObjections: true,
    agentAutoBookMeetings: true,
  },

  pro: {
    name: 'Pro',
    price: 179,
    
    // Search credits — see PLAN_SEARCH_LIMITS
    monthlySearchCredits: PLAN_SEARCH_LIMITS.pro.monthlySearchCredits,
    dailySearchLimit: PLAN_SEARCH_LIMITS.pro.dailySearchLimit,
    exportTier: 'unlimited' as const,
    
    // Lead Intelligence Engine
    maxResultsPerSearch: PLAN_SEARCH_LIMITS.pro.maxResultsPerSearch,
    enrichmentLevel: 'premium',
    advancedFilters: true,
    apiAccessLeads: true,
    
    // ICP Builder
    icpProfiles: -1, // unlimited
    icpMatchScoring: true,
    icpLookalike: true,
    
    // AI Outreach Studio
    activeSequences: -1, // unlimited
    personalizationLevel: 'premium',
    aiFirstLines: true,
    multiChannelLogic: true,
    emailQualityChecker: true,
    
    // Email Sequences
    stepsPerSequence: -1, // unlimited
    sequenceType: 'custom' as const,
    sequenceBranching: true,
    sequenceTemplates: true,
    replyAnalysis: true,
    replyAnalysisCustomSignals: true,
    handoffAlerts: 'webhook' as const,
    relevanceFilter: 'advanced' as const,
    messageBlocks: -1, // unlimited
    messageBlocksTeamSharing: true,
    engagementStates: 'custom' as const,
    sequenceABTesting: -1, // unlimited
    sequenceAnalytics: 'premium' as const,
    
    // Reply Inbox
    unifiedInbox: true,
    inboxAIDrafts: true,
    inboxAutoClassification: true,
    
    // Meeting Automator
    calendarConnections: -1, // unlimited
    smartRouting: true,
    priorityBooking: true,
    
    // Smart Deal Pipeline
    automatedStageProgression: true,
    revenueForecasting: true,
    customPipelines: true,
    advancedAutomationTriggers: true,
    
    // AI Sales Coach
    coachingLevel: 'premium',
    coachMessagesPerMonth: 750,
    realTimeAnalysis: 'full',
    liveCoaching: true,
    customPlaybooks: true,
    
    // Automation Builder
    automationRules: -1, // unlimited
    advancedWorkflows: true,
    conditionalLogicDepth: -1, // unlimited
    
    // Deliverability
    deliverabilityDashboard: true,
    mailboxWarmup: true,
    dnsHealthChecker: true,
    
    // Analytics Dashboard
    analyticsLevel: 'premium',
    funnelAnalytics: true,
    repPerformance: true,
    customReports: true,
    dataExports: true,
    apiAccessAnalytics: true,
    
    // AI Recommendations
    recommendationLevel: 'predictive',

    // Agency-exclusive features (not available on Pro)
    whiteLabelPortal: false,
    clientPortalAccess: false,
    agencyReporting: false,
    referralProgram: false,
    priorityAPIAccess: false,

    // AI SDR Agent — Pro tier: full features, high limits
    aiAgentTier: 'pro' as 'pro',
    agentBuilds: 5,
    agentMaxDailyReplies: 150,
    agentDailyLeadSourcing: 750,
    // Agent Skills: premade skills are available on every plan; this caps the
    // custom ones an owner can write. -1 is unlimited.
    customSkills: CUSTOM_SKILL_LIMITS.pro,
    agentMinDelayMinutes: 10,
    agentAutoSend: true,
    agentDeliverabilityCheck: true,
    agentAutoHandleObjections: true,
    agentAutoBookMeetings: true,
  },
} as const;

export type PlanType = keyof typeof PLAN_FEATURES;
export type PlanFeatures = typeof PLAN_FEATURES[PlanType];

// Feature upgrade messages - educational, not aggressive
export const UPGRADE_MESSAGES = {
  leadSearch: {
    title: 'Lead Discovery',
    description: 'Unlock AI-powered lead search to find qualified prospects that match your ideal customer profile.',
    availableOn: 'growth',
  },
  enrichment: {
    title: 'Lead Enrichment',
    description: 'Enrich your leads with verified contact data, company info, and buying signals.',
    availableOn: 'growth',
  },
  pipelineAccess: {
    title: 'Full Pipeline Access',
    description: 'Manage your deals with a visual pipeline, drag-and-drop stages, and deal tracking.',
    availableOn: 'growth',
  },
  advancedFilters: {
    title: 'Advanced Discovery Filters',
    description: 'Target leads with intent signals, seniority levels, and buying indicators for higher conversion rates.',
    availableOn: 'pro',
  },
  apiAccessLeads: {
    title: 'Lead Intelligence API',
    description: 'Integrate lead discovery directly into your existing tools and workflows.',
    availableOn: 'starter',
  },
  aiFirstLines: {
    title: 'AI-Written First Lines',
    description: 'Let AI craft personalized opening lines that boost reply rates.',
    availableOn: 'pro',
  },
  multiChannelLogic: {
    title: 'Multi-Channel Sequences',
    description: 'Orchestrate outreach across email, LinkedIn, and calls in a single workflow.',
    availableOn: 'pro',
  },
  smartRouting: {
    title: 'Smart Meeting Routing',
    description: 'Automatically route meetings to the right rep based on lead score and territory.',
    availableOn: 'pro',
  },
  priorityBooking: {
    title: 'Priority Booking Rules',
    description: 'Give high-value prospects priority access to your calendar.',
    availableOn: 'pro',
  },
  automatedStageProgression: {
    title: 'Automated Pipeline Updates',
    description: 'Let deals move through stages automatically based on engagement signals.',
    availableOn: 'starter',
  },
  revenueForecasting: {
    title: 'Revenue Forecasting',
    description: 'Predict close dates and revenue with AI-powered insights.',
    availableOn: 'pro',
  },
  customPipelines: {
    title: 'Custom Pipelines',
    description: 'Create unlimited custom pipelines tailored to your sales process.',
    availableOn: 'pro',
  },
  liveCoaching: {
    title: 'Live Sales Coaching',
    description: 'Get real-time guidance during calls and meetings.',
    availableOn: 'pro',
  },
  customPlaybooks: {
    title: 'Custom Sales Playbooks',
    description: 'Build and deploy playbooks tailored to your team and market.',
    availableOn: 'pro',
  },
  advancedWorkflows: {
    title: 'Advanced Workflows',
    description: 'Build complex automation with conditional logic and multiple triggers.',
    availableOn: 'pro',
  },
  funnelAnalytics: {
    title: 'Funnel Analytics',
    description: 'See exactly where deals drop off and optimize your conversion rates.',
    availableOn: 'pro',
  },
  customReports: {
    title: 'Custom Reports',
    description: 'Build reports tailored to your business metrics and KPIs.',
    availableOn: 'pro',
  },
  dataExports: {
    title: 'Data Exports',
    description: 'Export your data for external analysis and reporting.',
    availableOn: 'pro',
  },
  higherLimits: {
    title: 'Higher Limits',
    description: 'Increase your capacity for leads, sequences, and automations.',
    availableOn: 'pro',
  },
  stateBasedSequences: {
    title: 'State-Based Sequences',
    description: 'Create different follow-up paths based on prospect behavior (opens, clicks, silence).',
    availableOn: 'pro',
  },
  replyAnalysis: {
    title: 'AI Reply Scoring',
    description: 'Automatically identify high-intent replies that deserve immediate attention.',
    availableOn: 'pro',
  },
  handoffAlerts: {
    title: 'Smart Handoff Alerts',
    description: 'Get notified when prospects show buying signals so you can jump in at the right moment.',
    availableOn: 'pro',
  },
  relevanceFilter: {
    title: 'Relevance Filter',
    description: 'Ensure only qualified leads enter sequences with role and title matching.',
    availableOn: 'pro',
  },
  webhookHandoffs: {
    title: 'Webhook Handoffs',
    description: 'Route handoff alerts to Slack, your CRM, or any tool via webhooks.',
    availableOn: 'pro',
  },
  customReplySignals: {
    title: 'Custom Reply Signals',
    description: 'Train AI to detect your unique buying signals and objection patterns.',
    availableOn: 'pro',
  },
  advancedRelevanceFilter: {
    title: 'Advanced Relevance Rules',
    description: 'Gate sequence enrollment with lead scores, custom fields, and buying intent signals.',
    availableOn: 'pro',
  },
  messageBlocksTeamSharing: {
    title: 'Team Message Blocks',
    description: 'Share approved content blocks across your entire team for consistent messaging.',
    availableOn: 'pro',
  },
  sequenceABTesting: {
    title: 'Sequence A/B Testing',
    description: 'Test different subject lines and CTAs to optimize your outreach performance.',
    availableOn: 'pro',
  },
  icpBuilder: {
    title: 'ICP Builder',
    description: 'Create Ideal Customer Profiles with match scoring to prioritize leads that fit your target market.',
    availableOn: 'starter',
  },
  icpLookalike: {
    title: 'ICP Lookalike Discovery',
    description: 'Find more prospects similar to your closed-won deals using ICP data.',
    availableOn: 'growth',
  },
  emailQualityChecker: {
    title: 'Email Quality Checker',
    description: 'Pre-send quality analysis with spam scoring, readability, CTA detection, and personalization depth.',
    availableOn: 'starter',
  },
  unifiedInbox: {
    title: 'Unified Reply Inbox',
    description: 'All prospect replies in one inbox with auto-classification and AI-drafted responses.',
    availableOn: 'growth',
  },
  deliverabilityDashboard: {
    title: 'Deliverability Dashboard',
    description: 'Monitor mailbox health, warmup progress, and DNS configuration to maximize inbox placement.',
    availableOn: 'growth',
  },
  sequenceBranching: {
    title: 'Sequence Branching',
    description: 'Split sequences into conditional paths based on opens and replies for smarter follow-ups.',
    availableOn: 'pro',
  },
  sequenceTemplates: {
    title: 'Sequence Templates',
    description: 'Launch sequences faster with pre-built templates like Signal Strike, Executive Thread, and The Challenger.',
    availableOn: 'starter',
  },
} as const;

export type UpgradeFeature = keyof typeof UPGRADE_MESSAGES;

export const getPlanFeatures = (plan: PlanType): PlanFeatures => {
  return PLAN_FEATURES[plan] || PLAN_FEATURES.free;
};

export const getNextPlan = (currentPlan: PlanType): PlanType | null => {
  if (currentPlan === 'free') return 'starter';
  if (currentPlan === 'starter') return 'growth';
  if (currentPlan === 'growth') return 'pro';
  if (currentPlan === 'pro') return 'agency';
  return null;
};

/** Cheapest first, dearest last. Agency is last because Pro is already unlimited. */
const PLAN_ORDER: PlanType[] = ['free', 'starter', 'growth', 'pro', 'agency'];

/**
 * The cheapest plan that actually raises a numeric limit above the one the
 * account has now.
 *
 * Both sequence upgrade prompts hardcoded `requiredPlan="pro"`, and
 * UpgradePrompt's own type was `'growth' | 'pro'` -- so a free account, whose
 * activeSequences is 0, could not be pointed at Starter, which is the plan
 * that actually unlocks it. A user hitting the limit was told to buy the
 * dearest plan when the cheapest one would have done, which is the kind of
 * wrong that costs a sale as easily as it costs a customer money.
 *
 * It asks whether the limit MOVES rather than walking one step up the ladder,
 * because two adjacent plans can share a cap: starter and growth are both
 * sequenceType 'basic', and naming a plan that changes nothing would be the
 * same mistake pointed the other way.
 */
export const cheapestPlanRaising = (
  currentPlan: PlanType,
  limit: 'activeSequences' | 'stepsPerSequence',
  /*
   * The table to read, so the skipping rule can be exercised against plans
   * that share a cap. Today every adjacent pair raises both limits, so a
   * one-step walk would pass every assertion made against the real table --
   * the rule would be untested until the day it mattered.
   */
  table: Record<string, Record<string, unknown>> = PLAN_FEATURES,
): PlanType | null => {
  const read = (plan: PlanType) => Number(table[plan]?.[limit] ?? 0);
  const current = read(currentPlan);
  if (current === -1) return null;
  const start = PLAN_ORDER.indexOf(currentPlan);
  for (const plan of PLAN_ORDER.slice(start < 0 ? 1 : start + 1)) {
    const value = read(plan);
    if (value === -1 || value > current) return plan;
  }
  return null;
};

export const PLAN_LABELS: Record<PlanType, string> = {
  free: 'Explore',
  starter: 'Starter',
  growth: 'Growth',
  pro: 'Pro',
  agency: 'Agency',
};

export const formatLimit = (limit: number): string => {
  if (limit === -1) return 'Unlimited';
  return limit.toLocaleString();
};

// ── AI SDR Agent tiers ───────────────────────────────────────────────────────
// Every plan now includes the AI SDR Agent. Plans differ in how many agents you
// can build, how much volume each can push, and what the agent is allowed to do.
export type AgentTierId = 'free' | 'starter' | 'growth' | 'pro' | 'elite';

export interface AgentTierSpec {
  id: AgentTierId;
  plan: PlanType;
  label: string;
  builds: number; // -1 = unlimited
  dailyReplies: number;
  dailyLeadSourcing: number; // -1 = unlimited
  minDelayMinutes: number;
  autoSend: boolean;
  can: string[];
}

export const AGENT_TIERS: Record<AgentTierId, AgentTierSpec> = {
  free: {
    id: 'free',
    plan: 'free',
    label: 'Starter Agent (Explore)',
    builds: 1,
    dailyReplies: 3,
    dailyLeadSourcing: 25,
    minDelayMinutes: 120,
    autoSend: false,
    can: [
      'Sources up to 25 ICP-matched leads/day',
      'Drafts first-touch emails for your approval',
      'Drafts up to 3 replies/day (you send)',
      'Deliverability check on every draft',
    ],
  },
  starter: {
    id: 'starter',
    plan: 'starter',
    label: 'Starter Agent',
    builds: 1,
    dailyReplies: 15,
    dailyLeadSourcing: 100,
    minDelayMinutes: 60,
    autoSend: true,
    can: [
      'Sources up to 100 ICP-matched leads/day',
      'Sends first-touch outreach from your Gmail',
      'Auto-replies to interested prospects (15/day)',
      'Deliverability check on every send',
    ],
  },
  growth: {
    id: 'growth',
    plan: 'growth',
    label: 'Growth Agent',
    builds: 3,
    dailyReplies: 50,
    dailyLeadSourcing: 300,
    minDelayMinutes: 30,
    autoSend: true,
    can: [
      '3 agent builds — assign each its own ICP, persona and campaign',
      'Sources up to 300 leads/day per account',
      'Full 4-touch playbook sequences',
      'Auto-replies (50/day) + objection handling',
    ],
  },
  pro: {
    id: 'pro',
    plan: 'pro',
    label: 'Pro Agent',
    builds: 5,
    dailyReplies: 150,
    dailyLeadSourcing: 750,
    minDelayMinutes: 10,
    autoSend: true,
    can: [
      '5 agent builds with per-agent roles and territories',
      'Sources up to 750 leads/day',
      'Objection handling + automatic meeting booking',
      'Auto-replies (150/day), 10-minute reply pace',
      'Buying-committee mapping & why-now research',
    ],
  },
  elite: {
    id: 'elite',
    plan: 'agency',
    label: 'Elite Agent',
    builds: -1,
    dailyReplies: 500,
    dailyLeadSourcing: -1,
    minDelayMinutes: 5,
    autoSend: true,
    can: [
      'Unlimited agent builds — one per client or market',
      'Unlimited daily lead sourcing',
      'Fully autonomous: source, send, object-handle, book',
      'Auto-replies (500/day), 5-minute reply pace',
      'Priority processing + white-label client reporting',
    ],
  },
};

export const getAgentTier = (plan: PlanType): AgentTierSpec => {
  const tier = (PLAN_FEATURES[plan]?.aiAgentTier ?? 'free') as AgentTierId;
  return AGENT_TIERS[tier] ?? AGENT_TIERS.free;
};
