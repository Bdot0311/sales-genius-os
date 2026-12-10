import { serve } from "https://deno.land/std@0.190.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@^2.76.1";
import { resolveCaller } from "../_shared/internal-auth.ts";
import {
  boardCacheExpiry,
  boardCacheKey,
  fetchKnownBoard,
  probeBoards,
  slugCandidates,
  type BoardCacheValue,
  type DiscoveredBoard,
} from "../_shared/ats-boards.ts";
import {
  companyFits,
  DEFAULT_WINDOW_DAYS,
  domainLeadFilters,
  emailOnDomain,
  LEAD_MATCH_LIMIT,
  leadCoversDomain,
  matchingPosts,
  type FinderPost,
  type SignalPlan,
} from "../_shared/signal-plan.ts";
import { lookupBudgetMs } from "../_shared/signal-finder-budget.ts";
import { ensurePlan } from "../_shared/signal-plan-store.ts";
import {
  parseYcHiring,
  YC_HIRING_CACHE_HOURS,
  YC_HIRING_CACHE_KEY,
  YC_HIRING_URL,
  type SourceCompany,
} from "../_shared/signal-sources.ts";
import { knownSearchLead, type KnownLead } from "../_shared/agent-mission-logic.ts";

/*
 * Signal lead finder.
 *
 * For one user at a time: read the plan worked out from what they sell, walk
 * the list of companies that are hiring, keep those that fit the plan, read
 * each one's own job board, and where a post from the last two weeks shows the
 * need, look up the buyer and save them as a lead with that post as the signal.
 *
 * Billing is one credit per saved lead and nothing else. The lookups run with
 * billing per_saved_lead, which fetch-external-leads honours only for a job
 * this function opened. The credit, the lead and the signal commit in one
 * database transaction (save_signal_lead), so a failure gives the credit back
 * without a second meter call. The buyer lookup is aborted with time left for
 * that transaction: the run budget is 110s and the edge wall is about 150s.
 *
 * Called by the cron (internal, claims due users) or by a signed-in user from
 * the app ("Run now"), which scans for that user only.
 */

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
};

const UA = "OutReign-Signals/1.0 (+https://outreign.io)";
const FETCH_TIMEOUT_MS = 6000;
/** Companies read per user per run. A run must finish well inside the edge limit. */
const COMPANIES_PER_RUN = 40;
/** Boards read at once. */
const PARALLEL = 8;
/** Stop starting new work after this, so the run can save its place. */
const RUN_BUDGET_MS = 110_000;

function json(b: unknown, s = 200): Response {
  return new Response(JSON.stringify(b), { status: s, headers: { ...corsHeaders, "Content-Type": "application/json" } });
}

async function fetchJson(url: string): Promise<any | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), FETCH_TIMEOUT_MS);
  try {
    const r = await fetch(url, { headers: { "User-Agent": UA, Accept: "application/json" }, signal: ctrl.signal });
    if (!r.ok) return null;
    return await r.json();
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** The hiring list, from cache when it is fresh. yc-oss rebuilds it daily. */
async function hiringCompanies(admin: any): Promise<SourceCompany[]> {
  const { data: cached } = await admin
    .from("api_cache").select("cache_value, expires_at").eq("cache_key", YC_HIRING_CACHE_KEY).maybeSingle();
  if (cached?.expires_at && Date.parse(cached.expires_at) > Date.now() && Array.isArray(cached.cache_value)) {
    return cached.cache_value as SourceCompany[];
  }
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 20_000);
  let payload: unknown = null;
  try {
    const r = await fetch(YC_HIRING_URL, { headers: { "User-Agent": UA }, signal: ctrl.signal });
    if (r.ok) payload = await r.json();
  } catch {
    payload = null;
  } finally {
    clearTimeout(timer);
  }
  const list = parseYcHiring(payload);
  if (list.length) {
    await admin.from("api_cache").upsert({
      cache_key: YC_HIRING_CACHE_KEY,
      cache_value: list,
      expires_at: new Date(Date.now() + YC_HIRING_CACHE_HOURS * 3_600_000).toISOString(),
    }, { onConflict: "cache_key" });
    return list;
  }
  // The source is down: an older copy is better than a skipped day.
  return Array.isArray(cached?.cache_value) ? cached.cache_value as SourceCompany[] : [];
}

