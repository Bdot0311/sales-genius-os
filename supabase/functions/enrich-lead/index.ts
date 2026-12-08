import { serve } from "https://deno.land/std@0.168.0/http/server.ts";
import { createClient } from "npm:@supabase/supabase-js@^2.76.1";
import { isDemoMode, demoResponse } from "../_shared/demo-mode.ts";
import { COLDIQ_CREDITS_ERROR, coldiqConfigured, coldiqFindEmail } from "../_shared/coldiq.ts";
import { isPersonLinkedIn, isPlatformCompany, isPlatformDomain, normalizeDomain, realValue, sameCompany } from "../_shared/email-rules.ts";
import { verifyEmail, type CacheClient, type VerificationStatus } from "../_shared/email-verify.ts";

import { ownerOf, resolveCaller } from "../_shared/internal-auth.ts";
import { applySearchMeter, asMeterClient } from "../_shared/search-meter.ts";

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-api-key',
};

const JOB_TITLE_PATTERNS = new Set([
  'founder', 'ceo', 'cto', 'cfo', 'coo', 'cmo', 'cio', 'cso',
  'director', 'manager', 'engineer', 'designer', 'vp', 'president',
  'owner', 'partner', 'associate', 'analyst', 'consultant', 'architect',
  'lead', 'head', 'chief', 'officer', 'supervisor', 'coordinator',
  'specialist', 'developer', 'administrator', 'executive', 'intern',
]);

const FREE_EMAIL_DOMAINS = new Set([
  'gmail.com', 'yahoo.com', 'hotmail.com', 'outlook.com', 'icloud.com', 'aol.com',
]);

/**
 * Whether enrichment costs the user a credit. It does.
 *
 * This is where the meter moves. Searching is free on a paid plan by design —
 * a credit buys a revealed contact, not a query — so enrichment is the only
 * thing that spends, and it was switched off.
 *
 * It was switched off for a reason that has since expired: enrichment was
 * silently not running at all on the search "Enrich & Save" path, so users
 * saved leads with no email and no phone and no way to tell whether we had
 * looked and found nothing or never looked. Charging for the fixed version
 * having not delivered the broken one was not a trade worth making. The gap is
 * closed, so the default is back on.
 *
 * Still an env switch, now defaulting the other way: ENRICHMENT_CREDITS=free
 * turns it off again without a deploy. The state is logged on every call, so
 * which way it is running is never a surprise on an invoice.
 */
function chargeForEnrichment(): boolean {
  return (Deno.env.get('ENRICHMENT_CREDITS') || 'charge').toLowerCase() !== 'free';
}

function isJobTitle(name: string): boolean {
  const trimmed = name.trim();
  if (!trimmed.includes(' ') && JOB_TITLE_PATTERNS.has(trimmed.toLowerCase())) return true;
  if (/^(co-?founder|vice president|head of|chief .+ officer)$/i.test(trimmed)) return true;
  return false;
}

// Railway reports ColdIQ's documented states (deliverable | risky |
// undeliverable | unknown | catch_all). The leads table stores this product's
// vocabulary, which the send filters and the list view are built on. Translating
// at the boundary keeps one spelling in the database instead of two names for
// the same verdict drifting apart.
const UPSTREAM_STATUS: Record<string, VerificationStatus> = {
  deliverable: 'valid',
  undeliverable: 'invalid',
  catch_all: 'catch_all',
  // "risky" spans spam traps and known complainers: not provably dead, never
  // safe to send blind. Folded onto unknown, which is exactly what the shared
  // verifier does with the same word — see interpret() in email-verify.ts.
  risky: 'unknown',
  unknown: 'unknown',
};

/** Translate a Railway `email_verification` block into columns, or null when
 *  there is no verdict worth storing. `email_verified` follows this product's
 *  rule — true only for a confirmed mailbox, false only for a confirmed dead
 *  one — which is a narrower question than ColdIQ's "may I send to it". */
function adoptUpstreamVerdict(v: any): Record<string, any> | null {
  const status = UPSTREAM_STATUS[String(v?.status ?? '').toLowerCase()];
  if (!status) return null;
  return {
    email_verification_status: status,
    email_verified: status === 'valid' ? true : status === 'invalid' ? false : null,
    email_verified_at: new Date().toISOString(),
  };
}

