// Shared system alert logger for edge functions.
// Writes to public.system_alerts (admin-visible) and, for severity >= 'error',
// triggers an email to the configured support inbox via send-system-alert.

import { createClient } from "https://esm.sh/@supabase/supabase-js@2.57.2";

import {
  ALERT_EMAIL_COOLDOWN_MS,
  alertWindowStart,
  shouldSendAlertEmail,
  type AlertSeverity,
} from "./alert-throttle.ts";

export { ALERT_EMAIL_COOLDOWN_MS, shouldSendAlertEmail };
export type { AlertSeverity };

export interface AlertInput {
  category:
    | "stripe_webhook_failure"
    | "stripe_plan_mismatch"
    | "outreach_send_limit"
    | "outreach_send_error"
    | string;
  severity?: AlertSeverity;
  message: string;
  details?: Record<string, unknown>;
  user_id?: string | null;
  related_entity?: string | null;
}

export async function logSystemAlert(input: AlertInput): Promise<void> {
  const url = Deno.env.get("SUPABASE_URL");
  const key = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!url || !key) {
    console.error("[ALERTS] Missing Supabase env, cannot persist alert", input);
    return;
  }

  const severity: AlertSeverity = input.severity ?? "warning";
  const supabase = createClient(url, key, { auth: { persistSession: false } });

  let insertedId: string | null = null;
  let insertedAt: string | null = null;
  try {
    const { data, error } = await supabase.from("system_alerts").insert({
      category: input.category,
      severity,
      message: input.message.slice(0, 2000),
      details: input.details ?? {},
      user_id: input.user_id ?? null,
      related_entity: input.related_entity ?? null,
    }).select("id, created_at").maybeSingle();
    if (error) {
      console.error("[ALERTS] Failed to insert system_alert", error);
    }
    insertedId = data?.id ? String(data.id) : null;
    insertedAt = data?.created_at ? String(data.created_at) : null;
  } catch (err) {
    console.error("[ALERTS] Exception inserting system_alert", err);
  }

  // One mail per category, per account, per window. The row above is always
  // written. Scoped by account because send-system-alert keys billing mail
  // per customer: a second customer's failed payment must not be swallowed
  // because the first one's mailed. Windows are fixed buckets (see
  // alertWindowStart) so a category that keeps firing still mails once each.
  let othersInWindow: number | null = null;
  if (severity === "error" || severity === "critical") {
    try {
      let q = supabase
        .from("system_alerts")
        .select("id", { count: "exact", head: true })
        .eq("category", input.category)
        .in("severity", ["error", "critical"])
        .gte("created_at", new Date(alertWindowStart(Date.now())).toISOString());
      q = input.user_id ? q.eq("user_id", input.user_id) : q.is("user_id", null);
      // Only rows written before this one, so of two simultaneous first
      // alerts the earlier one mails instead of each silencing the other.
      if (insertedAt) q = q.lt("created_at", insertedAt);
      else if (insertedId) q = q.neq("id", insertedId);
      const { count, error } = await q;
      othersInWindow = error ? null : (count ?? 0);
    } catch {
      othersInWindow = null;
    }
  }

  if (shouldSendAlertEmail(severity, othersInWindow)) {
    try {
      await supabase.functions.invoke("send-system-alert", {
        body: {
          category: input.category,
          severity,
          message: input.message,
          details: input.details ?? {},
        },
      });
    } catch (err) {
      console.error("[ALERTS] Failed to invoke send-system-alert", err);
    }
  }
}
