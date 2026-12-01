-- Put one account's lead credits back to what its real usage justifies.
--
-- Use this when an account was drained by the AI-usage bug (fixed in
-- 0091_ai_usage_stops_charging_lead_credits) and you want its balance to
-- reflect the leads it actually took, rather than restoring the exact charges.
-- The broader, ledger-exact version is restore-credits-taken-by-ai-usage.sql.
--
-- The refund row it writes starts with the marker 'AI credit correction:', which
-- is the same marker restore-credits-taken-by-ai-usage.sql looks for, so an
-- account corrected here is skipped there rather than being paid twice.
--
-- Set the two values at the top. LEADS_TAKEN is how many leads the account
-- genuinely got; the dry run shows the number the ledger knows about, so run
-- step 1 before deciding.
--
-- Run it in the Supabase SQL editor.

-- ---------------------------------------------------------------------------
-- STEP 1 -- who this is, and what the ledger says. Read before step 2.
-- ---------------------------------------------------------------------------
WITH target AS (
  SELECT u.id AS user_id, u.email
    FROM auth.users u
   WHERE lower(u.email) = lower('REPLACE_WITH_EMAIL')
)
SELECT t.email,
       s.plan,
       s.search_credits_base                   AS plan_allowance,
       s.search_credits_remaining              AS balance_now,
       COUNT(*) FILTER (WHERE x.description LIKE 'AI usage:%')        AS ai_charges,
       COALESCE(SUM(-x.amount) FILTER (WHERE x.description LIKE 'AI usage:%'), 0) AS credits_taken_by_ai,
       COUNT(*) FILTER (WHERE x.type = 'usage' AND x.description NOT LIKE 'AI usage:%') AS real_lead_charges
  FROM target t
  JOIN public.subscriptions s ON s.user_id = t.user_id
  LEFT JOIN public.search_transactions x ON x.user_id = t.user_id AND x.type = 'usage'
 GROUP BY t.email, s.plan, s.search_credits_base, s.search_credits_remaining;

-- ---------------------------------------------------------------------------
-- STEP 2 -- set the balance. Uncomment, set both values, run once.
-- ---------------------------------------------------------------------------
-- BEGIN;
--
-- WITH target AS (
--   SELECT u.id AS user_id FROM auth.users u
--    WHERE lower(u.email) = lower('REPLACE_WITH_EMAIL')
-- ), settings AS (
--   SELECT 3::integer AS leads_taken          -- <= leads the account really got
-- ), updated AS (
--   UPDATE public.subscriptions s
--      SET search_credits_remaining = GREATEST(0, s.search_credits_base - st.leads_taken)
--     FROM target t, settings st
--    WHERE s.user_id = t.user_id
--   RETURNING s.user_id,
--             s.search_credits_remaining AS balance_after,
--             st.leads_taken
-- )
-- INSERT INTO public.search_transactions (user_id, type, amount, balance_after, description)
-- SELECT user_id, 'refund', balance_after, balance_after,
--        'AI credit correction: set to allowance minus '
--          || leads_taken || ' leads actually taken'
--   FROM updated;
--
-- COMMIT;

-- ---------------------------------------------------------------------------
-- STEP 3 -- confirm.
-- ---------------------------------------------------------------------------
-- SELECT u.email, s.plan, s.search_credits_base, s.search_credits_remaining
--   FROM auth.users u JOIN public.subscriptions s ON s.user_id = u.id
--  WHERE lower(u.email) = lower('REPLACE_WITH_EMAIL');
