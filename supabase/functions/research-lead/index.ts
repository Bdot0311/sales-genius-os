import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { ownerOf, resolveCaller } from "../_shared/internal-auth.ts";
import { createClient } from "npm:@supabase/supabase-js@^2.76.1";
import { isDemoMode, demoResponse } from "../_shared/demo-mode.ts";
import { rateLimit, rateLimitResponse } from "../_shared/rate-limit.ts";
import { AI_CREDITS_USER_MESSAGE, isAiCreditError, reportAiCreditsExhausted } from "../_shared/ai-credits.ts";
import { toSignalFacts, type SignalEventRow, SIGNAL_FRESHNESS_DAYS } from "../_shared/signal-facts.ts";
import { backfillSourceFilter, detectorsToBackfill } from "../_shared/signal-backfill.ts";
import { coldiqConfigured, coldiqFetchPages } from "../_shared/coldiq.ts";
import { externalResearchSearch } from "../_shared/external-research.ts";
import { gatherLeadResearch } from "../_shared/research-gather.ts";
import { parallelConfigured } from "../_shared/parallel.ts";
import { contextDevConfigured } from "../_shared/context-dev.ts";
import { evaluateStoredSnapshots, sealSnapshot, type StoredSnapshot } from "../_shared/evidence-contract.ts";
import { fetchPinnedPage, type PageFetch } from "../_shared/pinned-fetch.ts";
import { annotateProviderStatuses, receiptFromProviders, researchAction, researchReservation, researchStep, type RetrievalReceipt } from "../_shared/research-orchestration.ts";
import {
  companyProfileQueries,
  leadResearchQueries,
  parallelPromptBlock,
  type ParallelResult,
} from "../_shared/parallel.ts";
import {
  briefToPromptBlock,
  isResearchFresh,
  normalizeOccurred,
  resolveLeadDomain,
  scoreResearchQuality,
  type LeadResearchBrief,
  researchInputs,
  UNQUOTABLE_SOURCE_HOSTS,
} from "../_shared/lead-research.ts";
import { AI_SMART, aiFetch } from "../_shared/ai-provider.ts";
import { diffBriefs } from "../_shared/brief-diff.ts";
import { claimSupportedByCorpus, sourceWasFetched } from "../_shared/research-citation.ts";
import {
  YOUTUBE_SIGNAL_SOURCE,
  YOUTUBE_SIGNAL_TYPE,
  channelIdFromHtml,
  channelIdFromUrl,
  feedUrlForChannel,
  newestWithinWindow,
  parseChannelFeed,
  youtubeChannelLinkFrom,
  youtubeSignalKey,
} from "../_shared/youtube-signal.ts";
import {
  FALLBACK_PATHS,
  isSitemapIndex,
  lastmodNote,
  parseSitemap,
  rankPages,
  sitemapsFromRobots,
  type DiscoveredPage,
  type SitemapEntry,
} from "../_shared/site-discovery.ts";


const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-api-key",
};

// The guessed paths are now the floor, not the plan — see _shared/site-discovery.ts.
const CANDIDATE_PATHS = FALLBACK_PATHS;
const MAX_PAGES = 8; // homepage + up to 7 discovered
const FETCH_TIMEOUT_MS = 9_000;
const MAX_TEXT_CHARS = 14_000;
const BROWSER_UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/122.0 Safari/537.36";


/**
 * The lead's own YouTube channel, as a dated signal.
 *
 * Here rather than in a detect-*-signals function of its own because this is
 * three fetches and a parse, and because the input it needs -- the HTML of
 * the lead's own site -- has already been fetched by the time this runs. A
 * separate function would re-fetch the site to learn something this one is
 * holding.
 *
 * Free: the uploads feed is public Atom with no key and no quota, so this
 * costs nothing per lead and never touches the paid waterfall.
 *
 * Never throws. It runs inside research, which must finish and return a brief
 * whatever YouTube does; a channel that 404s or a feed that times out simply
 * adds no signal.
 */
async function detectYoutubeSignal(opts: {
  supabase: { from: (t: string) => any };
  userId: string;
  leadId: string;
  ownedHost: string;
  pages: { finalUrl: string; html?: string | null }[];
  windowDays: number;
}): Promise<void> {
  const get = async (url: string, timeoutMs: number): Promise<string | null> => {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(url, {
        headers: { "User-Agent": BROWSER_UA, Accept: "text/html,application/xml" },
        signal: ctrl.signal,
      });
      return r.ok ? await r.text() : null;
    } catch {
      return null;
    } finally {
      clearTimeout(t);
    }
  };

  try {
    // Only the company's own pages. A channel linked from a third-party page
    // in the corpus is somebody else's.
    const own = opts.pages.filter((page) => {
      if (!page.html) return false;
      if (!opts.ownedHost) return true;
      try {
        return new URL(page.finalUrl).hostname.replace(/^www\./, "").endsWith(opts.ownedHost);
      } catch {
        return false;
      }
    });

    let link: string | null = null;
    for (const page of own) {
      link = youtubeChannelLinkFrom(page.html ?? "");
      if (link) break;
    }
    if (!link) return;

    const channelId = channelIdFromUrl(link) ?? channelIdFromHtml((await get(link, 6_000)) ?? "");
    if (!channelId) return;

    const feed = await get(feedUrlForChannel(channelId), 6_000);
    if (!feed) return;
    const newest = newestWithinWindow(parseChannelFeed(feed), opts.windowDays);
    if (!newest) return;

    const signalKey = youtubeSignalKey(channelId, newest.videoId);
    const { data: existing } = await opts.supabase
      .from("signal_events").select("metadata")
      .eq("lead_id", opts.leadId).eq("user_id", opts.userId)
      .eq("source", YOUTUBE_SIGNAL_SOURCE).limit(50);
    if ((existing ?? []).some((e: { metadata?: { signal_key?: string } }) => e?.metadata?.signal_key === signalKey)) {
      return;
    }

    // Softer than a GTM hire, which is intent. A recent upload says they are
    // active and gives the writer something dated and specific to open on,
    // and the fresher it is the better that opening works.
    const ageDays = (Date.now() - Date.parse(newest.publishedAt)) / 86_400_000;
    const weight = ageDays <= 14 ? 14 : 8;

    const { error } = await opts.supabase.from("signal_events").insert({
      lead_id: opts.leadId,
      user_id: opts.userId,
      signal_type: YOUTUBE_SIGNAL_TYPE,
      weight,
      occurred_at: newest.publishedAt,
      source: YOUTUBE_SIGNAL_SOURCE,
      metadata: {
        signal_key: signalKey,
        channel_id: channelId,
        channel_url: `https://www.youtube.com/channel/${channelId}`,
        video_id: newest.videoId,
        title: newest.title,
        url: newest.url,
      },
    });
    if (error) console.warn(`[research-lead] youtube signal not written: ${error.message}`);
  } catch (e) {
    console.error("[research-lead] youtube signal skipped:", e instanceof Error ? e.message : e);
  }
}