/** The company's job board, using and refreshing the shared discovery cache. */
async function boardFor(admin: any, c: SourceCompany): Promise<DiscoveredBoard | null> {
  const website = `https://${c.domain}`;
  const key = boardCacheKey(website, c.name);
  const { data: row } = await admin.from("api_cache").select("cache_value, expires_at").eq("cache_key", key).maybeSingle();
  const fresh = !!row?.expires_at && Date.parse(row.expires_at) > Date.now();
  const cached = (fresh ? row!.cache_value : null) as BoardCacheValue | null;
  if (cached?.none) return null;
  if (cached?.provider && cached.token) {
    const known = await fetchKnownBoard(cached.provider, cached.token, fetchJson);
    if (known) return known;
  }
  const board = await probeBoards(slugCandidates(website, c.name, 3), fetchJson);
  const value: BoardCacheValue = board ? { provider: board.provider, token: board.token } : { none: true };
  await admin.from("api_cache").upsert({ cache_key: key, cache_value: value, expires_at: boardCacheExpiry(value) }, { onConflict: "cache_key" });
  return board;
}

const todayUtc = () => new Date().toISOString().slice(0, 10);

interface RunResult {
  user_id: string;
  status: "done" | "needs_offer" | "plan_failed" | "out_of_credits" | "daily_cap" | "no_source";
  checked: number;
  fits: number;
  with_post: number;
  saved: number;
  /** Saves that rolled back, including a signal_events insert that failed. */
  signal_errors: number;
  lead_ids: string[];
  message?: string;
}

/**
 * Credit, lead and signal in one transaction.
 *
 * A `save_failed` result means Postgres rolled the credit back, so it is safe
 * to try once more. A thrown call is not: the transaction may have committed
 * and a second one would charge again.
 */
async function saveSignalLead(admin: any, args: Record<string, unknown>): Promise<{ data: any; error: { message: string } | null }> {
  const call = () => admin.rpc("save_signal_lead", args).catch((e: unknown) => ({
    data: null,
    error: { message: e instanceof Error ? e.message : String(e) },
  }));
  const saved = await call();
  if (!saved.error && saved.data?.reason === "save_failed") {
    console.error("[find-signal-leads] signal_events save rolled back, retrying once:", saved.data?.message);
    return call();
  }
  return saved;
}

