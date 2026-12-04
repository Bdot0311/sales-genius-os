-- Three fixes found reviewing the week's changes on 2026-12-04.
--
-- Mirrored to supabase/migrations/20261204190000_restore_training_consent_and_skill_upsert.sql.
--
-- 1. training_examples lost its consent filter.
--    20261121100000_outcome_consent.sql made the view the single place consent
--    is enforced (JOIN profiles ... outcome_consent IS TRUE). 0096 recreated the
--    view from the earlier definition and dropped that join, so the admin
--    Dataset readiness counts and CSV export include outcomes from customers
--    who answered "No" or were never asked. The view keeps its columns, so
--    CREATE OR REPLACE is enough and the existing grants stay.
--    outcome_consent_summary() was never journaled either, so
--    admin-dataset-readiness's rpc call fails; it is installed here unchanged.
--
-- 2. Rewriting an existing custom skill fails at the plan cap.
--    Both save paths upsert on (user_id, slug). Postgres fires BEFORE INSERT
--    row triggers for INSERT ... ON CONFLICT DO UPDATE even when the row
--    becomes an update, and NEW.id is a fresh uuid, so the count excluded
--    nothing: a Starter account with 3 skills could not edit any of them.
--
-- 3. The sign-up burst cap blocked accounts created for paying customers.
--    guard_bot_signup (0102) counts sign-ups per company domain per hour and
--    fires on admin createUser too, so the Stripe checkout path could fail to
--    create an account for someone who had already paid. Accounts that arrive
--    already confirmed (admin-created after checkout, or Google sign-in) skip
--    the burst count; the domain blocklist still applies to everyone.

CREATE OR REPLACE VIEW public.training_examples WITH (security_invoker = true) AS
WITH groups AS (
  SELECT se.user_id, se.lead_id, se.sequence_id, min(se.sent_at) AS first_sent_at, max(se.sent_at) AS last_sent_at,
    count(*) AS touches, array_agg(se.id) AS send_ids
  FROM public.sent_emails se WHERE se.status = 'sent' AND se.sent_at IS NOT NULL AND se.lead_id IS NOT NULL
  GROUP BY se.user_id, se.lead_id, se.sequence_id),
first_touch AS (
  SELECT DISTINCT ON (se.user_id, se.lead_id, se.sequence_id)
    se.id AS send_id, se.user_id, se.lead_id, se.sequence_id, se.enrollment_id, se.snapshot_id, se.sent_at,
    se.send_hour_local, se.send_weekday, se.variant_id, se.subject_word_count, se.body_word_count,
    se.has_question_cta, se.has_link, se.personalization_type, se.quality_checker_score,
    se.ai_generated, se.user_edited, se.edit_ratio, se.sent_by, se.agent_tier
  FROM public.sent_emails se
  WHERE se.status = 'sent' AND se.sent_at IS NOT NULL AND se.lead_id IS NOT NULL AND se.snapshot_id IS NOT NULL
    AND (se.sequence_step IS NULL OR se.sequence_step = 1)
  ORDER BY se.user_id, se.lead_id, se.sequence_id, se.sent_at ASC)
SELECT ft.send_id, ft.user_id, ft.lead_id, ft.sequence_id, ft.enrollment_id, ft.snapshot_id, ft.sent_at, g.touches, g.last_sent_at,
  s.icp_fit, s.icp_fit_confidence, s.buying_intent, s.buying_intent_confidence,
  s.email_priority, s.send_recommendation, s.send_recommendation_confidence, s.fit_score, s.intent_score, s.signal_score,
  s.seniority, s.department, s.company_size_band, s.industry, s.country, s.email_verification_status, s.source, s.tier,
  s.signal_types, s.strongest_signal_type, s.signal_recency_days, s.signal_count, s.scorer, s.scorer_version,
  (s.scorer_version = 'backfill') AS is_backfilled,
  ft.send_hour_local, ft.send_weekday, ft.variant_id, ft.subject_word_count, ft.body_word_count, ft.has_question_cta, ft.has_link,
  ft.personalization_type, ft.quality_checker_score, ft.ai_generated, ft.user_edited, ft.edit_ratio, ft.sent_by, ft.agent_tier,
  CASE WHEN ev.bounced THEN 'bounced' WHEN ev.unsubscribed THEN 'unsubscribed' WHEN ev.positives > 0 THEN 'positive'
       WHEN ev.human_replies > 0 THEN 'negative_reply' ELSE 'no_reply' END AS outcome,
  ev.positives, ev.human_replies, ev.labelled, ev.human_labelled, ev.unlabelled_replies,
  (ev.bounced OR ev.unsubscribed OR ev.human_replies > 0 OR COALESCE(enr.status, '') IN ('completed', 'stopped')
    OR g.last_sent_at < now() - make_interval(days => public.outcome_silence_days())) AS is_final