const LEAD_SELECT =
  "id, user_id, company_name, contact_name, contact_email, company_website, job_title, department, seniority, industry, company_size, employee_count, technologies, company_description, notes, signals, signal_type, intent_reasons, recommended_angle, linkedin_url, company_linkedin, research_brief, research_sources, research_confidence, researched_at, research_inputs, updated_at, enriched_at, icp_score, intent_score, intent_label, tier, score_reason";

function extractText(html: string): { text: string; meta: string } {
  const metaBits: string[] = [];
  const title = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1];
  if (title) metaBits.push(`Title: ${title.trim()}`);
  const metaRe =
    /<meta[^>]+(?:name|property)=["'](description|og:title|og:description|og:site_name)["'][^>]*>/gi;
  let m: RegExpExecArray | null;
  while ((m = metaRe.exec(html)) !== null) {
    const content = m[0].match(/content=["']([^"']*)["']/i)?.[1];
    if (content) metaBits.push(`${m[1]}: ${content.trim()}`);
  }

  const body = html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&#\d+;/g, " ")
    .replace(/\s+/g, " ")
    .trim();

  return { text: body, meta: metaBits.join("\n") };
}

/** Firecrawl returns Markdown. Keep the words, drop the link, image and escape syntax. */
function markdownToText(md: string): string {
  return md
    .replace(/!\[[^\]]*\]\([^)]*\)/g, " ")
    .replace(/\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/\\([\\`*_{}\[\]()#+\-.!|~>])/g, "$1")
    .replace(/\\/g, " ")
    // A heading has no full stop; without one it fuses into the next sentence.
    .replace(/^\s{0,3}#{1,6}\s+(.*?)\s*$/gm, (_m, h: string) => (/[.!?:]$/.test(h) ? h : `${h}.`))
    .replace(/(\*\*|__)(.*?)\1/g, "$2")
    .replace(/^\s*[-*+]\s+/gm, "")
    .replace(/\|/g, " ")
    .replace(/[ \t]+\n/g, "\n")
    // Button labels and nav items end without punctuation too; end each line
    // so short fragments stay separate (and are later dropped as too short).
    .replace(/([^.!?:\s])[ \t]*$/gm, "$1.");
}

/** How many sitemap documents one research run will pull. */
const MAX_SITEMAPS = 3;
/** Timeout for robots.txt and sitemaps, which are small static files. */
const META_TIMEOUT_MS = 4_000;
/** Entries taken from any one sitemap; large sites list tens of thousands. */
const MAX_SITEMAP_ENTRIES = 2_000;

/**
 * Fetch a non-HTML document — robots.txt, a sitemap.
 *
 * fetchPage refuses anything whose content-type is not HTML, which is correct
 * for pages and wrong for these: sitemaps are served as application/xml and
 * robots.txt as text/plain, so routing them through fetchPage returned null
 * every time.
 */
async function fetchText(url: string): Promise<string | null> {
  // Same pinned dial as HTML pages. An HTML shell is not a sitemap.
  const page = await fetchPinnedPage(url, {
    timeoutMs: META_TIMEOUT_MS,
    headers: { "User-Agent": BROWSER_UA, Accept: "text/plain, application/xml, text/xml, */*" },
    accept: "text",
  });
  return page.ok ? page.html : null;
}

function fetchPage(url: string): Promise<PageFetch> {
  return fetchPinnedPage(url, {
    timeoutMs: FETCH_TIMEOUT_MS,
    headers: { "User-Agent": BROWSER_UA, Accept: "text/html" },
  });
}

const SYSTEM_PROMPT = `You are a B2B sales researcher. You read a prospect company's own website and produce a research brief a rep can use to write a genuinely personalized cold email.

ABSOLUTE RULES:
- Every observation must be traceable to the supplied website text. Never infer, never speculate, never invent.
- Never invent funding rounds, launches, hires, customer names, revenue, headcount, percentages, or metrics.
- If the site text is too thin to support concrete observations, return an empty observations array and confidence "low". An empty brief is correct; a plausible-sounding invented brief is a failure.
- Observations must be specific enough that they could not plausibly apply to a different company.
- DATE EVERY OBSERVATION YOU CAN. "occurred" is the date the PAGE states for that fact — a press-release date, "November 2025", a changelog entry, a copyright year on a dated announcement. Use "YYYY-MM-DD", "YYYY-MM" or "YYYY".
- If the page gives no date for a fact, fall back to that page's own last-changed date when one is supplied in a PAGE CHANGE DATES block, and only for a fact you read on that exact page. Otherwise "occurred" MUST be "". Never estimate one, never use today's date, never infer a date from context. A website is a standing document: an acquisition announced last November still sits on the About page today, and a rep who reads it as news writes an email the prospect knows is wrong.
- A page's last-changed date bounds how recent the fact can be, it does not prove the fact is that new. Use it as the date; never write "they announced this last week" on the strength of it alone.
- An EXTERNAL WEB RESEARCH block, when present, holds excerpts from independent sources with their URLs and publish dates. Treat it as read material exactly like the website text: an observation from it must cite that source URL, and may carry that source's publish date as "occurred". It is usually the only genuinely dated material available, so prefer it for hooks that trade on timing. Still never state anything the excerpts do not say.
- OPEN ROLES ARE THE STRONGEST MATERIAL ON A COMPANY'S OWN SITE. If a careers or jobs page was read, name the actual roles they are hiring for. What a company is staffing for says what it is building before any marketing page does, it is specific enough that no other company shares it, and job listings are dated. Treat a list of open roles as an observation, not as background.

Return ONLY a valid JSON object (no prose, no code fences) with exactly these fields:
{
  "what_they_do": string,        // one plain-language sentence
  "who_they_sell_to": string,    // their customer, one short phrase or sentence; "" if unclear
  "observations": [ { "fact": string, "source": string, "occurred": string } ],  // 3-5 max, fact under 25 words, source = the page URL it came from
  "hooks": [ string ],           // 2-3 max personalization angles, each tied to one observation
  "avoid": [ string ],           // claims a rep should NOT make because the site does not support them
  "confidence": "high" | "medium" | "low"
}`;

interface ModelResult {
  brief: LeadResearchBrief;
}

async function generateBrief(
  siteText: string,
  leadContext: string,
  apiKey: string,
): Promise<ModelResult> {
  const response = await aiFetch("research-lead", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: AI_SMART,
      temperature: 0.1,
      messages: [
        { role: "system", content: SYSTEM_PROMPT },
        {
          role: "user",
          content: `Prospect we are researching:\n${leadContext}\n\nTheir website content:\n\n${siteText}`,
        },
      ],
    }),
  });

  if (!response.ok) {
    if (response.status === 429) throw new Error("rate_limit");
    const errorText = await response.text().catch(() => "");
    console.error("[research-lead] AI gateway error:", response.status, errorText);
    if (isAiCreditError(response.status, errorText)) {
      await reportAiCreditsExhausted({
        fn: "research-lead",
        model: AI_SMART,
        status: response.status,
        detail: errorText,
      });
      throw new Error("ai_credits");
    }
    throw new Error("ai_failed");
  }

  const data = await response.json();
  const content: string = data.choices?.[0]?.message?.content || "";
  let jsonStr = content;
  const fenced = content.match(/```(?:json)?\s*([\s\S]*?)```/);
  if (fenced) jsonStr = fenced[1].trim();
  const raw = JSON.parse(jsonStr) as Record<string, unknown>;

  const str = (v: unknown, max = 400): string =>
    typeof v === "string" ? v.trim().slice(0, max) : "";
  const strArray = (v: unknown, max = 4): string[] =>
    Array.isArray(v)
      ? v.filter((x) => typeof x === "string" && x.trim()).map((x) => (x as string).trim().slice(0, 240)).slice(0, max)
      : [];

  const observations = Array.isArray(raw.observations)
    ? (raw.observations as Record<string, unknown>[])
        .filter((o) => o && typeof o.fact === "string" && (o.fact as string).trim())
        .map((o) => ({
          fact: str(o.fact, 240),
          source: str(o.source, 300),
          // Normalized here rather than trusted: a date the model invented in
          // an unreadable shape becomes "" (undated, handled conservatively)
          // instead of a wrong date, which is not recoverable downstream.
          occurred: normalizeOccurred(o.occurred),
        }))
        .slice(0, 5)
    : [];

  const confidenceRaw = str(raw.confidence, 10).toLowerCase();
  const confidence: LeadResearchBrief["confidence"] =
    confidenceRaw === "high" || confidenceRaw === "medium" ? confidenceRaw : "low";

  return {
    brief: {
      what_they_do: str(raw.what_they_do, 400),
      who_they_sell_to: str(raw.who_they_sell_to, 300),
      observations,
      hooks: strArray(raw.hooks, 3),
      avoid: strArray(raw.avoid, 4),
      confidence: observations.length === 0 ? "low" : confidence,
    },
  };
}

/**
 * A second pass inside the ten-minute window used to answer with no brief.
 * The chat then counted the same 12 as "0 researched". If the first pass
 * stored a brief, hand that back. A lead with no brief still says it was held.
 */
function heldResearch(
  lead: Record<string, unknown>,
  headers: Record<string, string>,
  /*
   * True while another pass holds the claim and has not finished.
   *
   * begin_research_run reserves a lead for ten minutes, and the agent queues a
   * research job and a draft job for the same lead -- the draft researches on
   * its own way through generate-email. Whichever arrives second is refused
   * the claim, and with no brief stored yet it answered with the sentence
   * below, which the worker's transient pattern does not match, so the job
   * failed permanently on its first attempt. Fifteen of fifty-one research
   * jobs failed that way in one run: not a research failure at all, two
   * passes over the same lead.
   *
   * The reserving row carries {"status":"started"} until the run that owns it
   * writes its receipt, which is how the two cases are told apart. In flight
   * means try again; settled with nothing means the research really did come
   * back empty.
   */
  inFlight = false,
): Response {
  const cachedBrief = lead.research_brief as LeadResearchBrief | null;
  if (cachedBrief && typeof cachedBrief === "object") {
    const cachedSources = (lead.research_sources as string[]) || [];
    const quality = scoreResearchQuality(cachedBrief, cachedSources);
    return new Response(JSON.stringify({
      brief: { ...cachedBrief, quality },
      sources: cachedSources,
      confidence: lead.research_confidence,
      quality,
      researched_at: lead.researched_at,
      cached: true,
      research_status: "held",
    }), { headers: { ...headers, "Content-Type": "application/json" } });
  }
  if (inFlight) {
    return new Response(JSON.stringify({
      error: "Research for this company is already running in another pass. Temporarily unavailable, try again shortly.",
      error_code: "research_in_flight",
      research_status: "held",
      cached: true,
    }), { headers: { ...headers, "Content-Type": "application/json" } });
  }
  return new Response(JSON.stringify({
    error: "Research for this company already ran recently and did not produce a new approved sentence.",
    error_code: "research_required",
    research_status: "held",
    cached: true,
  }), { headers: { ...headers, "Content-Type": "application/json" } });
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader && !req.headers.get('X-API-Key')) {
      return new Response(JSON.stringify({ error: "Authorization required" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL")!,
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    );
    /*
     * The batch worker holds the service role and is not a user. See
     * resolveCaller: one implementation, shared, so the copy that drifts
     * cannot exist.
     */
    const caller = await resolveCaller(req);
    if (!caller.ok) return caller.response;

    const body = await req.json().catch(() => ({} as Record<string, unknown>));
    const leadId = typeof body.leadId === "string" ? body.leadId : "";
    const force = body.force === true;

    // An internal caller says which lead; the database says whose it is.
    const userId = caller.internal
      ? await ownerOf(supabase, "leads", leadId, caller)
      : caller.userId;
    if (!userId) {
      return new Response(JSON.stringify({ error: "Lead not found or unauthorized" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    // Demo mode: simulate instead of hitting providers or spending credits
    if (await isDemoMode(supabase, userId)) {
      return demoResponse({ message: 'Research simulated in demo mode — no credits spent.' }, corsHeaders);
    }
    if (!leadId) {
      return new Response(JSON.stringify({ error: "leadId is required", error_code: "bad_request" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const { data: lead, error: leadError } = await supabase
      .from("leads")
      .select(LEAD_SELECT)
      .eq("id", leadId)
      .maybeSingle();
    if (leadError || !lead || lead.user_id !== userId) {
      return new Response(JSON.stringify({ error: "Lead not found or unauthorized" }), {
        status: 403,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const ownedHost = (resolveLeadDomain(lead as Record<string, unknown>) ?? "").replace(/^www\./, "");
    const { data: latestRun } = await supabase
      .from("research_runs")
      .select("attempted_at, receipt")
      .eq("user_id", userId)
      .eq("lead_id", leadId)
      .order("attempted_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    const priorReceipt = (latestRun?.receipt ?? null) as RetrievalReceipt | null;
    if (priorReceipt && latestRun?.attempted_at) priorReceipt.attemptedAt = String(latestRun.attempted_at);
    const { data: existingSnaps } = await supabase
      .from("research_snapshots")
      .select("payload")
      .eq("user_id", userId)
      .eq("lead_id", leadId);
    const existingPayloads = (existingSnaps ?? []).map((row: { payload?: unknown }) => row.payload).filter(Boolean);
    const existingFacts = evaluateStoredSnapshots({
      userId,
      leadId,
      company: String(lead.company_name ?? ""),
      websiteHost: ownedHost || null,
      now: new Date().toISOString(),
      stored: existingPayloads,
    });
    const step = researchStep({
      hasTrustedFacts: existingFacts.status === "ready",
      receipt: priorReceipt,
      now: new Date().toISOString(),
      force,
    });
    const action = researchAction({
      step,
      force,
      fresh: isResearchFresh(lead as Record<string, unknown>),
    });
    // Only a run that has not written its receipt is still working.
    const priorInFlight = (latestRun?.receipt as { status?: unknown } | null)?.status === "started";
    if (action === "hold") {
      return heldResearch(lead as Record<string, unknown>, corsHeaders, priorInFlight);
    }
    let researchRunId: string | null = null;
    if (action === "fetch") {
      const { data: reserved, error: reserveError } = await supabase.rpc("begin_research_run", {
        p_user_id: userId,
        p_lead_id: leadId,
        p_force: force,
      });
      if (reserveError) {
        console.error(`[research-lead] begin_research_run failed: ${reserveError.message}`);
      }
      const reservation = researchReservation(reserved, reserveError?.message ?? null, force);
      researchRunId = reservation.runId;
      if (reservation.hold) {
        /*
         * latestRun was read before begin_research_run reserved the lead.
         * The worker runs a research job and a draft job for the same lead
         * concurrently, so both passes can take that read before either
         * reserve lands. The pass refused here still holds that stale row.
         * The reserve writes the winning row with {"status":"started"};
         * read the newest research_runs row now and decide in-flight from it.
         */
        const { data: heldRun } = await supabase
          .from("research_runs")
          .select("attempted_at, receipt")
          .eq("user_id", userId)
          .eq("lead_id", leadId)
          .order("attempted_at", { ascending: false })
          .limit(1)
          .maybeSingle();
        const heldInFlight = (heldRun?.receipt as { status?: unknown } | null)?.status === "started";
        return heldResearch(lead as Record<string, unknown>, corsHeaders, heldInFlight);
      }
    }
    // Fresh brief already stored — hand it back without spending a scrape.
    if (action === "cache") {
      const cachedBrief = lead.research_brief as LeadResearchBrief;
      const cachedSources = (lead.research_sources as string[]) || [];
      const quality = scoreResearchQuality(cachedBrief, cachedSources);
      return new Response(
        JSON.stringify({
          brief: { ...cachedBrief, quality },
          sources: cachedSources,
          confidence: lead.research_confidence,
          quality,
          researched_at: lead.researched_at,
          cached: true,
        }),
        { headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }


    // Scraping + a model call is expensive: cap per user per day.
    const rl = await rateLimit(`research-lead:${userId}`, 300, 86_400);
    if (!rl.allowed) return rateLimitResponse(rl.retryAfter, corsHeaders);

    const host = resolveLeadDomain(lead as Record<string, unknown>);
    const companyName = String(lead.company_name ?? "").trim();
    // No website does not cancel outside research. Parallel and Context can
    // still search by company name. Only a lead with neither is a dead end.
    if (!host && !companyName) {
      return new Response(
        JSON.stringify({
          error: "No company website on this lead, so there's nothing to research. Add a website or enrich the lead first.",
          error_code: "no_domain",
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }
    const origin = host ? `https://${host}` : "";

    const LOVABLE_API_KEY = Deno.env.get("LOVABLE_API_KEY");
    if (!LOVABLE_API_KEY) {
      console.error("[research-lead] LOVABLE_API_KEY not configured");
      return new Response(
        JSON.stringify({ error: "Research is temporarily unavailable.", error_code: "not_configured" }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const pages: (PageFetch & { via?: "firecrawl" | "site" })[] = [];

    // ─── Which other pages to read ───────────────────────────────────────────
    //
    // Ask the site rather than guessing at it. robots.txt names the sitemap,
    // the sitemap names every page and — the part that matters — when each one
    // last changed. That lastmod is the only machine-readable date most
    // marketing sites publish, and without it nearly every observation came
    // back undated, which the writer is required to treat as "do not imply
    // this is recent". Accurate research the copy was forbidden to use.
    let discovered: DiscoveredPage[] = [];
    try {
      if (host) {
      const robots = await fetchText(`${origin}/robots.txt`);
      const sitemapUrls = robots ? sitemapsFromRobots(robots, origin) : [];
      // The two conventional locations, for a site whose robots.txt says nothing.
      for (const guess of [`${origin}/sitemap.xml`, `${origin}/sitemap_index.xml`]) {
        if (!sitemapUrls.includes(guess)) sitemapUrls.push(guess);
      }

      const entries: SitemapEntry[] = [];
      let fetched = 0;
      for (const sitemapUrl of sitemapUrls) {
        if (fetched >= MAX_SITEMAPS || entries.length >= MAX_SITEMAP_ENTRIES) break;
        const xml = await fetchText(sitemapUrl);
        if (!xml) continue;
        fetched++;
        const parsed = parseSitemap(xml);
        if (isSitemapIndex(xml)) {
          // An index lists further sitemaps. Take the few most recently
          // changed — a large site has dozens and the old ones are archives.
          const children = parsed
            .slice()
            .sort((a, b) => (Date.parse(b.lastmod) || 0) - (Date.parse(a.lastmod) || 0))
            .slice(0, 2);
          for (const child of children) {
            if (fetched >= MAX_SITEMAPS) break;
            const childXml = await fetchText(child.url);
            if (!childXml) continue;
            fetched++;
            entries.push(...parseSitemap(childXml).slice(0, MAX_SITEMAP_ENTRIES));
          }
        } else {
          entries.push(...parsed.slice(0, MAX_SITEMAP_ENTRIES));
        }
      }
      discovered = rankPages(entries, origin, MAX_PAGES - 1);
      if (discovered.length) {
        console.log(
          `[research-lead] ${host}: sitemap gave ${entries.length} urls -> reading ${
            discovered.map((p) => p.reason).join(", ")
          }`,
        );
      }
      }
    } catch (err) {
      console.warn("[research-lead] sitemap discovery failed:", err instanceof Error ? err.message : err);
    }

    const readWithDates: DiscoveredPage[] = [];
    const extraUrls = !host
      ? []
      : discovered.length
      ? discovered.slice(0, MAX_PAGES - 1).map((page) => page.url)
      : CANDIDATE_PATHS.slice(0, MAX_PAGES - 1).map((path) => `${origin}${path}`);
    // Firecrawl reads the company site first. Parallel and Context then run
    // even when that read succeeds, and even when the lead has no website.
    // A missing Firecrawl key does not become a direct fetch labeled as Firecrawl.
    const gathered = await gatherLeadResearch({
      websiteUrls: host ? [origin, ...extraUrls] : [],
      directFetch: async (url: string) => {
        const f = await fetchPage(url);
        return { ok: Boolean(f.ok && f.html), status: f.status, finalUrl: f.finalUrl, html: f.html ?? "" };
      },
      search: {
        objective:
          `Recent, dated developments at the company ${companyName || host}${host ? ` (website ${host})` : ""}: funding, ` +
          `acquisitions, product launches, partnerships, leadership hires, expansion or hiring pushes. ` +
          `Used to open a relevant cold email, so timing and a citable source matter more than background.`,
        queries: leadResearchQueries(companyName, host ?? ""),
        // Context.dev answers what the company IS; Parallel answers what it did.
        contextQueries: companyProfileQueries(companyName, host ?? ""),
        maxResults: 8,
        timeoutMs: 20_000,
        /*
         * The lead's own site is excluded because it is read directly and in
         * full. The rest are hosts whose pages can never be quoted back at a
         * prospect -- lead databases and social profiles -- so a result slot
         * spent on one is a slot not spent on real coverage.
         */
        excludeDomains: [
          ...(host ? [host.replace(/^www\./, "")] : []),
          ...UNQUOTABLE_SOURCE_HOSTS,
        ],
      },
    });
    for (const site of gathered.sitePages) {
      pages.push({
        requestedUrl: site.requestedUrl,
        finalUrl: site.finalUrl,
        status: site.status,
        html: site.text,
        ok: true,
        cacheState: "unknown",
        via: site.via,
      });
      const dated = discovered.find((page) => page.url === site.requestedUrl);
      if (dated) readWithDates.push(dated);
    }
    const outsideError = gathered.providers.parallel.error && gathered.providers.context_dev.error
      ? (gathered.providers.parallel.error === "not_configured" && gathered.providers.context_dev.error === "not_configured"
        ? "not_configured"
        : gathered.providers.parallel.error)
      : null;
    const web = { results: gathered.outside, providers: gathered.providers, error: outsideError };

    let bodyText = "";
    const metaParts: string[] = [];
    const chunks: string[] = [];
    for (const page of pages) {
      const { text, meta } = extractText(page.html ?? "");
      if (meta) metaParts.push(`${page.finalUrl}\n${meta}`);
      bodyText += ` ${text}`;
      chunks.push(`--- PAGE: ${page.finalUrl} ---\n${text.slice(0, 4_000)}`);
    }
    bodyText = bodyText.replace(/\s+/g, " ").trim();

    // ─── Rescue a page our own scraper could not read ────────────────────────
    //
    // We fetch the HTML and strip <script> tags. That works for a
    // server-rendered site and returns almost nothing for a single-page app:
    // the served HTML is an empty root div plus bundles. Most modern startup
    // marketing sites are SPAs, which is why grounding sat near one lead in
    // five — the research was not weak, it never had any text to work from.
    //
    // This runs BEFORE siteText is assembled, because the emptiest SPAs would
    // otherwise hit the empty_content return below and never be rescued at all.
    // Only fires when the direct read came back thin, so a site we could
    // already read never costs a credit.
    if (bodyText.length < 400 && coldiqConfigured()) {
      const { text: rescued, error: fetchErr } = await coldiqFetchPages(pages.map((p) => p.finalUrl));
      if (fetchErr) {
        console.log('[research-lead] web fetch rescue unavailable:', fetchErr);
      } else if (rescued.length > bodyText.length) {
        console.log(`[research-lead] rescued ${rescued.length} chars from a page we could not read`);
        bodyText = rescued.replace(/\s+/g, " ").trim();
        chunks.push(`--- EXTRACTED TEXT ---\n${bodyText.slice(0, 8_000)}`);
      }
    }

    // The sitemap's own change dates, handed over as a labelled block. This is
    // what lets an observation carry an `occurred` when the page copy states no
    // date — which is most pages.
    const dateBlock = lastmodNote(readWithDates);
    const webBlock = parallelPromptBlock(web.results);
    if (web.results.length) {
      console.log(`[research-lead] ${host}: ${web.results.length} external web sources`);
    }
    let siteText = `${dateBlock ? `${dateBlock}\n\n` : ""}${webBlock ? `${webBlock}\n\n` : ""}${metaParts.join("\n\n")}\n\n${chunks.join("\n\n")}`.trim();
    if (siteText.length > MAX_TEXT_CHARS) siteText = siteText.slice(0, MAX_TEXT_CHARS);
    if (!siteText) {
      const error = host
        ? `We couldn't read enough from ${host} to research it.`
        : "No company website on this lead, and outside research didn't return a page we could use. Add a website or enrich the lead first.";
      return new Response(
        JSON.stringify({
          error,
          error_code: host ? "empty_content" : "no_domain",
        }),
        { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
      );
    }

    const thinSite = bodyText.length < 400;

    const leadContextLines = [
      `- Company: ${lead.company_name || host}`,
      `- Website: ${origin}`,
    ];
    if (lead.contact_name) leadContextLines.push(`- Contact: ${lead.contact_name}`);
    if (lead.job_title) leadContextLines.push(`- Role: ${lead.job_title}`);
    if (lead.industry) leadContextLines.push(`- Industry: ${lead.industry}`);
    if (lead.company_size) leadContextLines.push(`- Company size: ${lead.company_size}`);
    if (Array.isArray(lead.technologies) && lead.technologies.length) {
      leadContextLines.push(`- Known tech: ${lead.technologies.slice(0, 8).join(", ")}`);
    }
    if (Array.isArray(lead.signals) && lead.signals.length) {
      leadContextLines.push(`- Known signals: ${lead.signals.slice(0, 6).join(", ")}`);
    }
    if (lead.recommended_angle) leadContextLines.push(`- Suggested angle: ${lead.recommended_angle}`);

    // The scores are the research brief's brief. Intent says whether something
    // has actually happened at this account — a tech-stack change, a raise, a
    // hiring burst — and fit says how close they are to who the user sells to.
    // Researching without them produced the same generic brief for a lead with
    // a fresh competitor churn as for one with nothing on record.
    if (lead.icp_score != null) {
      leadContextLines.push(`- ICP fit: ${lead.icp_score}/100${lead.tier ? ` (tier ${lead.tier})` : ""}`);
    }
    if (lead.intent_score != null) {
      leadContextLines.push(
        `- Buying intent: ${lead.intent_score}/100${lead.intent_label ? ` (${lead.intent_label})` : ""}` +
        ` — lead the brief with what drove this if it is high, and say plainly that nothing has fired if it is low`,
      );
    }
    if (lead.score_reason) leadContextLines.push(`- Why it scored that way: ${lead.score_reason}`);

    // ─── Detected events: the half of the research a website cannot supply ────
    //
    // The detectors already found what actually earns a reply — a Form D filed
    // last month, a Head of Growth posted three weeks ago, Segment added to the
    // stack — with a date and a citable source. Until now that drove the intent
    // score and stopped there, while the copy was researched from marketing
    // pages that say the same thing to every visitor and carry no timing.
    //
    // A lead that was never enriched has never been through the detectors, so
    // research runs the news (PredictLeads), tech-stack (Bloomberry) and
    // hiring (public ATS boards) checks itself when nothing from one of them
    // is on record. They cache per domain and never throw into this path; a
    // slow or failed check just adds nothing.
    if (!caller.internal) {
      // Each detector is judged on the source prefix it writes. The decision
      // itself is in _shared/signal-backfill.ts, where it can be tested by
      // behaviour rather than by grepping this file.
      const { data: existing } = await supabase
        .from("signal_events").select("source")
        .eq("lead_id", leadId).eq("user_id", userId)
        .or(backfillSourceFilter()).limit(200);
      const missing = detectorsToBackfill(
        (existing ?? []).map((r: { source: string | null }) => r.source),
      );
      if (missing.length) {
        const base = Deno.env.get("SUPABASE_URL")!;
        const anon = Deno.env.get("SUPABASE_ANON_KEY") ?? "";
        await Promise.allSettled(missing.map(async ({ fn }) => {
          const ctrl = new AbortController();
          const t = setTimeout(() => ctrl.abort(), 12_000);
          try {
            const r = await fetch(`${base}/functions/v1/${fn}`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: authHeader ?? "", apikey: anon },
              body: JSON.stringify({ leadId }),
              signal: ctrl.signal,
            });
            await r.text();
          } catch (e) {
            console.error(`[research-lead] ${fn} skipped:`, e instanceof Error ? e.message : e);
          } finally {
            clearTimeout(t);
          }
        }));
      }
    }
    // Before the read below, so a channel found on this run reaches this
    // run's brief rather than the next one's.
    await detectYoutubeSignal({
      supabase,
      userId,
      leadId,
      ownedHost,
      pages,
      windowDays: SIGNAL_FRESHNESS_DAYS,
    });

    const { data: signalRows } = await supabase
      .from("signal_events")
      .select("signal_type, occurred_at, source, metadata")
      .eq("lead_id", leadId)
      .eq("user_id", userId)
      .order("occurred_at", { ascending: false })
      .limit(25);

    const signalFacts = toSignalFacts((signalRows ?? []) as SignalEventRow[]);
    if (signalFacts.length) {
      leadContextLines.push(
        "- VERIFIED EVENTS at this account (dated, sourced — these are the strongest opener material available, stronger than anything on their website):",
        ...signalFacts.map((f) => `    • ${f.fact}  [${f.source}]`),
        "  Build at least one hook on one of these. They are what makes the email timely rather than merely accurate.",
      );
    }

    let result: ModelResult;
    try {
      result = await generateBrief(siteText, leadContextLines.join("\n"), LOVABLE_API_KEY);
    } catch (e) {
      const msg = e instanceof Error ? e.message : "";
      if (msg === "rate_limit") {
        return new Response(
          JSON.stringify({ error: "Too many requests right now. Try again in a moment.", error_code: "rate_limit" }),
          { status: 429, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      if (msg === "ai_credits") {
        return new Response(
          JSON.stringify({ error: AI_CREDITS_USER_MESSAGE, error_code: "ai_credits" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
      console.warn("[research-lead] first generation failed, retrying:", msg);
      try {
        result = await generateBrief(siteText, leadContextLines.join("\n"), LOVABLE_API_KEY);
      } catch (e2) {
        console.error("[research-lead] failed after retry:", e2 instanceof Error ? e2.message : e2);
        return new Response(
          JSON.stringify({ error: "We couldn't build a research brief from that site.", error_code: "generation_failed" }),
          { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
        );
      }
    }

    // External sources are citable material like any page we read, so they
    // count toward the brief's sources and its completeness score.
    const sources = [...pages.map((p) => p.finalUrl), ...web.results.map((r) => r.url)];

    /*
     * Say when the outside half of the research did not run.
     *
     * Without PARALLEL_API_KEY, parallelConfigured() is false, web.results is
     * empty, and everything downstream still succeeds: a brief is written, it
     * is saved, and every source on it is a page off the prospect's own site.
     * That is indistinguishable, from the outside, from a lead the web simply
     * has nothing on — which is how a search ran with every source link opening
     * the lead's own website and nothing said why.
     *
     * The company's own pages say the same thing to every visitor and almost
     * never carry a date, so this is not a cosmetic gap: it is the half that
     * makes an observation datable, and the half a cold open trades on.
     */
    const externalResearch: {
      ran: boolean;
      sources: number;
      reason: string | null;
      note: string | null;
    } = {
      ran: web.error === null,
      sources: web.results.length,
      reason: web.error,
      note: web.error === "not_configured"
        ? "External web research is switched off — neither connected web search source is configured. " +
          "Briefs are being written from the prospect's own website alone, so every source link " +
          "points back at their site and nothing here is dated by an independent source."
        : web.error
          ? `External web research failed (${web.error}); this brief is from the prospect's own site alone.`
          : null,
    };
    if (externalResearch.note) console.warn(`[research-lead] ${host}: ${externalResearch.note}`);

    // Signal facts are merged in rather than asked for. They are verified
    // events with dates and citable sources, so routing them through a
    // generator could only lose or soften them — and the model has already
    // shown it will write around evidence it was given. They lead the
    // observation list because recency is what a cold open trades on.
    const citedObservations = (result.brief.observations ?? []).filter(
      (o) => o?.fact && sourceWasFetched(o.source, sources) && claimSupportedByCorpus(o.fact, siteText),
    );
    const droppedObservations = (result.brief.observations ?? []).filter((o) => o?.fact).length - citedObservations.length;
    if (droppedObservations > 0) {
      console.warn(
        `[research-lead] ${host}: dropped ${droppedObservations} observation(s) whose source was not a page this run fetched`,
      );
    }
    const modelObservations = citedObservations;
    const mergedObservations = [
      // occurred_at rides along. Dropping it made a verified, dated event
      // indistinguishable from an undated line scraped off an About page —
      // and the writer is told not to date anything undated, so losing it
      // would suppress exactly the recency these events exist to provide.
      ...signalFacts.map((f) => ({
        fact: f.fact,
        source: f.source,
        occurred: normalizeOccurred(f.occurred_at ?? ""),
      })),
      ...modelObservations,
    ];

    const supportedProse = (value: string) => (claimSupportedByCorpus(value, siteText) ? value : "");
    const baseBrief: LeadResearchBrief = {
      ...result.brief,
      what_they_do: supportedProse(result.brief.what_they_do ?? ""),
      who_they_sell_to: supportedProse(result.brief.who_they_sell_to ?? ""),
      hooks: (result.brief.hooks ?? []).filter((hook) => claimSupportedByCorpus(hook, siteText)),
      observations: mergedObservations,
      confidence: mergedObservations.length === 0
        ? "low"
        : thinSite && result.brief.confidence === "high"
        // A dated, sourced event is evidence a thin website cannot undo.
        ? (signalFacts.length ? "high" : "medium")
        : result.brief.confidence,
    };
    // ─── What moved since the last look ──────────────────────────────────────
    //
    // The previous brief is already in hand — it is the row we are about to
    // overwrite — and comparing the two was never done. A difference is the
    // only material in the whole brief whose timing is certain: a standing
    // marketing page was equally true last year, but "this was not on their
    // site three weeks ago" dates itself by construction.
    //
    // The previous brief carries its own `changes` from the run before. Diffing
    // against a brief that already describes a diff would compound, so only the
    // observations are compared, which is all diffBriefs reads.
    const changes = diffBriefs(
      (lead.research_brief ?? null) as LeadResearchBrief | null,
      baseBrief,
      { previousAt: (lead.researched_at as string | null) ?? null },
    );
    if (changes) {
      console.log(
        `[research-lead] ${host}: ${changes.added.length} new, ${changes.removed.length} gone since ${
          changes.days === null ? "the last look" : `${changes.days}d ago`
        }`,
      );
    }

    // Deterministic completeness score so every surface gates the same way.
    const quality = scoreResearchQuality(baseBrief, sources);
    const retrievedAt = new Date().toISOString();
    const snapshots: StoredSnapshot[] = [];
    for (const page of pages) {
      const source = page.via === "site" ? (page.html ?? "") : markdownToText(page.html ?? "");
      const excerpt = extractText(source).text.replace(/\s+/g, " ").trim().slice(0, 4000);
      if (!excerpt) continue;
      snapshots.push(sealSnapshot({
        userId,
        leadId,
        provider: page.via === "site" ? "site" : "firecrawl",
        role: "prospect_page",
        requestedUrl: page.requestedUrl,
        finalUrl: page.finalUrl,
        pageStatus: page.status,
        excerpt,
        retrievedAt,
        publishedAt: null,
        providerOk: page.ok && page.status >= 200 && page.status < 300,
        partial: excerpt.length < 80,
        fromCache: page.cacheState === "hit",
      }));
    }
    // A search snippet is not a page. Fetch up to four cited URLs from
    // Parallel and Context.dev and store what the page itself says. If a fetch
    // fails, that snippet is not approved. A news page opens with navigation,
    // so the stored excerpt is taken around the first mention of the company.
    const companyNeedle = companyName.toLowerCase();
    const outsideFetches = await Promise.all(
      web.results.filter((item) => /^https?:\/\//i.test(item.url)).slice(0, 4).map(async (result) => {
        try {
          return { result, fetched: await fetchPage(result.url) };
        } catch {
          return null;
        }
      }),
    );
    for (const item of outsideFetches) {
      if (!item) continue;
      const { result, fetched } = item;
      /*
       * Narrow the binding that is read, not item.fetched.html. Checking it
       * through `item` and then destructuring into a fresh `fetched` loses the
       * narrowing, so `fetched.html` was string | null at the call below and
       * deno check failed on it. The runtime behaviour is unchanged: an empty
       * or missing page is still skipped before anything reads it.
       */
      const html = fetched.html;
      if (!html) continue;
      const full = extractText(html).text.replace(/\s+/g, " ").trim();
      const mention = companyNeedle.length > 2 ? full.toLowerCase().indexOf(companyNeedle) : -1;
      const excerpt = (mention > 1500 ? full.slice(mention - 1500) : full).slice(0, 4000);
      if (!excerpt) continue;
      snapshots.push(sealSnapshot({
        userId,
        leadId,
        provider: result.provider === "context_dev" ? "context_dev" : "parallel",
        role: "external",
        requestedUrl: fetched.requestedUrl,
        finalUrl: fetched.finalUrl,
        pageStatus: fetched.status,
        excerpt,
        retrievedAt,
        publishedAt: result.publish_date || null,
        providerOk: fetched.ok && fetched.status >= 200 && fetched.status < 300,
        partial: excerpt.length < 80,
        fromCache: fetched.cacheState === "hit",
      }));
    }
    const providerReport = (web as { providers?: { parallel?: { error: string | null; sources: number }; context_dev?: { error: string | null; sources: number } } }).providers;
    const snapshotWrite: "written" | "failed" | "none" = snapshots.length ? "written" : "none";
    const retrieval = receiptFromProviders({
      now: retrievedAt,
      parallelConfigured: parallelConfigured(),
      parallelError: providerReport?.parallel?.error ?? null,
      parallelCount: providerReport?.parallel?.sources ?? 0,
      contextConfigured: contextDevConfigured(),
      contextError: providerReport?.context_dev?.error ?? null,
      contextCount: providerReport?.context_dev?.sources ?? 0,
      siteStatuses: pages.map((page) => page.status),
      siteHosts: pages.map((page) => page.finalUrl),
      firecrawlConfigured: gathered.firecrawlConfigured,
      firecrawlError: gathered.firecrawlError,
      firecrawlCount: gathered.sitePages.filter((page) => page.via === "firecrawl").length,
      firecrawlCalled: Boolean(host) && gathered.firecrawlConfigured,
      snapshotWrite,
    });
    const annotated = annotateProviderStatuses(retrieval, snapshots);
    retrieval.parallel = annotated.parallel;
    retrieval.context_dev = annotated.context_dev;
    retrieval.firecrawl = annotated.firecrawl;
    retrieval.site = annotated.site;
    const replaced = await supabase.rpc("store_research_snapshots", {
      p_user_id: userId,
      p_lead_id: leadId,
      p_rows: snapshots,
      p_receipt: retrieval,
      p_run_id: researchRunId,
    });
    if (replaced.error) {
      console.warn(`[research-lead] snapshot replace failed: ${replaced.error.message}`);
      retrieval.snapshotWrite = "failed";
    }
    const brief: LeadResearchBrief = { ...baseBrief, quality, changes, snapshots, retrieval };
    const researchedAt = new Date().toISOString();

    const { error: writeError } = await supabase
      .from("leads")
      .update({
        research_brief: brief,
        research_sources: [...sources, ...signalFacts.map((f) => f.source)],
        research_confidence: brief.confidence,
        researched_at: researchedAt,
        // What this brief was built from, so the next freshness check can ask
        // whether the inputs changed rather than whether the row was written
        // to. Without it, the score written a moment from now invalidates the
        // work that just finished.
        research_inputs: researchInputs(lead as Record<string, string | null>),
      })
      .eq("id", leadId)
      .eq("user_id", userId);
    if (writeError) {
      console.error("[research-lead] failed to persist brief:", writeError.message);
    }

    console.log(
      "[research-lead]",
      host,
      "pages:", pages.length,
      "observations:", brief.observations.length,
      "confidence:", brief.confidence,
      "quality:", quality.score, quality.label,
    );

    return new Response(
      JSON.stringify({
        brief,
        sources,
        external_research: externalResearch,
        confidence: brief.confidence,
        quality,
        researched_at: researchedAt,
        prompt_block: briefToPromptBlock(brief, sources),
        cached: false,
      }),
      { headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );

  } catch (error) {
    console.error("[research-lead] unexpected error:", error instanceof Error ? error.message : error);
    return new Response(
      JSON.stringify({ error: "Something went wrong. Please try again.", error_code: "internal" }),
      { status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});
