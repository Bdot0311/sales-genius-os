-- Give back the lead credits that AI usage took.
--
-- Until 0091_ai_usage_stops_charging_lead_credits, record_ai_usage() priced
-- every model call at one credit per $0.002 and subtracted it from
-- subscriptions.search_credits_remaining -- the balance that pays for
-- revealing a lead. A user who ran three one-lead searches watched 1000 become
-- 515, because the ICP reasoning around those searches cost about a dollar of
-- inference.
--
-- The migration stops it happening again. This gives back what was already
-- taken. It is deliberately NOT part of the migration: it changes customer
-- balances, so it should be run by a person who has read the dry run first.
--
-- What it gives back, and why not more:
--   * Only AI charges made since the account's balance was last set from
--     scratch, which is the start of its current billing period (or, for an
--     account with no Stripe period, the start of its current credit month).
--     A renewal or a plan change sets the balance to the plan's allowance,
--     which already undid any AI charge from before it. Refunding those too
--     is what over-credited accounts in the first version of this script.
--   * Only charges made after the account's last correction, so running it
--     twice, or after set-one-account-credits.sql, pays nothing twice.
--   * It ADDS to the balance. Top-up packs bought in the meantime stay.
--   * Every restore writes a 'refund' row in search_transactions starting
--     'AI credit correction:', with the amount actually added.
-- An account whose credits roll over may have lost a little more in an
-- earlier period than this restores. The dry run shows that amount on its
-- own so it can be added by hand with set-one-account-credits.sql.
--
-- Run it in the Supabase SQL editor.

-- ---------------------------------------------------------------------------
-- STEP 1 -- dry run. Read this before running step 2.
-- ---------------------------------------------------------------------------
WITH since AS (
  SELECT s.user_id,
         COALESCE(s.current_period_start, s.credits_reset_at - interval '1 month', '-infinity'::timestamptz) AS period_start,
         COALESCE((
           SELECT max(r.created_at) FROM public.search_transactions r
            WHERE r.user_id = s.user_id
              AND r.type = 'refund'
              AND r.description LIKE 'AI credit correction:%'
         ), '-infinity'::timestamptz) AS last_fix
    FROM public.subscriptions s
), charges AS (
  SELECT t.user_id,
         COALESCE(SUM(-t.amount) FILTER (WHERE t.created_at > GREATEST(si.period_start, si.last_fix)), 0)::integer AS this_period,
         COALESCE(SUM(-t.amount) FILTER (WHERE t.created_at <= si.period_start), 0)::integer                     AS earlier,
         COUNT(*) FILTER (WHERE t.created_at > GREATEST(si.period_start, si.last_fix))::integer                  AS calls
    FROM public.search_transactions t
    JOIN since si ON si.user_id = t.user_id
   WHERE t.type = 'usage'
     AND t.description LIKE 'AI usage:%'
   GROUP BY t.user_id
)
SELECT c.user_id,
       s.plan,
       c.calls                                  AS ai_calls_to_refund,
       c.this_period                            AS credits_to_restore,
       c.earlier                                AS taken_before_this_period_not_restored,
       s.search_credits_remaining               AS balance_now,
       s.search_credits_remaining + c.this_period AS balance_after
  FROM charges c
  JOIN public.subscriptions s ON s.user_id = c.user_id
 WHERE c.this_period > 0 OR c.earlier > 0
 ORDER BY c.this_period DESC;

-- ---------------------------------------------------------------------------
-- STEP 2 -- the restore. Uncomment and run once you are happy with step 1.
-- ---------------------------------------------------------------------------
-- BEGIN;
--
-- WITH since AS (
--   SELECT s.user_id,
--          GREATEST(
--            COALESCE(s.current_period_start, s.credits_reset_at - interval '1 month', '-infinity'::timestamptz),
--            COALESCE((
--              SELECT max(r.created_at) FROM public.search_transactions r
--               WHERE r.user_id = s.user_id
--                 AND r.type = 'refund'
--                 AND r.description LIKE 'AI credit correction:%'
--            ), '-infinity'::timestamptz)
--          ) AS reset_at
--     FROM public.subscriptions s
-- ), owed AS (
--   SELECT t.user_id, SUM(-t.amount)::integer AS credits
--     FROM public.search_transactions t
--     JOIN since si ON si.user_id = t.user_id
--    WHERE t.type = 'usage'
--      AND t.description LIKE 'AI usage:%'
--      AND t.created_at > si.reset_at
--    GROUP BY t.user_id
--   HAVING SUM(-t.amount) > 0
-- ), updated AS (
--   UPDATE public.subscriptions s
--      SET search_credits_remaining = COALESCE(s.search_credits_remaining, 0) + o.credits
--     FROM owed o
--    WHERE s.user_id = o.user_id
--   RETURNING s.user_id, o.credits, s.search_credits_remaining AS balance_after
-- )
-- INSERT INTO public.search_transactions (user_id, type, amount, balance_after, description)
-- SELECT user_id, 'refund', credits, balance_after,
--        'AI credit correction: restored the credits AI usage took this period'
--   FROM updated;
--
-- COMMIT;

-- ---------------------------------------------------------------------------
-- STEP 3 -- confirm. Run step 1 again: credits_to_restore should be 0 for
-- every account.
-- ---------------------------------------------------------------------------
