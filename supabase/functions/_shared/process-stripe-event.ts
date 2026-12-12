// Shared Stripe event processor.
// Used by stripe-webhook (live events) and retry-stripe-webhooks (replay).
// Throws on failure so callers can persist retry/dead-letter state.

import Stripe from "https://esm.sh/stripe@18.5.0";
/*
 * The same specifier the callers use, which is the one AGENTS.md mandates for
 * edge functions. A type from one module instance and a client from another are
 * nominally incompatible -- SupabaseClient has a protected member, so one is not
 * "a class derived from" the other -- and that is not a theoretical problem:
 * reconcile-stripe-subscriptions already imports its client from npm, and the
 * day `^2.76.1` resolved to 2.119.2 the edge-functions-deno job started failing
 * on every pull request with a TS2345 nobody could place.
 */
import type { SupabaseClient } from "npm:@supabase/supabase-js@^2.76.1";
import { sendManagedEmail } from "./managed-email.ts";
import { getSubscriptionPeriod, toIsoUnix } from "./stripe-period.ts";
import { logSystemAlert } from "./alerts.ts";
import { trackBusinessEvent } from "./heycatch.ts";
import { captureServerEvent } from "./posthog.ts";
import { DUNNING, dunningStage, shouldAlertForFailure, graceEndsAt, recoveryEndsAt } from "./dunning-policy.ts";
import { isStripePaidStatus, stripePlanFor } from "./stripe-entitlement.ts";
import { isManagedProxyOnlyInvoice, renewManagedProxiesForInvoice } from "./managed-proxy-service.ts";

/**
 * The permanent end of a failed-payment run: cancel in Stripe so the card is
 * not retried again, and drop to free with nothing left to restore.
 */
export async function finalizeFailedPayment(
  stripe: Stripe,
  supabase: SupabaseClient,
  userId: string,
  email: string | null,
  stripeSubscriptionId: string | null,
  attemptCount: number,
) {
  if (stripeSubscriptionId) {
    try {
      await stripe.subscriptions.cancel(stripeSubscriptionId, {
        cancellation_details: { comment: "Payment failed after the recovery window" },
      } as any);
    } catch (e: any) {
      if (e?.code !== "resource_missing") console.log(`[STRIPE-EVT] cancel failed - ${e?.message}`);
    }
  }
  await supabase.rpc('billing_downgrade_to_free', {
    _user_id: userId,
    _reason: 'Payment not recovered — permanently moved to the free plan',
    _details: { trigger: 'dunning_final', target_email: email, attempt_count: attemptCount },
  });
  await supabase.from('subscriptions').update({
    previous_plan: null,
    status: 'cancelled',
    account_status: 'active',
    stripe_subscription_id: null,
    grace_started_at: null,
    grace_period_ends_at: null,
    failed_invoice_count: 0,
    payment_failed_at: null,
    last_payment_error: null,
    updated_at: new Date().toISOString(),
  }).eq('user_id', userId);
}


export const PRICE_TO_PLAN: Record<string, { plan: 'starter' | 'growth' | 'pro' | 'agency', credits: number, dailyLimit: number, leadsLimit: number, isYearly: boolean }> = {
  'price_1T8tywFTerosS6hi0fHQuybr': { plan: 'starter', credits: 1000, dailyLimit: 100, leadsLimit: 1000, isYearly: false },
  'price_1T8tyxFTerosS6hiSakB51fA': { plan: 'starter', credits: 12000, dailyLimit: 100, leadsLimit: 1000, isYearly: true },
  'price_1T8tyyFTerosS6hiTsTXkWDa': { plan: 'growth', credits: 2500, dailyLimit: 250, leadsLimit: 2500, isYearly: false },
  'price_1T8tyzFTerosS6hiUyzpHnCK': { plan: 'growth', credits: 30000, dailyLimit: 250, leadsLimit: 2500, isYearly: true },
  'price_1T8tz0FTerosS6hiKJluR3kk': { plan: 'pro', credits: 5000, dailyLimit: 500, leadsLimit: 5000, isYearly: false },
  'price_1T8tz0FTerosS6hiIHNG82Bh': { plan: 'pro', credits: 60000, dailyLimit: 500, leadsLimit: 5000, isYearly: true },
  'price_1TSXEzFTerosS6hiKJdDX95R': { plan: 'agency', credits: 15000, dailyLimit: 1500, leadsLimit: 15000, isYearly: false },
  'price_1TSXF0FTerosS6hiAU2FlQli': { plan: 'agency', credits: 180000, dailyLimit: 1500, leadsLimit: 15000, isYearly: true },
  'price_1SmM2hFTerosS6hiiDXBDIxl': { plan: 'growth', credits: 2500, dailyLimit: 250, leadsLimit: 2500, isYearly: false },
  'price_1SS44wFTerosS6hiCkKQnnoD': { plan: 'growth', credits: 2500, dailyLimit: 250, leadsLimit: 2500, isYearly: false },
  'price_1SS456FTerosS6hisBSDPwo4': { plan: 'pro', credits: 5000, dailyLimit: 500, leadsLimit: 5000, isYearly: false },
  'price_1SS45HFTerosS6hiQtxsNVL4': { plan: 'pro', credits: 5000, dailyLimit: 500, leadsLimit: 5000, isYearly: false },
};