FROM first_touch ft
JOIN groups g ON g.user_id = ft.user_id AND g.lead_id = ft.lead_id AND g.sequence_id IS NOT DISTINCT FROM ft.sequence_id
-- Consent, enforced once for every consumer of this view (restored; 0096 dropped it).
JOIN public.profiles consenting ON consenting.id = ft.user_id AND consenting.outcome_consent IS TRUE
JOIN public.lead_feature_snapshots s ON s.id = ft.snapshot_id
LEFT JOIN public.sequence_enrollments enr ON enr.id = ft.enrollment_id
LEFT JOIN LATERAL (
  SELECT COALESCE(bool_or(b.sent_email_id IS NOT NULL), false) AS bounced,
    COALESCE(bool_or(o.email IS NOT NULL), false) AS unsubscribed,
    count(*) FILTER (WHERE r.label IN ('positive','interested_later','referral','meeting_booked')) AS positives,
    count(*) FILTER (WHERE r.label IS NOT NULL AND r.label NOT IN ('out_of_office','auto_reply')) AS human_replies,
    count(r.label) AS labelled,
    count(*) FILTER (WHERE r.labeled_by IN ('user','agent')) AS human_labelled,
    count(*) FILTER (WHERE ra.id IS NOT NULL AND r.label IS NULL) AS unlabelled_replies
  FROM unnest(g.send_ids) AS gs(send_id)
  LEFT JOIN public.reply_analysis ra ON ra.sent_email_id = gs.send_id
  LEFT JOIN public.reply_labels_resolved r ON r.reply_analysis_id = ra.id
  LEFT JOIN public.bounce_events b ON b.sent_email_id = gs.send_id AND b.bounce_type IN ('hard','block')
  LEFT JOIN public.sent_emails se2 ON se2.id = gs.send_id
  LEFT JOIN public.email_optouts o ON o.user_id = se2.user_id AND lower(o.email) = lower(se2.to_email)
) ev ON TRUE;

REVOKE ALL ON public.training_examples FROM PUBLIC, anon, authenticated;
GRANT SELECT ON public.training_examples TO service_role;

CREATE OR REPLACE FUNCTION public.outcome_consent_summary()
RETURNS jsonb
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  WITH owners AS (
    SELECT
      count(*) FILTER (WHERE outcome_consent IS TRUE)  AS agreed,
      count(*) FILTER (WHERE outcome_consent IS FALSE) AS declined,
      count(*) FILTER (WHERE outcome_consent IS NULL)  AS not_asked
    FROM public.profiles
  ),
  withheld AS (
    SELECT count(*) AS first_touches
    FROM public.sent_emails se
    JOIN public.profiles p ON p.id = se.user_id
    WHERE se.status = 'sent' AND se.sent_at IS NOT NULL AND se.lead_id IS NOT NULL
      AND se.snapshot_id IS NOT NULL
      AND (se.sequence_step IS NULL OR se.sequence_step = 1)
      AND p.outcome_consent IS NOT TRUE
  )
  SELECT jsonb_build_object(
    'agreed',             owners.agreed,
    'declined',           owners.declined,
    'not_asked',          owners.not_asked,
    'withheld_sends',     withheld.first_touches
  )
  FROM owners, withheld;
$$;

REVOKE ALL ON FUNCTION public.outcome_consent_summary() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.outcome_consent_summary() TO service_role;

CREATE OR REPLACE FUNCTION public.enforce_custom_skill_limit()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_plan text;
  v_limit integer;
  v_count integer;
  v_admin boolean := false;
BEGIN
  IF to_regtype('public.app_role') IS NOT NULL
     AND to_regprocedure('public.has_role(uuid, public.app_role)') IS NOT NULL THEN
    EXECUTE 'SELECT public.has_role($1, ''admin''::public.app_role)'
      INTO v_admin USING NEW.user_id;
    IF COALESCE(v_admin, false) THEN
      RETURN NEW;
    END IF;
  END IF;

  PERFORM pg_advisory_xact_lock(hashtextextended('custom-skills:' || NEW.user_id::text, 0));

  -- An upsert that rewrites an existing slug is an edit, not a new skill.
  IF EXISTS (
    SELECT 1 FROM public.agent_skills
     WHERE user_id = NEW.user_id AND slug = NEW.slug AND id IS DISTINCT FROM NEW.id
  ) THEN
    RETURN NEW;
  END IF;

  SELECT s.plan::text INTO v_plan
    FROM public.subscriptions s WHERE s.user_id = NEW.user_id LIMIT 1;

  v_limit := public.custom_skill_limit(v_plan);
  IF v_limit < 0 THEN
    RETURN NEW;
  END IF;

  SELECT count(*)::integer INTO v_count
    FROM public.agent_skills
   WHERE user_id = NEW.user_id AND id IS DISTINCT FROM NEW.id;

  IF v_count >= v_limit THEN
    RAISE EXCEPTION 'CUSTOM_SKILL_LIMIT limit=%', v_limit
      USING ERRCODE = 'P0402',
            DETAIL = format('CUSTOM_SKILL_LIMIT limit=%s', v_limit),
            HINT = 'Delete a custom skill or upgrade to write another.';
  END IF;

  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.guard_bot_signup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d text; recent int;
BEGIN
  IF NEW.email IS NULL THEN RETURN NEW; END IF;
  d := lower(split_part(NEW.email, '@', 2));
  IF EXISTS (SELECT 1 FROM public.blocked_signup_domains b WHERE d = b.domain OR d LIKE '%.' || b.domain) THEN
    RAISE EXCEPTION 'Sign-ups from this email domain are not allowed';
  END IF;
  -- Already-confirmed rows are created by the backend after a paid checkout
  -- (admin createUser with email_confirm) or by Google sign-in. Neither is
  -- the scripted burst this cap is for, and refusing a paid checkout's
  -- account leaves a customer charged with no way in.
  IF NEW.email_confirmed_at IS NOT NULL THEN RETURN NEW; END IF;
  IF d NOT IN ('gmail.com','googlemail.com','outlook.com','hotmail.com','live.com','yahoo.com','icloud.com','me.com','proton.me','protonmail.com','aol.com') THEN
    SELECT count(*) INTO recent FROM auth.users u
      WHERE lower(split_part(u.email,'@',2)) = d AND u.created_at > now() - interval '1 hour';
    IF recent >= 5 THEN
      RAISE EXCEPTION 'Too many sign-ups from this email domain, try again later';
    END IF;
  END IF;
  RETURN NEW;
END $$;
REVOKE EXECUTE ON FUNCTION public.guard_bot_signup() FROM public, anon, authenticated;