function normalizeLinkedInUrl(url: string | null, kind: 'profile' | 'company' = 'profile'): string | null {
  if (!url) return null;
  let cleaned = url.trim();
  if (!cleaned || cleaned.toLowerCase() === 'linkedin') return null;
  if (!cleaned.startsWith('http')) cleaned = 'https://' + cleaned;
  try {
    const parsed = new URL(cleaned);
    if (!parsed.hostname.includes('linkedin.com')) return null;
    const path = parsed.pathname.replace(/\/+$/, '');
    const expected = kind === 'company' ? /^\/(company|school)\/[^/]+/ : /^\/(in|pub)\/[^/]+/;
    if (!expected.test(path)) return null;
    return `https://www.linkedin.com${path}`;
  } catch {
    return null;
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const { leadId } = await req.json();
    if (!leadId) throw new Error('Lead ID is required');

    const authHeader = req.headers.get('Authorization');
    if (!authHeader && !req.headers.get('X-API-Key')) throw new Error('No authorization header');

    const supabaseUrl = Deno.env.get('SUPABASE_URL')!;
    const supabaseKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;
    const railwayBaseUrl = Deno.env.get('RAILWAY_LEADS_API_URL');
    const supabase = createClient(supabaseUrl, supabaseKey);

    /*
     * The batch worker holds the service role and is not a user.
     *
     * auth.getUser() on a service key returns nothing, so calling this from the
     * queue would fail every item — which is exactly what generate-email did,
     * silently, for as long as the queue existed. resolveCaller is the one
     * implementation of that decision; an internal caller is trusted but does
     * not get to say who it is acting for, so the owner comes from the lead row.
     */
    const caller = await resolveCaller(req);
    if (!caller.ok) return caller.response;
    const userId = caller.internal
      ? await ownerOf(supabase, 'leads', String(leadId), caller)
      : caller.userId;
    if (!userId) {
      return new Response(JSON.stringify({ error: 'Lead not found or unauthorized' }), {
        status: 403, headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      });
    }

    // Demo mode: simulate instead of hitting providers or spending credits
    if (await isDemoMode(supabase, userId)) {
      return demoResponse({ message: 'Enrichment simulated in demo mode — no credits spent.' }, corsHeaders);
    }

    console.log('Enriching lead for user:', userId,
      `| credits: ${chargeForEnrichment() ? 'charged' : 'free (absorbed)'}`);

    const { data: adminRole } = await supabase
      .from('user_roles')
      .select('role')
      .eq('user_id', userId)
      .eq('role', 'admin')
      .maybeSingle();
    const isAdmin = adminRole?.role === 'admin';

    // Admins are metered here too, and stopped by none of it.
    //
    // The whole block sat behind a non-admin check, so the account that runs
    // support and testing spent nothing and showed nothing — which is half of
    // why the meter read the same number every day. Counting is not gating:
    // the deduction runs for everyone so the numbers are true, and the two
    // refusals below skip admins so a support session cannot be stopped by an
    // allowance it just spent.
    let creditWasDeducted = false;
    {
      const { data: subscription } = await supabase
        .from('subscriptions')
        .select('plan, status, search_credits_remaining')
        .eq('user_id', userId)
        .maybeSingle();

      if (!isAdmin && (!subscription || subscription.plan === 'free')) {
        return new Response(
          JSON.stringify({
            /*
             * This used to name the Growth plan and quote a monthly price
             * for it. Both halves were wrong: the figure was well under what
             * Growth actually costs, and Growth is not what enrichment needs
             * -- the block above refuses the free plan only, so the cheapest
             * paid tier lifts it. A user was quoted a price that does not
             * exist, for a plan costing more than twice what they had to buy.
             *
             * No figure here. Prices live on the pricing page and drift; one
             * copied into an error message is how this went stale.
             */
            error: 'Lead enrichment requires a paid plan. Starter unlocks it.',
            error_code: 'free_tier_blocked',
            upgrade_plan: 'starter',
          }),
          { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
        );
      }

      if (chargeForEnrichment()) {
        // The row lock is inside apply_search_meter. A read of the balance
        // here would be stale before the write, which is how two reveals
        // spent one credit.
        const metered = await applySearchMeter(asMeterClient(supabase), {
          userId,
          creditDelta: -1,
          dailyDelta: 0,
          description: 'Lead enrichment',
          gate: !isAdmin,
        });
        if (!metered.applied) {
          if (!isAdmin && (metered.reason === 'insufficient' || metered.reason === 'no_subscription')) {
            return new Response(
              JSON.stringify({
                error: 'No search credits remaining. Add more credits to enrich leads.',
                error_code: 'credits_exhausted',
              }),
              { status: 200, headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
            );
          }
          if (isAdmin && metered.reason === 'no_subscription') {
            // Support sessions are not stopped by a missing allowance row.
          } else {
            throw new Error('Failed to reserve credit for enrichment');
          }
        } else {
          creditWasDeducted = true;
        }
      }
    }

    const refundCredit = async (reason: string) => {
      if (!creditWasDeducted) return;
      creditWasDeducted = false;
      try {
        await applySearchMeter(asMeterClient(supabase), {
          userId,
          creditDelta: 1,
          dailyDelta: 0,
          description: `Enrichment refund: ${reason}`,
          gate: false,
        });
      } catch (e) {
        console.error('Enrich credit refund failed:', e);
      }
    };

    const { data: lead, error: leadError } = await supabase
      .from('leads')
      .select('*')
      .eq('id', leadId)
      .eq('user_id', userId)
      .single();

    if (leadError || !lead) {
      await refundCredit('lead_not_found');
      throw new Error('Lead not found');
    }

    console.log('Enriching lead:', lead.contact_name, lead.company_name);

    if (!railwayBaseUrl) throw new Error('Railway API not configured');

    const baseUrl = railwayBaseUrl.replace(/\/+$/, '').replace(/\/(search|docs|health)$/, '');
    const enrichUrl = `${baseUrl}/enrich`;

    const nameIsTitle = isJobTitle(lead.contact_name);

    // Build enrich request payload. Railway (Wiza-backed) accepts EXACTLY ONE of:
    //   (a) linkedin_url, (b) email, or (c) full_name + company.
    // We prefer full_name+company (highest match rate), then email, then linkedin_url.
    const enrichPayload: Record<string, string> = {};

    const normalizedLinkedin = lead.linkedin_url ? normalizeLinkedInUrl(lead.linkedin_url) : null;
    const looksLikeLinkedinProfile = !!normalizedLinkedin
      && /linkedin\.com\/in\/[^/]+/.test(normalizedLinkedin);

    const fullName = (!nameIsTitle && lead.contact_name && lead.contact_name.trim().split(/\s+/).length >= 2)
      ? lead.contact_name.trim()
      : null;

    // Only a company the provider actually found. leads.company_name is NOT
    // NULL, so a company-less lead carries "Unknown" — truthy, which took this
    // branch and sent Wiza a reveal for a real person scoped to a company
    // literally named Unknown. That could only miss, and it also stole the lead
    // from the email branch below, which is the stronger identifier anyway.
    //
    // A publishing platform is not an employer either. A creator whose company
    // reads "YouTube" sent the finder looking for that name at Google, and it
    // returned a Google employee who shares it.
    const companyName = isPlatformCompany(lead.company_name) ? null : realValue(lead.company_name);
    // Same for the website: a youtube.com channel link is not an email domain.
    const companyDomain = isPlatformDomain(lead.company_website)
      ? ''
      : normalizeDomain(String(lead.company_website ?? ''));

    if (fullName && companyName) {
      enrichPayload.full_name = fullName;
      enrichPayload.company = companyName;
    } else if (lead.contact_email) {
      enrichPayload.email = lead.contact_email;
    } else if (looksLikeLinkedinProfile) {
      enrichPayload.linkedin_url = normalizedLinkedin!;
    }





    console.log('Calling Railway /enrich with:', Object.keys(enrichPayload).join(', '));

    const railwayApiKey = Deno.env.get('RAILWAY_API_KEY');
    const enrichHeaders: Record<string, string> = { 'Content-Type': 'application/json' };
    if (railwayApiKey) {
      enrichHeaders['Authorization'] = `Bearer ${railwayApiKey}`;
      enrichHeaders['X-API-Key'] = railwayApiKey;
    }
    // Who is enriching — same reason as in fetch-external-leads. Authorization
    // is one service key for everyone, so without this the backend attributes
    // every reveal to this function's egress address rather than to a person.
    enrichHeaders['X-Customer-ID'] = userId;

    let railwayData: any = null;
    try {
      const res = await fetch(enrichUrl, {
        method: 'POST',
        headers: enrichHeaders,
        body: JSON.stringify(enrichPayload),
      });
      console.log('Railway /enrich status:', res.status);
      if (res.ok) {
        railwayData = await res.json();
        console.log('Railway /enrich response keys:', Object.keys(railwayData || {}));
      } else {
        const errText = await res.text();
        console.warn('Railway /enrich error:', res.status, errText);
      }
    } catch (fetchErr) {
      console.error('Railway /enrich fetch failed:', fetchErr);
    }

    let countryToStore: string | null = null;
    const enrichmentData: Record<string, any> = {
      enrichment_status: 'enriched',
      enriched_at: new Date().toISOString(),
    };

    // Railway runs every revealed address through ColdIQ on its side, whichever
    // provider sourced the lead, and returns the verdict alongside it. Adopting
    // it here means the same address is never paid for twice — the check further
    // down only runs for an address Railway did not already rule on.
    let upstreamVerdict = railwayData?.email_verification
      ?? railwayData?.lead?.email_verification ?? null;

    // A name-plus-company lookup can land on someone else with the same name at
    // another company: a coach came back as a museum employee. When what the
    // provider matched does not sit at the company we asked about, none of it
    // describes this lead, so none of it is kept.
    if (railwayData && !railwayData.error && enrichPayload.company) {
      const root = railwayData.lead ?? railwayData;
      const p = root.person ?? root.contact ?? root.response ?? root;
      const c = root.company ?? p?.company ?? root;
      const matchedEmail = p?.email?.value ?? p?.email ?? p?.business_email;
      const matchedName = c?.name ?? c?.company_name ?? root.company_name;
      const matchedDomain = c?.website ?? c?.domain ?? root.company_domain;
      if (!sameCompany(enrichPayload.company, matchedName, matchedEmail || matchedDomain)) {
        console.log('[enrich-lead] discarded a match at a different company');
        railwayData = null;
        upstreamVerdict = null;
      }
    }

    if (railwayData && !railwayData.error) {
      // Railway returns { lead: {...} } or legacy { person, company } / flat shapes.
      const root = railwayData.lead ?? railwayData;
      const p = root.person ?? root.contact ?? root.response ?? root;
      const c = root.company ?? p?.company ?? root;

      // Person fields
      const fullName = [p.first_name, p.last_name].filter(Boolean).join(' ')
        || p.full_name || p.name || p.contact_name;
      if (nameIsTitle && fullName) enrichmentData.contact_name = fullName;
      else if (fullName && !lead.contact_name) enrichmentData.contact_name = fullName;

      const email = p.email?.value ?? p.email ?? p.business_email;
      if (email && isPlatformDomain(email)) upstreamVerdict = null;
      else if (email && !lead.contact_email) enrichmentData.contact_email = email;

      if (p.job_title || p.title) enrichmentData.job_title = p.job_title ?? p.title;
      if (p.seniority) enrichmentData.seniority = p.seniority;
      if (p.linkedin_url || p.linkedInUrl) {
        const norm = normalizeLinkedInUrl(p.linkedin_url ?? p.linkedInUrl, 'profile');
        if (norm) enrichmentData.linkedin_url = norm;
      }
      // Railway reports the line type alongside the number (see pick_phone in
      // the backend): "mobile", "office", or null when the provider handed back
      // a number without saying which. Mobile is the one worth knowing — it is
      // the better number to call, and the only kind WhatsApp can be on.
      if (p.phone || p.phone_number || p.mobile_phone) {
        enrichmentData.contact_phone = p.phone ?? p.phone_number ?? p.mobile_phone;
        const lineType = p.phone_type
          ?? (p.mobile_phone && !p.phone && !p.phone_number ? 'mobile' : null);
        if (lineType === 'mobile' || lineType === 'office') {
          enrichmentData.contact_phone_type = lineType;
        }
      }
      // Country feeds the geography fit dimension in lead scoring. Written
      // separately below (best-effort) so a missing column can't break enrichment.
      const rawCountry = p.country ?? p.location_country ?? p.country_code ?? p.location
        ?? c.country ?? root.country ?? null;
      if (typeof rawCountry === 'string' && rawCountry.trim()) {
        countryToStore = rawCountry.trim().slice(0, 100);
      }

      // Company fields
      const companyName = c.name ?? c.company_name ?? root.company_name;
      if (companyName && !lead.company_name) enrichmentData.company_name = companyName;
      const website = c.website ?? c.domain ?? root.company_domain;
      if (website && !lead.company_website) {
        enrichmentData.company_website = website.startsWith('http') ? website : `https://${website}`;
      }
      const industry = c.industry ?? root.industry ?? root.company_industry;
      if (industry) enrichmentData.industry = industry;
      const size = c.size ?? c.employee_count ?? c.employeeRange ?? root.company_size;
      if (size) enrichmentData.employee_count = String(size);
      if (c.linkedin_url || c.linkedInUrl) {
        const norm = normalizeLinkedInUrl(c.linkedin_url ?? c.linkedInUrl, 'company');
        if (norm) enrichmentData.company_linkedin = norm;
      }
      const desc = c.description ?? root.company_description;
      if (desc) enrichmentData.company_description = desc;
      const techs = c.technologies ?? root.technologies;
      if (Array.isArray(techs) && techs.length) enrichmentData.technologies = techs.slice(0, 20);
    }
    console.log('Mapped enrichment fields:', Object.keys(enrichmentData || {}).join(', '));



    const enrichedFields = Object.keys(enrichmentData).filter(
      (k) => k !== 'enrichment_status' && k !== 'enriched_at'
    );

    // ─── Last resort: find the email the primary provider could not ─────────
    //
    // In an email-only product a lead with a name, a company and no address is
    // one the user cannot act on at all — despite having paid for it. The
    // primary enrichment asks one provider; this asks the marketplace
    // waterfall across 40+ for the same person.
    //
    // Per the ColdIQ spec a miss is free — charging happens only on a found,
    // valid email — so this can run on every gap rather than being rationed.
    // The only leads that cost anything are the ones that stop being useless.
    let emailFinderUnavailable = false;
    if (!lead.contact_email && !enrichmentData.contact_email && coldiqConfigured()) {

      const parts = String(lead.contact_name ?? '').trim().split(/\s+/).filter(Boolean);
      const { email: foundEmail, error: findErr } = await coldiqFindEmail({
        first_name: parts[0] ?? '',
        last_name: parts.length > 1 ? parts[parts.length - 1] : '',
        domain: companyDomain,
        company_name: companyName ?? '',
        linkedin_url: isPersonLinkedIn(String(lead.linkedin_url ?? '')) ? String(lead.linkedin_url) : '',
      });

      if (findErr) {
        if (findErr === COLDIQ_CREDITS_ERROR) emailFinderUnavailable = true;
        console.log('[enrich-lead] email finder returned nothing:', findErr);
      } else if (foundEmail) {


        // A FOUND address is a guess until something proves it. Storing one
        // unverified is how the original bounce happened, and it would be
        // worse here: the user has no reason to doubt an address the product
        // volunteered. Only a non-invalid verdict is kept.
        const verdict = await verifyEmail(supabase as unknown as CacheClient, foundEmail);
        if (verdict.status === 'invalid') {
          console.log(`[enrich-lead] discarded found email — ${verdict.reason}`);
        } else {
          enrichmentData.contact_email = foundEmail;
          enrichmentData.email_verification_status = verdict.status;
          enrichmentData.email_verified = verdict.verified;
          enrichmentData.email_verified_at = new Date().toISOString();
          enrichedFields.push('contact_email');
          console.log(`[enrich-lead] found a missing email (${verdict.status})`);
        }
      }
    }

    // ─── Deliverability, on every address rather than only the found ones ────
    //
    // The block above verified an email the marketplace *found*. Every other
    // address reaching this point went unchecked: the one the primary provider
    // returned, and the one the lead already carried from a search. Those are
    // the majority, and they are no safer — Bytemine and Crustdata return
    // whatever their index holds, Wiza grades its own reveals, and none of them
    // agree on what "valid" means. Sending against that mix is how a domain's
    // reputation gets spent.
    //
    // So one check covers all of them, cheapest path first: Railway's ColdIQ
    // verdict if it already ruled on this address, otherwise the shared
    // verifier, whose free layer (syntax, disposable, role, MX) disqualifies
    // most bad addresses before anything is billed and whose results are cached
    // per address for 30 days.
    //
    // Advisory, never destructive: a bad verdict is recorded against the address,
    // it does not delete it. A user who already has that contact needs to be told
    // it will bounce, not quietly left with an empty field.
    const emailToCheck = String(
      enrichmentData.contact_email ?? lead.contact_email ?? ''
    ).trim();
    const alreadyRuledOn = !!enrichmentData.email_verification_status
      || (!!lead.email_verification_status && !enrichmentData.contact_email);

    if (emailToCheck && !alreadyRuledOn) {
      const adopted = adoptUpstreamVerdict(upstreamVerdict);
      if (adopted) {
        // Railway's ColdIQ verdict, already paid for on the reveal.
        Object.assign(enrichmentData, adopted);
        console.log(`[enrich-lead] adopted upstream verdict (${adopted.email_verification_status})`);
      } else {
        try {
          const verdict = await verifyEmail(supabase as unknown as CacheClient, emailToCheck);
          enrichmentData.email_verification_status = verdict.status;
          enrichmentData.email_verified = verdict.verified;
          enrichmentData.email_verified_at = new Date().toISOString();
          console.log(`[enrich-lead] verified ${verdict.source} → ${verdict.status} (${verdict.reason})`);
        } catch (verifyErr) {
          // The enrichment has already been charged for. A verifier outage must
          // leave the lead unproven, not fail the request that produced it.
          console.error('[enrich-lead] verification skipped:', (verifyErr as Error).message);
        }
      }
    }

    let noMatchReason = '';
    if (enrichedFields.length === 0) {
      const alreadyEnriched = lead.enrichment_status === 'enriched' || !!lead.enriched_at;
      enrichmentData.enrichment_status = alreadyEnriched ? 'enriched' : 'failed';
      const hasEmail = !!lead.contact_email;
      const hasLinkedin = !!lead.linkedin_url;
      const hasRealName = !nameIsTitle && lead.contact_name?.trim().split(/\s+/).length >= 2;

      if (alreadyEnriched) {
        noMatchReason = 'Lead is already up-to-date. No new enrichment fields were found.';
      } else if (!hasEmail && !hasLinkedin && !hasRealName) {
        noMatchReason = 'Not enough identifying data. Add a full name, email address, or LinkedIn URL and try again.';
      } else if (nameIsTitle && !hasEmail && !hasLinkedin) {
        noMatchReason = `"${lead.contact_name}" looks like a job title. Add an email or LinkedIn URL to identify this contact.`;
      } else if (emailFinderUnavailable) {
        // The waterfall never ran: the data marketplace account is out of
        // balance. Say so, rather than blaming the lead's data quality.
        noMatchReason =
          'The email finder is temporarily unavailable (data provider balance empty). Your credit was not used — please try again later or contact support.';
      } else {
        noMatchReason = 'No matching records found. Try adding more contact details.';
      }

    }

    const { error: updateError } = await supabase
      .from('leads')
      .update(enrichmentData)
      .eq('id', leadId)
      .eq('user_id', userId);

    if (updateError) throw updateError;

    // Best-effort country write for geography scoring. Kept out of the main
    // update so that on a DB where the column has not been added yet, a failure
    // here logs and moves on instead of failing the whole enrichment.
    if (countryToStore) {
      const { error: countryErr } = await supabase
        .from('leads')
        .update({ country: countryToStore })
        .eq('id', leadId)
        .eq('user_id', userId);
      if (countryErr) console.warn('country write skipped (column may not exist yet):', countryErr.message);
    }

    if (enrichedFields.length > 0) {
      try {
        const scoreRes = await fetch(`${supabaseUrl}/functions/v1/score-lead`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': authHeader ?? "",
            'apikey': supabaseKey,
          },
          body: JSON.stringify({ leadId }),
        });
        if (!scoreRes.ok) console.error('score-lead returned', scoreRes.status);
        else console.log('Lead scored after enrichment:', leadId);
      } catch (scoreErr) {
        console.error('Error calling score-lead after enrichment:', scoreErr);
      }

      // Detect real buying signals from the company's public ATS board (free,
      // no setup) BEFORE v2 scores, so a live hiring event is folded into intent
      // on this same pass. Non-blocking: a miss just leaves the quality baseline.
      try {
        const sigRes = await fetch(`${supabaseUrl}/functions/v1/detect-hiring-signals`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': authHeader ?? "",
            'apikey': supabaseKey,
          },
          body: JSON.stringify({ leadId }),
        });
        if (!sigRes.ok) console.error('detect-hiring-signals returned', sigRes.status);
      } catch (sigErr) {
        console.error('Error calling detect-hiring-signals after enrichment:', sigErr);
      }

      // Funding signal from SEC Form D (free, no setup), same pattern: write to
      // signal_events before v2 scores so a recent raise lifts intent this pass.
      try {
        const fundRes = await fetch(`${supabaseUrl}/functions/v1/detect-funding-signals`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': authHeader ?? "",
            'apikey': supabaseKey,
          },
          body: JSON.stringify({ leadId }),
        });
        if (!fundRes.ok) console.error('detect-funding-signals returned', fundRes.status);
      } catch (fundErr) {
        console.error('Error calling detect-funding-signals after enrichment:', fundErr);
      }

      // Company news events from PredictLeads (funding, expansion, launches,
      // leadership changes). The only funding signal before this was SEC Form D,
      // which is US-only, so anything outside it was invisible.
      try {
        const newsRes = await fetch(`${supabaseUrl}/functions/v1/detect-news-signals`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': authHeader ?? "",
            'apikey': supabaseKey,
          },
          body: JSON.stringify({ leadId }),
        });
        if (!newsRes.ok) console.error('detect-news-signals returned', newsRes.status);
      } catch (newsErr) {
        console.error('Error calling detect-news-signals after enrichment:', newsErr);
      }

      // Technographic signal from Bloomberry, same pattern. This one also writes
      // leads.technologies, so it must run before v2 scores: the stack it fills
      // in is what the `tech` fit dimension matches against on this same pass.
      // Cached per domain provider-side, so a re-enrich rarely costs a credit.
      try {
        const techRes = await fetch(`${supabaseUrl}/functions/v1/detect-tech-signals`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': authHeader ?? "",
            'apikey': supabaseKey,
          },
          body: JSON.stringify({ leadId }),
        });
        if (!techRes.ok) console.error('detect-tech-signals returned', techRes.status);
      } catch (techErr) {
        console.error('Error calling detect-tech-signals after enrichment:', techErr);
      }

      // Lead Score v2, last, because it is the one that scores. It reads the
      // signal_events the three detectors above just wrote, so a tech-stack
      // change, a raise or a hiring burst found on this pass is in the intent
      // score by the time the user sees the lead. It owns icp_score,
      // intent_score, intent_label and tier; score-lead above contributes only
      // the qualitative reasons and signal layers.
      // Non-blocking; failures are logged and leave the lead unscored.
      try {
        const tierRes = await fetch(`${supabaseUrl}/functions/v1/score-lead-v2`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': authHeader ?? "",
            'apikey': supabaseKey,
          },
          body: JSON.stringify({ leadId }),
        });
        if (!tierRes.ok) console.error('score-lead-v2 returned', tierRes.status);
        else console.log('Lead tiered after enrichment:', leadId);
      } catch (tierErr) {
        console.error('Error calling score-lead-v2 after enrichment:', tierErr);
      }
    }

    console.log('Lead enriched successfully:', leadId, 'fields:', enrichedFields);

    if (enrichedFields.length === 0) {
      await refundCredit(noMatchReason || 'no_match');
    }

    await supabase.from('enrichment_history').insert({
      lead_id: leadId,
      user_id: userId,
      fields_enriched: enrichedFields,
      source: 'railway',
      status: enrichedFields.length > 0 ? 'success' : 'no_match',
      error_message: noMatchReason || null,
    });

    return new Response(
      JSON.stringify({
        success: true,
        message: enrichedFields.length > 0 ? 'Lead enriched successfully' : noMatchReason,
        enrichedFields,
        noMatch: enrichedFields.length === 0,
        alreadyUpToDate: enrichedFields.length === 0 && (lead.enrichment_status === 'enriched' || !!lead.enriched_at),
      }),
      { headers: { ...corsHeaders, 'Content-Type': 'application/json' } }
    );

  } catch (error) {
    console.error('Error in enrich-lead function:', error);
    const errorMsg = error instanceof Error ? error.message : '';
    const isAuthError = errorMsg.includes('authorization') || errorMsg.includes('token') || errorMsg.includes('No authorization');
    const isNotFound = errorMsg.includes('not found');

    return new Response(
      JSON.stringify({
        error: isAuthError ? 'Authentication required' : isNotFound ? 'Resource not found' : 'Operation failed',
      }),
      {
        status: isAuthError ? 401 : isNotFound ? 404 : 400,
        headers: { ...corsHeaders, 'Content-Type': 'application/json' },
      }
    );
  }
});