export const PRODUCT_TO_PLAN: Record<string, 'starter' | 'growth' | 'pro' | 'agency'> = {
  'prod_U78FZoAWovU1rX': 'starter', 'prod_U78FC92stOkRxS': 'starter',
  'prod_U78Ff02VQAzrLC': 'growth', 'prod_U78Fk0l7swAukt': 'growth',
  'prod_U78Fs2HpZzcZJc': 'pro', 'prod_U78Fuo9Mg04kz9': 'pro',
  'prod_URQ5ib01VNZY9o': 'agency', 'prod_URQ5awS6V2AAXH': 'agency',
  'prod_TjpiXbauY0T3RF': 'growth', 'prod_TOrozUbuuN18RP': 'pro', 'prod_TOrod7SaIV2D7s': 'pro',
  'prod_U6gflsh1Zzoh3V': 'starter', 'prod_U6gfTND3QdfgcC': 'growth', 'prod_U6gfOj1Xgfd1vy': 'pro',
};

const log = (s: string, d?: unknown) => console.log(`[STRIPE-EVT] ${s}${d ? ' - ' + JSON.stringify(d) : ''}`);

const generateTempPassword = () => {
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789!@#$%";
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  return Array.from(bytes).map((b) => chars[b % chars.length]).join("");
};

async function findUserId(supabase: SupabaseClient, email: string): Promise<string | null> {
  const { data: profile } = await supabase
    .from('profiles').select('id').ilike('email', email).maybeSingle();
  if (profile?.id) return profile.id;
  for (let page = 1; page <= 20; page++) {
    const { data } = await supabase.auth.admin.listUsers({ page, perPage: 200 });
    const m = data?.users?.find(u => u.email?.toLowerCase() === email.toLowerCase());
    if (m) return m.id;
    if (!data?.users || data.users.length < 200) break;
  }
  return null;
}

// ---------------------------------------------------------------------------
// Access-management policy: grace period → auto-pause → auto-resume.
// Config lives in admin_settings -> billing_notifications
//   .auto_pause  { enabled, max_failed_invoices, pause_on_dunning_exhausted }
//   .grace       { enabled, days }
//   .auto_resume { enabled, on_invoice_paid, on_subscription_active }
// ---------------------------------------------------------------------------
interface AutoPauseConfig {
  enabled: boolean;
  max_failed_invoices: number;
  pause_on_dunning_exhausted: boolean;
}

interface GraceConfig {
  enabled: boolean;
  days: number;
}

interface AutoResumeConfig {
  enabled: boolean;
  on_invoice_paid: boolean;
  on_subscription_active: boolean;
}

interface BillingPolicy {
  autoPause: AutoPauseConfig;
  grace: GraceConfig;
  autoResume: AutoResumeConfig;
}

const POLICY_DEFAULTS: BillingPolicy = {
  autoPause: { enabled: true, max_failed_invoices: 3, pause_on_dunning_exhausted: true },
  grace: { enabled: true, days: 7 },
  autoResume: { enabled: true, on_invoice_paid: true, on_subscription_active: true },
};

async function getBillingPolicy(supabase: SupabaseClient): Promise<BillingPolicy> {
  try {
    const { data } = await supabase
      .from('admin_settings')
      .select('setting_value')
      .eq('setting_key', 'billing_notifications')
      .maybeSingle();
    const value = ((data as any)?.setting_value ?? {}) as Record<string, any>;
    const ap = (value.auto_pause ?? {}) as Partial<AutoPauseConfig>;
    const gr = (value.grace ?? {}) as Partial<GraceConfig>;
    const ar = (value.auto_resume ?? {}) as Partial<AutoResumeConfig>;

    const max = Number(ap.max_failed_invoices);
    const days = Number(gr.days);
    return {
      autoPause: {
        enabled: ap.enabled !== false,
        max_failed_invoices: Number.isFinite(max) && max >= 1
          ? Math.floor(max)
          : POLICY_DEFAULTS.autoPause.max_failed_invoices,
        pause_on_dunning_exhausted: ap.pause_on_dunning_exhausted !== false,
      },
      grace: {
        enabled: gr.enabled !== false,
        days: Number.isFinite(days) && days >= 0 ? Math.floor(days) : POLICY_DEFAULTS.grace.days,
      },
      autoResume: {
        enabled: ar.enabled !== false,
        on_invoice_paid: ar.on_invoice_paid !== false,
        on_subscription_active: ar.on_subscription_active !== false,
      },
    };
  } catch (_e) {
    return POLICY_DEFAULTS;
  }
}

