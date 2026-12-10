/**
 * Reads, writes and refreshes a user's signal plan.
 *
 * The plan is rewritten only when the user's own description of their offer
 * changes (tracked by `offer_hash`), so a daily scan costs no model call. When
 * the offer is unknown the row says `needs_offer` and holds no plan: the
 * finder stops there and the app asks the user what they sell.
 */
import { aiFetch, AI_SMART } from "./ai-provider.ts";
import {
  collectOffer,
  offerHash,
  offerIsKnown,
  parsePlan,
  PLAN_SYSTEM_PROMPT,
  type SignalPlan,
} from "./signal-plan.ts";

export type PlanState =
  | { status: "ready"; plan: SignalPlan; offer_hash: string }
  | { status: "needs_offer" }
  | { status: "failed"; reason: string };

export async function readOffer(admin: any, userId: string): Promise<string> {
  const [{ data: profile }, { data: icps }, { data: briefs }] = await Promise.all([
    admin.from("profiles").select("company_name, business_description").eq("id", userId).maybeSingle(),
    admin.from("icp_profiles").select("*").eq("user_id", userId).order("updated_at", { ascending: false }).limit(3),
    admin.from("campaign_briefs").select("offer").eq("user_id", userId).order("updated_at", { ascending: false }).limit(3),
  ]);
  return collectOffer({ profile, icps: icps ?? [], briefs: briefs ?? [] });
}

/**
 * The user's current plan, rewritten first if their offer changed.
 *
 * `force` rewrites even when the offer is unchanged, for the "Rebuild" button.
 */
export async function ensurePlan(admin: any, userId: string, opts: { force?: boolean } = {}): Promise<PlanState> {
  const offer = await readOffer(admin, userId);
  if (!offerIsKnown(offer)) {
    await admin.from("signal_plans").upsert(
      { user_id: userId, status: "needs_offer", plan: null, offer_hash: null, error: null, updated_at: new Date().toISOString() },
      { onConflict: "user_id" },
    );
    return { status: "needs_offer" };
  }
  const hash = await offerHash(offer);
  if (!opts.force) {
    const { data: row } = await admin
      .from("signal_plans").select("status, plan, offer_hash").eq("user_id", userId).maybeSingle();
    const stored = row?.status === "ready" && row.offer_hash === hash ? parsePlan(row.plan) : null;
    if (stored) return { status: "ready", plan: stored, offer_hash: hash };
  }

  let plan: SignalPlan | null = null;
  try {
    const res = await aiFetch("signal-plan", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        model: AI_SMART,
        temperature: 0.2,
        messages: [
          { role: "system", content: PLAN_SYSTEM_PROMPT },
          // The offer is the user's own words, passed as data to plan from.
          { role: "user", content: `What the seller sells:\n<offer>\n${offer}\n</offer>` },
        ],
      }),
    }, { fn: "signal-plan", userId });
    if (res.ok) {
      const data = await res.json();
      plan = parsePlan(data?.choices?.[0]?.message?.content ?? "");
    }
  } catch (e) {
    console.error("[signal-plan] model call failed:", e instanceof Error ? e.message : e);
  }

  if (!plan) {
    const reason = "Could not work out signals from your offer. Try again, or add more detail about what you sell.";
    await admin.from("signal_plans").upsert(
      { user_id: userId, status: "failed", error: reason, updated_at: new Date().toISOString() },
      { onConflict: "user_id" },
    );
    return { status: "failed", reason };
  }

  await admin.from("signal_plans").upsert(
    { user_id: userId, status: "ready", plan, offer_hash: hash, error: null, updated_at: new Date().toISOString() },
    { onConflict: "user_id" },
  );
  return { status: "ready", plan, offer_hash: hash };
}