async function runForUser(
  admin: any,
  userId: string,
  deadline: number,
  invokeFn: (name: string, body: unknown, opts?: { signal?: AbortSignal }) => Promise<any>,
): Promise<RunResult> {
  const result: RunResult = {
    user_id: userId, status: "done", checked: 0, fits: 0, with_post: 0, saved: 0, signal_errors: 0, lead_ids: [],
  };

  const { data: settingsRow } = await admin.from("signal_finder_settings").select("*").eq("user_id", userId).maybeSingle();
  const settings = settingsRow ?? { leads_per_day: 10, window_days: DEFAULT_WINDOW_DAYS, scan_cursor: 0, leads_day: null, leads_today: 0 };
  const leadsToday = settings.leads_day === todayUtc() ? Number(settings.leads_today) || 0 : 0;
  let savedToday = leadsToday;
  const cap = Math.max(1, Number(settings.leads_per_day) || 10);

  const finish = async (patch: Record<string, unknown>) => {
    await admin.from("signal_finder_settings").upsert({
      user_id: userId,
      leads_day: todayUtc(),
      leads_today: savedToday,
      claimed_at: null,
      last_run_at: new Date().toISOString(),
      last_result: { ...result, lead_ids: result.lead_ids.slice(0, 50) },
      updated_at: new Date().toISOString(),
      ...patch,
    }, { onConflict: "user_id" });
    return result;
  };
  const tomorrow = () => new Date(Date.now() + 20 * 3_600_000).toISOString();

  if (savedToday >= cap) {
    result.status = "daily_cap";
    return finish({ next_run_at: tomorrow() });
  }

  const planState = await ensurePlan(admin, userId);
  if (planState.status === "needs_offer") {
    result.status = "needs_offer";
    result.message = "Tell Outreign what you sell (your business description or ICP value proposition) so it knows which signals to look for.";
    return finish({ next_run_at: tomorrow() });
  }
  if (planState.status === "failed") {
    result.status = "plan_failed";
    result.message = planState.reason;
    return finish({ next_run_at: new Date(Date.now() + 3 * 3_600_000).toISOString() });
  }
  const plan: SignalPlan = planState.plan;

  const companies = await hiringCompanies(admin);
  if (!companies.length) {
    result.status = "no_source";
    result.message = "The hiring company list could not be read. The finder will try again later.";
    return finish({ next_run_at: new Date(Date.now() + 2 * 3_600_000).toISOString() });
  }

  let cursor = Math.max(0, Number(settings.scan_cursor) || 0);
  if (cursor >= companies.length) cursor = 0;
  const slice = companies.slice(cursor, cursor + COMPANIES_PER_RUN);

  // Companies already checked for this user, and domains already in their leads.
  const domains = slice.map((c) => c.domain);
  const { data: seenRows } = await admin.from("signal_finder_seen").select("domain, outcome, checked_at").eq("user_id", userId).in("domain", domains);
  // A company with no fresh post can be read again after a week; anything else is final.
  const recheckAfter = Date.now() - 7 * 86_400_000;
  const skip = new Set(
    (seenRows ?? [])
      .filter((r: any) => !["no_post", "error"].includes(r.outcome) || Date.parse(r.checked_at) > recheckAfter)
      .map((r: any) => r.domain),
  );

  const remember = (domain: string, outcome: string, extra: Record<string, unknown> = {}) =>
    admin.from("signal_finder_seen").upsert(
      { user_id: userId, domain, outcome, checked_at: new Date().toISOString(), ...extra },
      { onConflict: "user_id,domain" },
    );

  // Stage 1, no network: fit against the plan.
  const candidates: SourceCompany[] = [];
  for (const c of slice) {
    result.checked += 1;
    if (skip.has(c.domain)) continue;
    const fit = companyFits(plan, c);
    if (!fit.ok) {
      await remember(c.domain, "no_fit");
      continue;
    }
    result.fits += 1;
    candidates.push(c);
  }

  // Stage 2: read boards in small parallel batches, keep companies with a fresh matching post.
  // A board read has its own timeout. Don't start one unless the save still fits after it.
  let stoppedForTime = false;
  const withPost: Array<{ company: SourceCompany; post: FinderPost; board: DiscoveredBoard }> = [];
  for (let i = 0; i < candidates.length; i += PARALLEL) {
    if ((lookupBudgetMs(Date.now(), deadline) ?? 0) <= FETCH_TIMEOUT_MS) {
      stoppedForTime = true;
      break;
    }
    const batch = candidates.slice(i, i + PARALLEL);
    const boards = await Promise.all(batch.map((c) => boardFor(admin, c).catch(() => null)));
    for (let k = 0; k < batch.length; k++) {
      const c = batch[k];
      const board = boards[k];
      const posts: FinderPost[] = (board?.jobs ?? [])
        .filter((j) => !!j.published)
        .map((j) => ({ id: j.id, title: j.title, date: j.published as string, url: j.url }));
      const hits = matchingPosts(plan, posts, { windowDays: Number(settings.window_days) || DEFAULT_WINDOW_DAYS });
      if (!board || !hits.length) {
        await remember(c.domain, "no_post");
        continue;
      }
      withPost.push({ company: c, post: hits[0], board });
    }
  }
  result.with_post = withPost.length;

  // Stage 3: buyer lookup and save, one credit per saved lead.
  let jobId: string | null = null;
  const { data: adminRole } = await admin.from("user_roles").select("role").eq("user_id", userId).eq("role", "admin").maybeSingle();
  const isAdmin = adminRole?.role === "admin";

  for (const { company, post, board } of withPost) {
    if (savedToday >= cap) {
      result.status = "daily_cap";
      break;
    }
    if (lookupBudgetMs(Date.now(), deadline) == null) {
      stoppedForTime = true;
      break;
    }

    const filters = domainLeadFilters(company.domain);
    if (filters) {
      const [bySite, byEmail] = await Promise.all([
        admin.from("leads").select("company_website, contact_email").eq("user_id", userId).or(filters.website).limit(LEAD_MATCH_LIMIT),
        admin.from("leads").select("company_website, contact_email").eq("user_id", userId).or(filters.email).limit(LEAD_MATCH_LIMIT),
      ]);
      if (bySite.error || byEmail.error) {
        console.error("[find-signal-leads] existing-lead lookup failed:", bySite.error?.message ?? byEmail.error?.message);
        await remember(company.domain, "error");
        continue;
      }
      const rows = [...(bySite.data ?? []), ...(byEmail.data ?? [])];
      if (rows.some((row: { company_website?: string | null; contact_email?: string | null }) => leadCoversDomain(row, company.domain))) {
        await remember(company.domain, "already_lead");
        continue;
      }
      // The prefilter is anchored, but a full page of near-misses means a real
      // match may have been past the limit. Don't save, and don't charge.
      if ((bySite.data?.length ?? 0) >= LEAD_MATCH_LIMIT || (byEmail.data?.length ?? 0) >= LEAD_MATCH_LIMIT) {
        console.error("[find-signal-leads] existing-lead lookup overflow:", company.domain);
        await remember(company.domain, "error");
        continue;
      }
    }

    if (!jobId) {
      const { data: job } = await admin.from("agent_jobs").insert({
        user_id: userId,
        kind: "search",
        goal: "signal_leads",
        request_text: "Signal lead finder",
        status: "running",
        total: 0,
      }).select("id").single();
      jobId = job?.id ?? null;
      if (!jobId) break;
    }

    const budget = lookupBudgetMs(Date.now(), deadline);
    if (budget == null) {
      stoppedForTime = true;
      break;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), budget);
    let search: any = null;
    let timedOut = false;
    try {
      search = await invokeFn("fetch-external-leads", {
        company_domain: company.domain,
        company: company.name,
        job_title: plan.buyer_titles[0],
        job_titles: plan.buyer_titles,
        limit: 5,
        strict: true,
        exclude_seen: false,
        billing: "per_saved_lead",
        job_id: jobId,
      }, { signal: ctrl.signal });
    } catch (e) {
      timedOut = ctrl.signal.aborted;
      if (!timedOut) console.error("[find-signal-leads] lookup failed:", e instanceof Error ? e.message : e);
      search = null;
    } finally {
      clearTimeout(timer);
    }
    // An aborted lookup did not finish. Don't mark the company, and don't charge.
    if (timedOut || lookupBudgetMs(Date.now(), deadline) == null) {
      stoppedForTime = true;
      break;
    }
    const found: Record<string, unknown>[] = Array.isArray(search?.leads) ? search.leads : [];
    // Most certain only: a verified address on the company's own domain.
    let lead: KnownLead | null = null;
    for (const raw of found) {
      if (raw.email_verified !== true) continue;
      const known = knownSearchLead(raw);
      if ("lead" in known && emailOnDomain(known.lead.contact_email, company.domain)) {
        lead = known.lead;
        break;
      }
    }
    if (!lead) {
      await remember(company.domain, "no_email", { post_title: post.title, post_url: post.url });
      continue;
    }

    // One transaction: credit, lead, signal. Don't enter it without the margin.
    if (lookupBudgetMs(Date.now(), deadline) == null) {
      stoppedForTime = true;
      break;
    }
    const saved = await saveSignalLead(admin, {
      p_user_id: userId,
      p_charge: !isAdmin,
      p_description: `Signal lead: ${lead.contact_name} at ${company.name}`,
      p_lead: {
        contact_name: lead.contact_name,
        contact_email: lead.contact_email,
        company_name: lead.company_name || company.name,
        company_website: lead.company_website || `https://${company.domain}`,
        job_title: lead.job_title,
        industry: lead.industry,
        company_size: lead.company_size ?? (company.team_size ? String(company.team_size) : null),
        linkedin_url: lead.linkedin_url,
      },
      p_signal: {
        occurred_at: new Date(post.date).toISOString(),
        source: `ats:${board.provider}`,
        // hiring_gtm is the existing name for "a hire this seller cares about"
        // (see detect-hiring-signals); signal-facts renders it into the email.
        metadata: {
          signal_key: `hiring_gtm:${board.provider}:${board.token}:${post.id}`,
          found_by: "signal_finder",
          provider: board.provider,
          board_token: board.token,
          top_role: post.title,
          top_role_url: post.url,
          posted_at: post.date,
          company_name: company.name,
          company_source: company.source,
          company_source_url: company.source_url,
          relevance_source: "signal_plan",
          relevance_basis: plan.offer_summary,
          why: plan.why,
        },
      },
    });
    const reason = saved.data?.reason as string | undefined;
    if (saved.error || saved.data?.ok !== true || !saved.data?.lead_id) {
      if (reason === "insufficient" || reason === "no_subscription") {
        result.status = "out_of_credits";
        result.message = "Out of credits, so the finder stopped. It saves the next lead once credits are added.";
        break;
      }
      // save_failed already rolled the credit back. A transport error might
      // have committed; don't refund and don't immediately try again.
      console.error("[find-signal-leads] signal_events save failed:", saved.error?.message ?? saved.data?.message ?? reason ?? "no lead id");
      result.signal_errors += 1;
      await remember(company.domain, "error");
      continue;
    }

    const leadId = String(saved.data.lead_id);
    await remember(company.domain, "saved", { post_title: post.title, post_url: post.url, lead_id: leadId });
    savedToday += 1;
    result.saved += 1;
    result.lead_ids.push(leadId);
  }

  if (jobId) {
    await admin.from("agent_jobs").update({ status: "done", done: result.saved, total: result.with_post, finished_at: new Date().toISOString() })
      .eq("id", jobId).eq("user_id", userId);
  }

  // Move past what was read. A run cut short by the deadline reads the rest next time.
  const advanced = stoppedForTime ? Math.max(1, Math.floor(slice.length / 2)) : slice.length;
  const nextCursor = cursor + advanced >= companies.length ? 0 : cursor + advanced;
  const wrapped = nextCursor === 0;
  const doneForToday = savedToday >= cap || result.status === "out_of_credits" || wrapped;
  return finish({
    scan_cursor: nextCursor,
    next_run_at: doneForToday ? tomorrow() : new Date(Date.now() + 10 * 60_000).toISOString(),
  });
}