/** Pauses the account and records the reason in the billing log (audit_logs + system_alerts). */
async function autoPauseAccount(
  supabase: SupabaseClient,
  userId: string,
  email: string,
  reason: string,
  details: Record<string, unknown>,
) {
  const { data: current } = await supabase
    .from('subscriptions').select('account_status').eq('user_id', userId).maybeSingle();
  if (current?.account_status === 'paused' || current?.account_status === 'locked' || current?.account_status === 'cancelled') {
    log("auto-pause skipped, account already restricted", { status: current?.account_status });
    return;
  }

  const { error } = await supabase.rpc('billing_record_auto_pause', {
    _user_id: userId,
    _reason: reason,
    _details: { ...details },
  });
  if (error) {
    log("auto-pause failed", { error: error.message });
    return;
  }

  await logSystemAlert({
    category: "billing_auto_paused",
    severity: "critical",
    message: `${email} was automatically paused — ${reason}`,
    details: { reason, auto_paused: true, ...details },
    user_id: userId,
    related_entity: (details.stripe_subscription_id as string) ?? null,
  });
  await captureServerEvent("billing_account_auto_paused", userId, { reason, ...details });
  log("account auto-paused", { reason });

}

/** Starts (or keeps) the grace window after a failed payment. Returns the deadline. */
async function startGracePeriod(
  supabase: SupabaseClient,
  userId: string,
  days: number,
  reason: string,
  details: Record<string, unknown>,
): Promise<string | null> {
  const { data, error } = await supabase.rpc('billing_start_grace_period', {
    _user_id: userId,
    _days: days,
    _reason: reason,
    _details: details,
  });
  if (error) {
    log("grace period start failed", { error: error.message });
    return null;
  }
  await captureServerEvent("billing_grace_period_started", userId, { reason, days, grace_ends_at: data ?? null, ...details });
  return (data as string) ?? null;

}

/**
 * Restores access after a successful payment or retry. Only reverses automatic
 * restrictions — manual admin locks and real cancellations stay in place.
 */
async function autoResumeAccount(
  supabase: SupabaseClient,
  userId: string,
  email: string,
  reason: string,
  details: Record<string, unknown>,
) {
  const policy = await getBillingPolicy(supabase);
  if (!policy.autoResume.enabled) return;

  const { data: current } = await supabase
    .from('subscriptions')
    .select('account_status, auto_paused_at, grace_started_at, grace_period_ends_at, failed_invoice_count')
    .eq('user_id', userId)
    .maybeSingle();

  const wasRestricted =
    !!current &&
    (current.account_status === 'paused' ||
      current.account_status === 'past_due' ||
      !!current.auto_paused_at ||
      !!current.grace_started_at ||
      !!current.grace_period_ends_at ||
      (current.failed_invoice_count ?? 0) > 0);

  if (!wasRestricted) return;

  const { data: resumed, error } = await supabase.rpc('billing_record_auto_resume', {
    _user_id: userId,
    _reason: reason,
    _details: { ...details },
  });
  if (error) {
    log("auto-resume failed", { error: error.message });
    return;
  }
  if (resumed !== true) {
    log("auto-resume skipped (manual lock or cancelled)", { status: current?.account_status });
    return;
  }

  await logSystemAlert({
    category: "billing_auto_resumed",
    severity: "info",
    message: `${email} regained access automatically — ${reason}`,
    details: { reason, auto_resumed: true, was_auto_paused: !!current?.auto_paused_at, ...details },
    user_id: userId,
    related_entity: (details.stripe_subscription_id as string) ?? null,
  });
  await captureServerEvent("billing_account_auto_resumed", userId, { reason, ...details });
  log("account auto-resumed", { reason });

}

async function resetDunningState(supabase: SupabaseClient, userId: string) {
  const { error } = await supabase.rpc('billing_reset_failed_invoice_count', { _user_id: userId });
  if (error) log("failed-invoice reset failed", { error: error.message });
}

async function applyEvent(
  supabase: SupabaseClient,
  userId: string,
  event: Stripe.Event,
  updates: Record<string, unknown>,
): Promise<{ applied: boolean; reason: string }> {
  const eventCreatedAt = event.created
    ? new Date(event.created * 1000).toISOString()
    : new Date().toISOString();
  const { data, error } = await supabase.rpc('apply_stripe_event_to_subscription', {
    _user_id: userId,
    _event_id: event.id,
    _event_created_at: eventCreatedAt,
    _updates: updates,
  });
  if (error) throw new Error(`apply_stripe_event_to_subscription failed: ${error.message}`);
  const row = Array.isArray(data) ? data[0] : data;
  const applied = !!row?.applied;

  // Billing lifecycle events happen entirely in webhooks — the browser never
  // sees them, so without this PostHog has no revenue or churn signal.
  if (applied) {
    await captureServerEvent(
      `billing_${event.type.replace(/\./g, '_')}`,
      userId,
      {
        stripe_event_type: event.type,
        stripe_event_id: event.id,
        ...(updates.plan ? { plan: updates.plan } : {}),
        ...(updates.status ? { subscription_status: updates.status } : {}),
        ...(updates.account_status ? { account_status: updates.account_status } : {}),
      },
      {
        ...(updates.plan ? { plan: updates.plan } : {}),
        ...(updates.status ? { subscription_status: updates.status } : {}),
        ...(updates.account_status ? { account_status: updates.account_status } : {}),
      },
    );
  }

  return { applied, reason: row?.reason ?? 'unknown' };
}


