-- Give one account back credits that the AI-usage bug took.
--
-- Use this when one account was drained by the AI-usage bug (fixed in
-- 0091_ai_usage_stops_charging_lead_credits) and you want to fix just that
-- account, or add back more than restore-credits-taken-by-ai-usage.sql does
-- (for example AI charges from before its last renewal, on a plan whose
-- credits roll over).
--
-- It only ever ADDS credits. The first version set the balance to the plan
-- allowance minus the leads taken, which threw away any top-up pack the
-- account had bought and recorded the whole balance as the refund amount.
--
-- The refund row it writes starts with the marker 'AI credit correction:', which
-- is the same marker restore-credits-taken-by-ai-usage.sql looks for, so
-- charges before this correction are not paid again there.
--
-- Set the email in both steps. Step 1 shows what the ledger says was taken;
-- step 2 adds CREDITS_TO_ADD, which defaults to this period's AI charges
-- that no correction has covered. Change it only if step 1 tells you to.
--
-- Run it in the Supabase SQL editor.

-- ---------------------------------------------------------------------------
-- STEP 1 -- who this is, and what the ledger says. Read before step 2.
-- ---------------------------------------------------------------------------
WITH target AS (
  SELECT u.id AS user_id, u.email
    FROM auth.users u
   WHERE lower(u.email) = lower('REPLACE_WITH_EMAIL')
), last_fix AS (
  SELECT t.user_id,
         COALESCE(max(r.created_at), '-infinity'::timestamptz) AS at
    FROM target t
    LEFT JOIN public.search_transactions r
      ON r.user_id = t.user_id AND r.type = 'refund' AND r.description LIKE 'AI credit correction:%'
   GROUP BY t.user_id
)
SELECT t.email,
       s.plan,
       s.search_credits_base                   AS plan_allowance,
       s.search_credits_remaining              AS balance_now,
       s.current_period_start                  AS period_started,
       COALESCE(SUM(-x.amount) FILTER (WHERE x.description LIKE 'AI usage:%' AND x.created_at > lf.at), 0)
                                               AS ai_credits_taken_since_last_fix,
       COALESCE(SUM(-x.amount) FILTER (WHERE x.description LIKE 'AI usage:%' AND x.created_at > lf.at
                                         AND x.created_at > COALESCE(s.current_period_start, s.credits_reset_at - interval '1 month')), 0)
                                               AS of_which_this_period_default_to_add,
       COUNT(*) FILTER (WHERE x.description NOT LIKE 'AI usage:%') AS real_lead_charges
  FROM target t
  JOIN last_fix lf ON lf.user_id = t.user_id
  JOIN public.subscriptions s ON s.user_id = t.user_id
  LEFT JOIN public.search_transactions x ON x.user_id = t.user_id AND x.type = 'usage'
 GROUP BY t.email, s.plan, s.search_credits_base, s.search_credits_remaining, s.current_period_start, s.credits_reset_at;

-- ---------------------------------------------------------------------------
-- STEP 2 -- add the credits. Uncomment, set the email, run once.
-- ---------------------------------------------------------------------------
-- BEGIN;
--
-- WITH target AS (
--   SELECT u.id AS user_id FROM auth.users u
--    WHERE lower(u.email) = lower('REPLACE_WITH_EMAIL')
-- ), last_fix AS (
--   SELECT t.user_id,
--          COALESCE(max(r.created_at), '-infinity'::timestamptz) AS at
--     FROM target t
--     LEFT JOIN public.search_transactions r
--       ON r.user_id = t.user_id AND r.type = 'refund' AND r.description LIKE 'AI credit correction:%'
--    GROUP BY t.user_id
-- ), settings AS (
--   -- CREDITS_TO_ADD: the AI charges this billing period that no correction
--   -- has covered yet. Replace the subquery with a number only if step 1
--   -- says otherwise (for example to add charges from before the renewal on
--   -- a plan whose credits roll over).
--   SELECT t.user_id,
--          GREATEST(0, COALESCE((
--            SELECT SUM(-x.amount) FROM public.search_transactions x
--             WHERE x.user_id = t.user_id AND x.type = 'usage'
--               AND x.description LIKE 'AI usage:%'
--               AND x.created_at > lf.at
--               AND x.created_at > COALESCE(s.current_period_start, s.credits_reset_at - interval '1 month', '-infinity'::timestamptz)
--          ), 0))::integer AS credits_to_add
--     FROM target t
--     JOIN last_fix lf ON lf.user_id = t.user_id
--     JOIN public.subscriptions s ON s.user_id = t.user_id
-- ), updated AS (
--   UPDATE public.subscriptions s
--      SET search_credits_remaining = COALESCE(s.search_credits_remaining, 0) + st.credits_to_add
--     FROM settings st
--    WHERE s.user_id = st.user_id
--      AND st.credits_to_add > 0
--   RETURNING s.user_id, st.credits_to_add, s.search_credits_remaining AS balance_after
-- )
-- INSERT INTO public.search_transactions (user_id, type, amount, balance_after, description)
-- SELECT user_id, 'refund', credits_to_add, balance_after,
--        'AI credit correction: added back ' || credits_to_add || ' credits AI usage took'
--   FROM updated;
--
-- COMMIT;

-- ---------------------------------------------------------------------------
-- STEP 3 -- confirm.
-- ---------------------------------------------------------------------------
-- SELECT u.email, s.plan, s.search_credits_base, s.search_credits_remaining
--   FROM auth.users u JOIN public.subscriptions s ON s.user_id = u.id
--  WHERE lower(u.email) = lower('REPLACE_WITH_EMAIL');
