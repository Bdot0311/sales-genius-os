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
-- Every charge left a row in search_transactions with description
-- 'AI usage: <fn>', so the amount owed to each account is exact. A compensating
-- row of type 'refund' is written for each one, which is also what makes this
-- safe to run twice: the second run finds nothing left to compensate.
--
-- Run it in the Supabase SQL editor.

-- ---------------------------------------------------------------------------
-- STEP 1 -- dry run. Read this before running step 2.
-- ---------------------------------------------------------------------------
WITH owed AS (
  SELECT t.user_id, SUM(-t.amount)::integer AS credits, COUNT(*)::integer AS charges
    FROM public.search_transactions t
   WHERE t.type = 'usage'
     AND t.description LIKE 'AI usage:%'
     AND NOT EXISTS (
       SELECT 1 FROM public.search_transactions r
        WHERE r.type = 'refund'
          AND r.description = 'Restored: AI usage never should have been charged'
          AND r.user_id = t.user_id
     )
   GROUP BY t.user_id
)
SELECT o.user_id,
       o.charges                        AS ai_calls_charged,
       o.credits                        AS credits_to_restore,
       s.search_credits_remaining       AS balance_now,
       s.search_credits_remaining + o.credits AS balance_after,
       s.plan
  FROM owed o
  JOIN public.subscriptions s ON s.user_id = o.user_id
 ORDER BY o.credits DESC;

-- ---------------------------------------------------------------------------
-- STEP 2 -- the restore. Uncomment and run once you are happy with step 1.
-- ---------------------------------------------------------------------------
-- BEGIN;
--
-- WITH owed AS (
--   SELECT t.user_id, SUM(-t.amount)::integer AS credits
--     FROM public.search_transactions t
--    WHERE t.type = 'usage'
--      AND t.description LIKE 'AI usage:%'
--      AND NOT EXISTS (
--        SELECT 1 FROM public.search_transactions r
--         WHERE r.type = 'refund'
--           AND r.description = 'Restored: AI usage never should have been charged'
--           AND r.user_id = t.user_id
--      )
--    GROUP BY t.user_id
-- ), updated AS (
--   UPDATE public.subscriptions s
--      SET search_credits_remaining = s.search_credits_remaining + o.credits
--     FROM owed o
--    WHERE s.user_id = o.user_id
--   RETURNING s.user_id, o.credits, s.search_credits_remaining AS balance_after
-- )
-- INSERT INTO public.search_transactions (user_id, type, amount, balance_after, description)
-- SELECT user_id, 'refund', credits, balance_after,
--        'Restored: AI usage never should have been charged'
--   FROM updated;
--
-- COMMIT;

-- ---------------------------------------------------------------------------
-- STEP 3 -- confirm. Should return no rows.
-- ---------------------------------------------------------------------------
-- SELECT t.user_id, SUM(-t.amount) AS still_owed
--   FROM public.search_transactions t
--  WHERE t.type = 'usage' AND t.description LIKE 'AI usage:%'
--    AND NOT EXISTS (
--      SELECT 1 FROM public.search_transactions r
--       WHERE r.type = 'refund'
--         AND r.description = 'Restored: AI usage never should have been charged'
--         AND r.user_id = t.user_id)
--  GROUP BY t.user_id;