export async function processStripeEvent(
  event: Stripe.Event,
  stripe: Stripe,
  supabase: SupabaseClient
): Promise<void> {
  log("processing", { type: event.type, id: event.id });

  if (event.type === "checkout.session.completed") {
    const session = event.data.object as Stripe.Checkout.Session;
    if (session.mode !== "subscription") return;

    const customerEmail = session.customer_email || session.customer_details?.email;
    const customerId = session.customer as string;
    const subscriptionId = session.subscription as string;
    if (!customerEmail) throw new Error("No email on checkout session");

    if (!customerId || !subscriptionId) throw new Error('Checkout has no Stripe subscription');
    const sub = await stripe.subscriptions.retrieve(subscriptionId);
    const subscriptionCustomer = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
    if (subscriptionCustomer !== customerId) throw new Error('Checkout subscription/customer mismatch');
    if (!isStripePaidStatus(sub.status)) return;
    const planDetails = stripePlanFor(sub.items.data, PRICE_TO_PLAN, PRODUCT_TO_PLAN);
    if (!planDetails) {
      await logSystemAlert({ category: 'stripe_plan_mismatch', severity: 'error',
        message: 'Checkout used an unrecognized Stripe plan; paid access was not granted',
        details: { subscriptionId, customerId },
      });
      throw new Error('Unrecognized Stripe base plan');
    }

    let userId = await findUserId(supabase, customerEmail);

    if (!userId) {
      const tempPassword = generateTempPassword();
      const { data: created, error: createErr } = await supabase.auth.admin.createUser({
        email: customerEmail, password: tempPassword, email_confirm: true,
      });
      if (createErr || !created.user) throw new Error(`createUser failed: ${createErr?.message ?? 'unknown'}`);
      userId = created.user.id;
      log("created user", { userId });

      try {
        const appUrl = Deno.env.get("APP_URL") ?? "https://outreign.io";
        await sendManagedEmail(supabase, {
          to: customerEmail,
          subject: `Welcome to OutReign - Your Login Credentials`,
          html: `<p>Welcome! Sign in at <a href="${appUrl}/auth">${appUrl}/auth</a> with email <b>${customerEmail}</b> and temporary password <b>${tempPassword}</b>. Please change it after first login.</p>`,
          text: `Welcome to OutReign. Email: ${customerEmail}, Temp Password: ${tempPassword}. Sign in at ${appUrl}/auth.`,
          label: 'stripe-welcome',
          idempotencyKey: `stripe-welcome-${userId}-${event.id}`,
        });
      } catch (e) {
        log("welcome email send failed", { error: String(e) });
      }
    }

    const period = getSubscriptionPeriod(sub);
    const periodEnd = toIsoUnix(period.endSec);
    const result = await applyEvent(supabase, userId, event, {
      plan: planDetails.plan,
      previous_plan: null,
      status: 'active',
      account_status: sub.status === 'trialing' ? 'trial' : 'active',
      trial_end_date: sub.status === 'trialing' && sub.trial_end ? toIsoUnix(sub.trial_end) : null,
      stripe_customer_id: customerId,
      stripe_subscription_id: subscriptionId,
      search_credits_base: planDetails.credits,
      search_credits_remaining: planDetails.credits,
      leads_limit: planDetails.leadsLimit,
      current_period_start: toIsoUnix(period.startSec),
      current_period_end: periodEnd,
      credits_reset_at: periodEnd,
      cancel_at_period_end: false,
      canceled_at: null,
      payment_failed_at: null,
      last_payment_error: null,
    });
    log("checkout.session.completed apply", result);
    await trackBusinessEvent(
      "subscription_started",
      userId,
      { plan: planDetails.plan, is_yearly: planDetails.isYearly, stripe_subscription_id: subscriptionId },
      { email: customerEmail, plan: planDetails.plan },
    );
    // Every subscription start is recorded in Billing & Churn, so the panel
    // shows the whole lifecycle rather than only the bad news.
    await logSystemAlert({
      category: "billing_subscription_started", severity: "info",
      message: `${customerEmail} started a ${planDetails.plan} subscription${planDetails.isYearly ? ' (yearly)' : ''}`,
      details: {
        email: customerEmail, plan: planDetails.plan, is_yearly: planDetails.isYearly,
        stripe_customer_id: customerId, stripe_subscription_id: subscriptionId,
      },
      user_id: userId, related_entity: subscriptionId,
    });
    return;
  }

  if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.created") {
    const sub = event.data.object as Stripe.Subscription;
    const prev = (event.data.previous_attributes ?? {}) as Partial<Stripe.Subscription>;
    const priceId = sub.items.data[0]?.price?.id || '';
    const customer = await stripe.customers.retrieve(sub.customer as string) as Stripe.Customer;
    if (!customer.email) return;
    const userId = await findUserId(supabase, customer.email);
    if (!userId) throw new Error(`user not found for Stripe customer ${customer.id}`);
    const planDetails = stripePlanFor(sub.items.data, PRICE_TO_PLAN, PRODUCT_TO_PLAN);
    if (!planDetails) throw new Error('Unrecognized Stripe base plan');
    const { startSec: periodStartSec, endSec: periodEndSec } = getSubscriptionPeriod(sub);
    const periodEndIso = toIsoUnix(periodEndSec);
    const isEntitled = isStripePaidStatus(sub.status);
    const accountStatus = sub.status === 'trialing'
      ? 'trial'
      : sub.status === 'active'
        ? 'active'
        : sub.status === 'past_due'
          ? 'past_due'
          : sub.status === 'paused'
            ? 'paused'
            : 'cancelled';
    const result = await applyEvent(supabase, userId, event, {
      // A subscription that is no longer paying keeps its plan column only
      // until the downgrade below runs; entitled ones are set straight away.
      ...(isEntitled ? { plan: planDetails.plan, previous_plan: null } : {}),
      // Stripe's `trialing` status is fully entitled. Keep the internal billing
      // status active so get_user_plan returns the selected paid tier, while
      // account_status/trial_end_date retain the trial lifecycle for banners
      // and expiry enforcement.
      status: isEntitled ? 'active' : 'inactive',
      account_status: accountStatus,
      trial_end_date: sub.status === 'trialing' && sub.trial_end
        ? new Date(sub.trial_end * 1000).toISOString()
        : null,
      stripe_subscription_id: sub.id,
      stripe_customer_id: typeof sub.customer === 'string' ? sub.customer : sub.customer.id,
      ...(isEntitled ? { search_credits_base: planDetails.credits, leads_limit: planDetails.leadsLimit } : {}),
      cancel_at_period_end: !!sub.cancel_at_period_end,
      canceled_at: sub.canceled_at ? new Date(sub.canceled_at * 1000).toISOString() : null,
      current_period_start: toIsoUnix(periodStartSec),
      current_period_end: periodEndIso,
    });
    log("subscription.updated apply", result);

    // Entitlements must follow Stripe automatically: once the subscription is
    // no longer active or trialing, the account returns to the free tier until
    // it is paid again. Previously the plan column stayed on the paid tier and
    // had to be corrected by hand.
    // A past_due subscription keeps its plan during the grace day.
    let inGrace = false;
    if (sub.status === 'past_due') {
      const { data: g } = await supabase
        .from('subscriptions').select('grace_period_ends_at').eq('user_id', userId).maybeSingle();
      const ends = (g as any)?.grace_period_ends_at;
      inGrace = !ends || new Date(ends).getTime() > Date.now();
    }
    if (!isEntitled && !inGrace) {
      const { error: downErr } = await supabase.rpc('billing_downgrade_to_free', {
        _user_id: userId,
        _reason: `Stripe subscription is ${sub.status} — entitlements returned to the free plan`,
        _details: {
          trigger: 'subscription_not_entitled',
          stripe_status: sub.status,
          target_email: customer.email,
          stripe_subscription_id: sub.id,
        },
      });
      if (downErr) log("downgrade to free failed", { error: downErr.message });
    }

    // Churn signal: user just scheduled a cancellation for the end of the period.
    if (sub.cancel_at_period_end && prev.cancel_at_period_end === false) {
      await logSystemAlert({
        category: "billing_cancellation_scheduled", severity: "error",
        message: `${customer.email} scheduled a cancellation (${planDetails.plan} plan) — access ends ${periodEndIso.slice(0, 10)}`,
        details: {
          email: customer.email, plan: planDetails.plan, access_until: periodEndIso,
          stripe_customer_id: sub.customer, stripe_subscription_id: sub.id,
        },
        user_id: userId, related_entity: sub.id,
      });
    }

    // Cancellation reversed.
    if (!sub.cancel_at_period_end && prev.cancel_at_period_end === true) {
      await logSystemAlert({
        category: "billing_cancellation_scheduled", severity: "info",
        message: `${customer.email} reactivated — cancellation was removed`,
        details: { email: customer.email, plan: planDetails.plan },
        user_id: userId, related_entity: sub.id,
      });
    }

    const policy = await getBillingPolicy(supabase);

    // Successful retry: Stripe moved the subscription back to active.
    if (
      sub.status === 'active' &&
      prev.status && ['past_due', 'unpaid', 'incomplete', 'paused'].includes(prev.status) &&
      policy.autoResume.enabled && policy.autoResume.on_subscription_active
    ) {
      await autoResumeAccount(
        supabase, userId, customer.email,
        `Payment retry succeeded — subscription is active again (was ${prev.status})`,
        {
          trigger: 'subscription_active',
          previous_status: prev.status,
          plan: planDetails.plan,
          stripe_subscription_id: sub.id,
        },
      );
    }

    // Stripe flipped the subscription into a dunning/unpaid state.
    if (prev.status && prev.status !== sub.status && ['past_due', 'unpaid', 'incomplete_expired'].includes(sub.status)) {
      let graceEndsAt: string | null = null;
      if (sub.status === 'past_due' && policy.grace.enabled && policy.grace.days > 0) {
        graceEndsAt = await startGracePeriod(
          supabase, userId, policy.grace.days,
          `Subscription became ${sub.status}`,
          {
            trigger: 'subscription_past_due',
            target_email: customer.email,
            previous_status: prev.status,
            stripe_subscription_id: sub.id,
          },
        );
      }

      await logSystemAlert({
        category: "billing_payment_failed", severity: "error",
        message: `${customer.email} subscription is now ${sub.status} — payment is not going through${graceEndsAt ? `. Access continues until ${graceEndsAt.slice(0, 10)} (grace period)` : ''}`,
        details: {
          email: customer.email, plan: planDetails.plan, stripe_status: sub.status,
          previous_status: prev.status, stripe_subscription_id: sub.id,
          grace_period_ends_at: graceEndsAt,
        },
        user_id: userId, related_entity: sub.id,
      });

      // Dunning threshold reached: Stripe gave up on collecting. Grace does not
      // apply here — there are no retries left.
      if (['unpaid', 'incomplete_expired'].includes(sub.status)) {
        const cfg = policy.autoPause;
        if (cfg.enabled && cfg.pause_on_dunning_exhausted) {
          await autoPauseAccount(
            supabase, userId, customer.email,
            `Stripe dunning exhausted — subscription became ${sub.status}`,
            {
              trigger: 'dunning_exhausted',
              stripe_status: sub.status,
              previous_status: prev.status,
              plan: planDetails.plan,
              stripe_subscription_id: sub.id,
            },
          );
        }
      }
    }

    return;
  }

  if (event.type === "customer.subscription.paused") {
    const sub = event.data.object as Stripe.Subscription;
    const customer = await stripe.customers.retrieve(sub.customer as string) as Stripe.Customer;
    if (!customer.email) return;
    const userId = await findUserId(supabase, customer.email);
    if (!userId) return;
    await applyEvent(supabase, userId, event, { status: 'paused', account_status: 'paused' });
    await logSystemAlert({
      category: "billing_subscription_paused", severity: "error",
      message: `${customer.email} subscription was paused in Stripe`,
      details: { email: customer.email, stripe_subscription_id: sub.id },
      user_id: userId, related_entity: sub.id,
    });
    return;
  }

  if (event.type === "customer.subscription.resumed") {
    const sub = event.data.object as Stripe.Subscription;
    const customer = await stripe.customers.retrieve(sub.customer as string) as Stripe.Customer;
    if (!customer.email) return;
    const userId = await findUserId(supabase, customer.email);
    if (!userId) return;
    await applyEvent(supabase, userId, event, { status: 'active', account_status: 'active' });
    await logSystemAlert({
      category: "billing_subscription_paused", severity: "info",
      message: `${customer.email} subscription resumed in Stripe`,
      details: { email: customer.email, stripe_subscription_id: sub.id },
      user_id: userId, related_entity: sub.id,
    });
    return;
  }

  if (event.type === "invoice.payment_failed") {
    const invoice = event.data.object as Stripe.Invoice;
    const customer = await stripe.customers.retrieve(invoice.customer as string) as Stripe.Customer;
    if (!customer.email) return;
    const userId = await findUserId(supabase, customer.email);
    if (!userId) throw new Error(`user not found for Stripe customer ${customer.id}`);

    const reason =
      (invoice as any).last_finalization_error?.message ||
      (invoice as any).payment_intent_error?.message ||
      "Card was declined or payment could not be completed";
    const attemptCount = invoice.attempt_count ?? 1;
    const nextAttempt = invoice.next_payment_attempt
      ? new Date(invoice.next_payment_attempt * 1000).toISOString()
      : null;

    const policy = await getBillingPolicy(supabase);

    await applyEvent(supabase, userId, event, {
      status: 'past_due',
      account_status: 'past_due',
      payment_failed_at: new Date().toISOString(),
      last_payment_error: String(reason).slice(0, 500),
    });

    const { data: failures, error: bumpErr } = await supabase.rpc(
      'billing_bump_failed_invoice_count', { _user_id: userId },
    );
    if (bumpErr) log("failed-invoice bump failed", { error: bumpErr.message });
    const failureCount = Number(failures ?? attemptCount) || attemptCount;

    // One grace window per run of failures; later retries never reopen it.
    await startGracePeriod(
      supabase, userId, DUNNING.graceDays,
      `Invoice payment failed — ${reason}`,
      {
        trigger: 'invoice_payment_failed',
        target_email: customer.email,
        attempt_count: attemptCount,
        failed_invoice_count: failureCount,
        invoice_url: invoice.hosted_invoice_url,
      },
    );
    const { data: subRow } = await supabase
      .from('subscriptions').select('grace_started_at').eq('user_id', userId).maybeSingle();
    const firstFailedAt = (subRow as any)?.grace_started_at ?? new Date().toISOString();
    const stage = dunningStage(firstFailedAt, attemptCount);

    if (stage === 'temporary_free') {
      await supabase.rpc('billing_downgrade_to_free', {
        _user_id: userId,
        _reason: 'Payment still failing after the grace day — temporarily on the free plan',
        _details: { trigger: 'dunning_temporary_free', target_email: customer.email, attempt_count: attemptCount },
      });
    }

    if (stage === 'final') {
      await finalizeFailedPayment(stripe, supabase, userId, customer.email,
        (invoice as any).subscription as string | null, attemptCount);
    }

    if (shouldAlertForFailure(attemptCount, stage)) {
      await logSystemAlert({
        category: "billing_payment_failed",
        severity: stage === 'final' ? "critical" : "error",
        message: stage === 'final'
          ? `Payment failed for ${customer.email} after ${attemptCount} attempts — subscription cancelled, account moved to the free plan`
          : `Payment failed for ${customer.email} — $${((invoice.amount_due ?? 0) / 100).toFixed(2)}. Paid access until ${graceEndsAt(firstFailedAt).slice(0, 16).replace('T', ' ')} UTC, then free until paid; permanent after ${recoveryEndsAt(firstFailedAt).slice(0, 10)}`,
        details: {
          email: customer.email,
          amount_due: (invoice.amount_due ?? 0) / 100,
          currency: invoice.currency,
          attempt_count: attemptCount,
          stage,
          reason,
          invoice_url: invoice.hosted_invoice_url,
          stripe_customer_id: invoice.customer,
          stripe_subscription_id: (invoice as any).subscription,
        },
        user_id: userId,
        related_entity: invoice.id,
      });
    }

    log("invoice.payment_failed handled", { customerId: customer.id, attemptCount, stage });
    return;
  }


  if (event.type === "invoice.payment_action_required") {
    const invoice = event.data.object as Stripe.Invoice;
    const customer = await stripe.customers.retrieve(invoice.customer as string) as Stripe.Customer;
    if (!customer.email) return;
    const userId = await findUserId(supabase, customer.email);
    await logSystemAlert({
      category: "billing_payment_action_required", severity: "error",
      message: `${customer.email} needs to authenticate their card (3DS) to complete payment`,
      details: {
        email: customer.email,
        amount_due: (invoice.amount_due ?? 0) / 100,
        invoice_url: invoice.hosted_invoice_url,
      },
      user_id: userId, related_entity: invoice.id,
    });
    return;
  }

  if (event.type === "charge.dispute.created") {
    const dispute = event.data.object as Stripe.Dispute;
    let email: string | null = null;
    let userId: string | null = null;
    try {
      const charge = await stripe.charges.retrieve(dispute.charge as string);
      const customerId = charge.customer as string | null;
      if (customerId) {
        const customer = await stripe.customers.retrieve(customerId) as Stripe.Customer;
        email = customer.email ?? null;
      }
      email = email ?? charge.billing_details?.email ?? null;
      if (email) userId = await findUserId(supabase, email);
    } catch (e) {
      log("dispute lookup failed", { error: String(e) });
    }
    await logSystemAlert({
      category: "billing_dispute", severity: "critical",
      message: `Chargeback opened${email ? ` by ${email}` : ''} — $${((dispute.amount ?? 0) / 100).toFixed(2)} (${dispute.reason})`,
      details: {
        email, amount: (dispute.amount ?? 0) / 100, reason: dispute.reason,
        status: dispute.status, charge_id: dispute.charge,
      },
      user_id: userId, related_entity: dispute.id,
    });
    return;
  }


  if (event.type === "invoice.paid") {
    const invoice = event.data.object as Stripe.Invoice;
    const subscriptionId = invoice.subscription as string;
    if (!subscriptionId) return;
    const sub = await stripe.subscriptions.retrieve(subscriptionId);
    const customerId = typeof invoice.customer === 'string' ? invoice.customer : invoice.customer?.id;
    const subscriptionCustomer = typeof sub.customer === 'string' ? sub.customer : sub.customer.id;
    if (!customerId || subscriptionCustomer !== customerId) throw new Error('Invoice subscription/customer mismatch');
    if (!isStripePaidStatus(sub.status)) return;
    const customer = await stripe.customers.retrieve(customerId) as Stripe.Customer;
    if (!customer.email) return;
    const userId = await findUserId(supabase, customer.email);
    if (!userId) throw new Error(`user not found for Stripe customer ${customer.id}`);
    const planDetails = stripePlanFor(sub.items.data, PRICE_TO_PLAN, PRODUCT_TO_PLAN);
    if (!planDetails) throw new Error('Unrecognized Stripe base plan');

    // Adding or removing a managed proxy mid-cycle bills a prorated invoice
    // with only proxy lines. It pays for the proxy, not a new plan period, so
    // it must not grant or roll over a month of credits.
    if (await isManagedProxyOnlyInvoice(stripe, invoice)) {
      log("invoice.paid for managed proxies only, plan untouched", { invoiceId: invoice.id });
      return;
    }

    // Monthly growth, pro, and agency roll unused credits forward. That add
    // has to happen on the locked row. Reading the balance here and sending
    // an absolute number let a second invoice, a top-up, or a search debit
    // commit in between and then get overwritten. Yearly plans replace the
    // balance with the plan allowance; that is a set, not a sum, and it is
    // also applied under the same lock.
    const rollover = !planDetails.isYearly
      && (planDetails.plan === 'growth' || planDetails.plan === 'pro' || planDetails.plan === 'agency');
    const period = getSubscriptionPeriod(sub);
    const result = await applyEvent(supabase, userId, event, {
      plan: planDetails.plan,
      previous_plan: null,
      stripe_customer_id: customerId,
      stripe_subscription_id: subscriptionId,
      search_credits_base: planDetails.credits,
      leads_limit: planDetails.leadsLimit,
      ...(rollover
        ? { search_credits_delta: planDetails.credits }
        : { search_credits_remaining: planDetails.credits }),
      daily_searches_used: 0,
      status: 'active',
      account_status: 'active',
      payment_failed_at: null,
      last_payment_error: null,
      credits_reset_at: toIsoUnix(period.endSec),
      current_period_start: toIsoUnix(period.startSec),
      current_period_end: toIsoUnix(period.endSec),
    });
    if (!result.applied) {
      log("invoice.paid not applied, skipping recovery", result);
      return;
    }
    await resetDunningState(supabase, userId);

    // Managed proxies: the period this invoice paid for renews the
    // workspace's held addresses at ProxyWing. Reported, never thrown, so a
    // proxy problem can't replay the plan side of this invoice.
    try {
      const renewal = await renewManagedProxiesForInvoice(supabase, sub, userId, invoice.id ?? event.id, period.endSec);
      if (renewal.failed > 0) {
        await logSystemAlert({
          category: "managed_proxy_renewal", severity: "error",
          message: `${renewal.failed} managed prox${renewal.failed === 1 ? "y" : "ies"} could not be renewed at ProxyWing (check the ProxyWing balance)`,
          details: { user_id: userId, invoice_id: invoice.id, renewed: renewal.renewed, failed: renewal.failed },
          related_entity: invoice.id,
        });
      }
    } catch (e) {
      log("managed proxy renewal failed", { error: e instanceof Error ? e.message : String(e) });
    }

    // Policy: a paid invoice clears the grace period and restores access.
    const policy = await getBillingPolicy(supabase);
    if (policy.autoResume.enabled && policy.autoResume.on_invoice_paid) {
      await autoResumeAccount(
        supabase, userId, customer.email,
        'Invoice paid — access restored automatically',
        {
          trigger: 'invoice_paid',
          amount_paid: (invoice.amount_paid ?? 0) / 100,
          currency: invoice.currency,
          invoice_url: invoice.hosted_invoice_url,
          stripe_customer_id: invoice.customer,
          stripe_subscription_id: subscriptionId,
        },
      );
    }
    log("invoice.paid apply", result);
    return;
  }


  if (event.type === "customer.subscription.deleted") {
    const sub = event.data.object as Stripe.Subscription;
    const customer = await stripe.customers.retrieve(sub.customer as string) as Stripe.Customer;
    if (!customer.email) return;
    const userId = await findUserId(supabase, customer.email);
    if (!userId) return;
    const result = await applyEvent(supabase, userId, event, {
      status: 'cancelled',
      account_status: 'cancelled',
      cancel_at_period_end: false,
      canceled_at: sub.canceled_at ? new Date(sub.canceled_at * 1000).toISOString() : new Date().toISOString(),
      trial_end_date: null,
    });
    log("subscription.deleted apply", result);

    // A cancelled subscription drops straight back to the free plan.
    const { error: downErr } = await supabase.rpc('billing_downgrade_to_free', {
      _user_id: userId,
      _reason: 'Subscription cancelled in Stripe — entitlements returned to the free plan',
      _details: {
        trigger: 'subscription_deleted',
        target_email: customer.email,
        stripe_subscription_id: sub.id,
        cancellation_reason: (sub.cancellation_details as any)?.reason ?? null,
      },
    });
    if (downErr) throw downErr;
    const { error: unlinkError } = await supabase.from('subscriptions')
      .update({ stripe_subscription_id: null }).eq('user_id', userId).eq('stripe_subscription_id', sub.id);
    if (unlinkError) throw unlinkError;
    await trackBusinessEvent(
      "subscription_cancelled",
      userId,
      {
        stripe_subscription_id: sub.id,
        cancellation_reason: (sub.cancellation_details as any)?.reason ?? null,
      },
      { email: customer.email, plan: "free" },
    );
    const dunningEnded = (sub.cancellation_details as any)?.comment === "Payment failed after the recovery window";
    if (!dunningEnded) await logSystemAlert({
      category: "billing_cancellation", severity: "critical",
      message: `${customer.email} cancelled — subscription ended and the account is now inactive`,
      details: {
        email: customer.email,
        stripe_customer_id: sub.customer,
        stripe_subscription_id: sub.id,
        cancellation_reason: (sub.cancellation_details as any)?.reason ?? null,
        cancellation_comment: (sub.cancellation_details as any)?.comment ?? null,
      },
      user_id: userId, related_entity: sub.id,
    });
    return;
  }


  log("unhandled event type, skipping", { type: event.type });
}
