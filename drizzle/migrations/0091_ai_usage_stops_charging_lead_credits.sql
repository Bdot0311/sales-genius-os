-- AI usage must not spend the customer's lead credits.
--
-- Mirrored to supabase/migrations/20261201170000_ai_usage_stops_charging_lead_credits.sql.
--
-- Reported by a user: three test searches for one lead each, and the balance
-- the dashboard calls "monthly prospect searches" had fallen from 1000 to 515.
-- He asked, reasonably, whether 1000 meant a thousand qualified leads or a
-- thousand names. It meant neither. 485 of them were model spend.
--
-- record_ai_usage() priced every AI call at one credit per $0.002 and
-- subtracted it from subscriptions.search_credits_remaining -- the same column
-- that pays for revealing a lead, and the same number the dashboard shows as
-- searches remaining. So ICP reasoning, agent chat, research and email drafting
-- all quietly ate the allowance the customer bought to reveal leads with, at
-- roughly 500 credits per dollar of inference.
--
-- The intended model is already implemented correctly on both the paths that
-- deal in leads: fetch-external-leads charges nothing on a paid plan ("Searching
-- is free on paid plans"), and enrich-lead charges exactly -1 per reveal with a
-- refund if the reveal fails. One credit, one lead. This function was the only
-- thing spending that balance on something that is not a lead.
--
-- It is also not the first bug this conflation has caused.
-- 20260906210000_fix_activation_funnel_truth.sql found that the activation
-- funnel counted "first search" from the search_transactions rows this function
-- writes, so generating one email marked a user as having searched. That was
-- repaired at the funnel; the source kept writing the rows.
--
-- So: the event is still recorded in full, because ai_usage_events.cost_usd is
-- the real cost figure and agent-mission-runner reads it for the per-day spend
-- ceiling. What stops is the balance deduction and the search_transactions
-- row. credits_charged is now 0 because nothing is charged, and saying
-- otherwise would put a number in the ledger that no balance reflects.
--
-- The signature is unchanged, so supabase/functions/_shared/ai-provider.ts
-- needs no edit. The FOR UPDATE lock is gone with the write it protected,
-- which also takes a row lock on subscriptions off the path of every model
-- call in the product.

CREATE OR REPLACE FUNCTION public.record_ai_usage(
  p_fn text,
  p_provider text,
  p_model text,
  p_prompt_tokens integer DEFAULT 0,
  p_completion_tokens integer DEFAULT 0,
  p_cost_usd numeric DEFAULT 0,
  p_user_id uuid DEFAULT NULL
)
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  -- Cost attribution only. Lead credits are spent by revealing a lead, in
  -- enrich-lead, and by a free-tier search, in fetch-external-leads. Nothing
  -- else may touch search_credits_remaining.
  INSERT INTO public.ai_usage_events (
    user_id, fn, provider, model, prompt_tokens, completion_tokens, cost_usd, credits_charged
  ) VALUES (
    p_user_id, p_fn, p_provider, p_model,
    COALESCE(p_prompt_tokens, 0), COALESCE(p_completion_tokens, 0),
    COALESCE(p_cost_usd, 0), 0
  );

  RETURN 0;
END;
$$;

REVOKE ALL ON FUNCTION public.record_ai_usage(text, text, text, integer, integer, numeric, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_ai_usage(text, text, text, integer, integer, numeric, uuid) TO service_role;