serve(async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Method not allowed" }, 405);

  const caller = await resolveCaller(req);
  if (!caller.ok) return caller.response;

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
  const admin = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });
  const invokeFn = async (name: string, body: unknown, opts?: { signal?: AbortSignal }): Promise<any> => {
    const res = await fetch(`${supabaseUrl}/functions/v1/${name}`, {
      method: "POST",
      headers: { Authorization: `Bearer ${serviceKey}`, "Content-Type": "application/json", apikey: serviceKey },
      body: JSON.stringify(body ?? {}),
      signal: opts?.signal,
    });
    const text = await res.text();
    try {
      return JSON.parse(text);
    } catch {
      return { error: text.slice(0, 300) || `${name} returned ${res.status}` };
    }
  };

  const body = await req.json().catch(() => ({} as Record<string, unknown>));
  const deadline = Date.now() + RUN_BUDGET_MS;

  try {
    // A signed-in user: their own plan, or a run for them alone.
    if (!caller.internal) {
      const userId = caller.userId!;
      if (body.action === "plan") {
        const state = await ensurePlan(admin, userId, { force: body.rebuild === true });
        return json(state);
      }
      const { data: claimed, error: claimError } = await admin.rpc("claim_signal_finder_manual", { p_user_id: userId });
      if (claimError) {
        console.error("[find-signal-leads] claim failed:", claimError.message);
        return json({ error: "Could not start the scan.", error_code: "claim_failed" }, 500);
      }
      if (claimed !== true) {
        return json({ status: "running", message: "A scan is already running for you." });
      }
      try {
        return json(await runForUser(admin, userId, deadline, invokeFn));
      } catch (e) {
        console.error("[find-signal-leads] user run failed:", e instanceof Error ? e.message : e);
        await admin.from("signal_finder_settings").update({
          claimed_at: null,
          next_run_at: new Date(Date.now() + 60 * 60_000).toISOString(),
        }).eq("user_id", userId);
        return json({ error: "something went wrong", error_code: "internal" }, 500);
      }
    }

    // The cron: claim due users one at a time.
    const maxUsers = Math.min(Math.max(Number(body.users) || 3, 1), 10);
    const results: RunResult[] = [];
    for (let i = 0; i < maxUsers && Date.now() < deadline - 30_000; i++) {
      const { data: userId } = await admin.rpc("claim_signal_finder_user");
      if (!userId) break;
      const perUserDeadline = Math.min(deadline, Date.now() + Math.floor(RUN_BUDGET_MS / maxUsers) + 20_000);
      try {
        results.push(await runForUser(admin, String(userId), perUserDeadline, invokeFn));
      } catch (e) {
        console.error("[find-signal-leads] user run failed:", e instanceof Error ? e.message : e);
        await admin.from("signal_finder_settings").update({
          claimed_at: null,
          next_run_at: new Date(Date.now() + 60 * 60_000).toISOString(),
        }).eq("user_id", userId);
      }
    }
    return json({ users: results.length, results });
  } catch (e) {
    console.error("[find-signal-leads] error:", e instanceof Error ? e.message : e);
    return json({ error: "something went wrong", error_code: "internal" }, 500);
  }
});
