CREATE TABLE IF NOT EXISTS public.lead_feature_snapshots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL,
  lead_id uuid REFERENCES public.leads(id) ON DELETE SET NULL,
  campaign_id uuid, icp_profile_id uuid,
  captured_at timestamptz NOT NULL DEFAULT now(),
  icp_fit text, icp_fit_confidence numeric, buying_intent text, buying_intent_confidence numeric,
  email_priority text, email_priority_confidence numeric,
  send_recommendation text, send_recommendation_confidence numeric,
  fit_score numeric, intent_score numeric, signal_score numeric,
  seniority text, department text, company_size_band text, industry text, country text,
  email_verification_status text, source text, tier text,
  signal_types text[], strongest_signal_type text, signal_recency_days int, signal_count int,
  features_raw jsonb, scorer text, scorer_version text
);
REVOKE ALL ON TABLE public.lead_feature_snapshots FROM PUBLIC, anon, authenticated;
GRANT SELECT ON TABLE public.lead_feature_snapshots TO authenticated;
GRANT ALL ON TABLE public.lead_feature_snapshots TO service_role;
CREATE INDEX IF NOT EXISTS idx_lfs_user ON public.lead_feature_snapshots(user_id);
CREATE INDEX IF NOT EXISTS idx_lfs_lead ON public.lead_feature_snapshots(lead_id);
CREATE INDEX IF NOT EXISTS idx_lfs_captured ON public.lead_feature_snapshots(captured_at DESC);
ALTER TABLE public.lead_feature_snapshots ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own feature snapshots" ON public.lead_feature_snapshots;
CREATE POLICY "Users can view own feature snapshots" ON public.lead_feature_snapshots FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);
CREATE OR REPLACE FUNCTION public.lead_feature_snapshots_immutable() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN RAISE EXCEPTION 'lead_feature_snapshots is append-only (attempted %)', TG_OP; END; $$;
DROP TRIGGER IF EXISTS trg_lfs_immutable ON public.lead_feature_snapshots;
CREATE TRIGGER trg_lfs_immutable BEFORE UPDATE OR DELETE ON public.lead_feature_snapshots FOR EACH ROW EXECUTE FUNCTION public.lead_feature_snapshots_immutable();

ALTER TABLE public.sent_emails
  ADD COLUMN IF NOT EXISTS snapshot_id uuid REFERENCES public.lead_feature_snapshots(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS send_hour_local int, ADD COLUMN IF NOT EXISTS send_weekday int,
  ADD COLUMN IF NOT EXISTS variant_id text, ADD COLUMN IF NOT EXISTS subject_word_count int,
  ADD COLUMN IF NOT EXISTS body_word_count int, ADD COLUMN IF NOT EXISTS has_question_cta boolean,
  ADD COLUMN IF NOT EXISTS has_link boolean, ADD COLUMN IF NOT EXISTS personalization_type text,
  ADD COLUMN IF NOT EXISTS quality_checker_score numeric, ADD COLUMN IF NOT EXISTS ai_generated boolean,
  ADD COLUMN IF NOT EXISTS user_edited boolean, ADD COLUMN IF NOT EXISTS edit_ratio numeric,
  ADD COLUMN IF NOT EXISTS sent_by text, ADD COLUMN IF NOT EXISTS agent_tier text;
CREATE INDEX IF NOT EXISTS idx_sent_emails_snapshot ON public.sent_emails(snapshot_id);

CREATE OR REPLACE FUNCTION public.outcome_seniority_band(p_raw text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE
    WHEN p_raw IS NULL OR btrim(p_raw) = '' THEN 'unknown'
    WHEN lower(p_raw) ~ '(founder|co-?founder|owner|proprietor)' THEN 'founder'
    WHEN lower(p_raw) ~ '(chief|c-?level|^c[a-z]o$|cxo|president|partner)' THEN 'c_level'
    WHEN lower(p_raw) ~ '(vice ?president|^vp|svp|evp|head of)' THEN 'vp'
    WHEN lower(p_raw) ~ 'director' THEN 'director'
    WHEN lower(p_raw) ~ '(manager|lead|supervisor)' THEN 'manager'
    ELSE 'ic' END; $$;
CREATE OR REPLACE FUNCTION public.outcome_company_size_band(p_employees int, p_raw text) RETURNS text LANGUAGE sql IMMUTABLE SET search_path = public AS $$
  SELECT CASE
    WHEN p_employees IS NOT NULL AND p_employees > 0 THEN CASE
      WHEN p_employees <= 10 THEN '1-10' WHEN p_employees <= 50 THEN '11-50'
      WHEN p_employees <= 200 THEN '51-200' WHEN p_employees <= 1000 THEN '201-1000' ELSE '1000+' END
    WHEN p_raw IS NULL OR btrim(p_raw) = '' THEN 'unknown'
    WHEN p_raw ~ '^\s*(1-10|11-50|51-200|201-1000|1000\+)\s*$' THEN btrim(p_raw)
    ELSE 'unknown' END; $$;

CREATE OR REPLACE FUNCTION public.capture_send_snapshot(p_sent_email_id uuid, p_user_id uuid, p_copy jsonb DEFAULT '{}'::jsonb, p_scorer_version text DEFAULT NULL)
RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $capture$
DECLARE v_lead_id uuid; v_sent_at timestamptz; v_snapshot_id uuid;
BEGIN
  SELECT lead_id, COALESCE(sent_at, now()) INTO v_lead_id, v_sent_at FROM public.sent_emails WHERE id = p_sent_email_id AND user_id = p_user_id;
  IF NOT FOUND THEN RETURN NULL; END IF;
  SELECT snapshot_id INTO v_snapshot_id FROM public.sent_emails WHERE id = p_sent_email_id;
  IF v_snapshot_id IS NOT NULL THEN RETURN v_snapshot_id; END IF;
  INSERT INTO public.lead_feature_snapshots (
    user_id, lead_id, campaign_id, captured_at, icp_fit, icp_fit_confidence, buying_intent, buying_intent_confidence,
    email_priority, email_priority_confidence, send_recommendation, send_recommendation_confidence,
    fit_score, intent_score, signal_score, seniority, department, company_size_band, industry, country,
    email_verification_status, source, tier, signal_types, strongest_signal_type, signal_recency_days, signal_count,
    features_raw, scorer, scorer_version)
  SELECT p_user_id, l.id, d.campaign_id, v_sent_at,
    d.icp_fit, d.icp_fit_confidence, d.buying_intent, d.buying_intent_confidence,
    d.email_priority, d.email_priority_confidence, d.send_recommendation, d.send_recommendation_confidence,
    l.fit_score, l.intent_score, l.signal_score,
    public.outcome_seniority_band(COALESCE(l.seniority, l.job_title)), l.department,
    public.outcome_company_size_band(l.employee_count, l.company_size), l.industry, l.country,
    l.email_verification_status, l.source, l.tier, sig.types, sig.strongest,
    CASE WHEN l.signal_date IS NULL THEN NULL ELSE GREATEST(0, (v_sent_at::date - l.signal_date::date)) END,
    COALESCE(sig.cnt, 0),
    jsonb_strip_nulls(jsonb_build_object('input_snapshot', d.input_snapshot, 'input_fingerprint', d.input_fingerprint,
      'cta_strategy', d.cta_strategy, 'subject_strategy', d.subject_strategy, 'sequence_length', d.sequence_length,
      'follow_up_timing', d.follow_up_timing, 'personalization_depth', d.personalization_depth,
      'automation_review', d.automation_review, 'lead_signals', l.signals, 'lead_signal_layers', l.signal_layers,
      'lead_score_breakdown', l.score_breakdown, 'research_confidence', l.research_confidence)),
    COALESCE(d.provider, 'none'), COALESCE(p_scorer_version, d.provider_model, 'none')
  FROM public.leads l
  LEFT JOIN public.lead_decisions d ON d.lead_id = l.id AND d.user_id = p_user_id
  LEFT JOIN LATERAL (
    SELECT array_agg(DISTINCT s.signal_type) AS types,
           (array_agg(s.signal_type ORDER BY s.weight DESC NULLS LAST, s.occurred_at DESC))[1] AS strongest,
           count(*)::int AS cnt
      FROM public.signal_events s WHERE s.lead_id = l.id AND s.user_id = p_user_id AND s.occurred_at <= v_sent_at
  ) sig ON TRUE
  WHERE l.id = v_lead_id
  RETURNING id INTO v_snapshot_id;
  IF v_snapshot_id IS NULL THEN RETURN NULL; END IF;
  UPDATE public.sent_emails SET
    snapshot_id = v_snapshot_id,
    send_hour_local = EXTRACT(HOUR FROM v_sent_at)::int, send_weekday = EXTRACT(ISODOW FROM v_sent_at)::int,
    subject_word_count = NULLIF((p_copy->>'subject_word_count'), '')::int,
    body_word_count = NULLIF((p_copy->>'body_word_count'), '')::int,
    has_question_cta = NULLIF((p_copy->>'has_question_cta'), '')::boolean,
    has_link = NULLIF((p_copy->>'has_link'), '')::boolean,
    personalization_type = NULLIF((p_copy->>'personalization_type'), ''),
    quality_checker_score = NULLIF((p_copy->>'quality_checker_score'), '')::numeric,
    ai_generated = NULLIF((p_copy->>'ai_generated'), '')::boolean,
    user_edited = NULLIF((p_copy->>'user_edited'), '')::boolean,
    edit_ratio = NULLIF((p_copy->>'edit_ratio'), '')::numeric,
    sent_by = NULLIF((p_copy->>'sent_by'), ''), agent_tier = NULLIF((p_copy->>'agent_tier'), ''),
    variant_id = NULLIF((p_copy->>'variant_id'), '')
  WHERE id = p_sent_email_id AND user_id = p_user_id;
  RETURN v_snapshot_id;
END; $capture$;
REVOKE ALL ON FUNCTION public.capture_send_snapshot(uuid, uuid, jsonb, text) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.capture_send_snapshot(uuid, uuid, jsonb, text) TO service_role;

ALTER TABLE public.reply_analysis
  ADD COLUMN IF NOT EXISTS outcome_label text, ADD COLUMN IF NOT EXISTS objection_type text,
  ADD COLUMN IF NOT EXISTS label_confidence numeric, ADD COLUMN IF NOT EXISTS classifier_version text;
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'reply_analysis_outcome_label_check') THEN
    ALTER TABLE public.reply_analysis ADD CONSTRAINT reply_analysis_outcome_label_check CHECK (outcome_label IS NULL OR outcome_label IN (
      'positive','interested_later','referral','meeting_booked','objection','not_interested','wrong_person','out_of_office','auto_reply','unsubscribe_request','other'));
  END IF; END $$;
CREATE INDEX IF NOT EXISTS idx_reply_analysis_low_confidence ON public.reply_analysis(user_id, label_confidence) WHERE outcome_label IS NOT NULL AND label_confidence < 0.7;

CREATE TABLE IF NOT EXISTS public.reply_label_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), user_id uuid NOT NULL,
  reply_analysis_id uuid NOT NULL REFERENCES public.reply_analysis(id) ON DELETE CASCADE,
  sent_email_id uuid REFERENCES public.sent_emails(id) ON DELETE SET NULL,
  outcome_label text NOT NULL CHECK (outcome_label IN ('positive','interested_later','referral','meeting_booked','objection','not_interested','wrong_person','out_of_office','auto_reply','unsubscribe_request','other')),
  objection_type text, note text,
  source text NOT NULL DEFAULT 'user' CHECK (source IN ('user','agent')),
  created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT, INSERT ON TABLE public.reply_label_overrides TO authenticated;
GRANT ALL ON TABLE public.reply_label_overrides TO service_role;
CREATE INDEX IF NOT EXISTS idx_rlo_analysis ON public.reply_label_overrides(reply_analysis_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_rlo_user ON public.reply_label_overrides(user_id);
ALTER TABLE public.reply_label_overrides ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE VIEW public.reply_labels_resolved WITH (security_invoker = true) AS
SELECT ra.id AS reply_analysis_id, ra.user_id, ra.sent_email_id, ra.lead_id,
  COALESCE(ovr.outcome_label, ra.outcome_label) AS label,
  COALESCE(ovr.objection_type, ra.objection_type) AS objection_type,
  CASE WHEN ovr.id IS NULL THEN 'claude' ELSE ovr.source END AS labeled_by,
  CASE WHEN ovr.id IS NULL THEN ra.label_confidence ELSE 1 END AS confidence,
  ra.classifier_version, COALESCE(ovr.created_at, ra.analyzed_at) AS labeled_at
FROM public.reply_analysis ra
LEFT JOIN LATERAL (SELECT o.id, o.outcome_label, o.objection_type, o.source, o.created_at FROM public.reply_label_overrides o
  WHERE o.reply_analysis_id = ra.id ORDER BY o.created_at DESC, o.id DESC LIMIT 1) ovr ON TRUE
WHERE ra.outcome_label IS NOT NULL OR ovr.id IS NOT NULL;
GRANT SELECT ON public.reply_labels_resolved TO authenticated, service_role;

CREATE TABLE IF NOT EXISTS public.dataset_stats (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(), as_of date NOT NULL DEFAULT CURRENT_DATE, user_id uuid,
  finalized int NOT NULL DEFAULT 0, positives int NOT NULL DEFAULT 0, positive_rate numeric,
  no_reply int NOT NULL DEFAULT 0, negative_reply int NOT NULL DEFAULT 0, bounced int NOT NULL DEFAULT 0,
  unsubscribed int NOT NULL DEFAULT 0, claude_labels int NOT NULL DEFAULT 0, human_labels int NOT NULL DEFAULT 0,
  pending int NOT NULL DEFAULT 0, created_at timestamptz NOT NULL DEFAULT now());
GRANT SELECT ON TABLE public.dataset_stats TO authenticated;
GRANT ALL ON TABLE public.dataset_stats TO service_role;
CREATE UNIQUE INDEX IF NOT EXISTS idx_dataset_stats_day_user ON public.dataset_stats(as_of, COALESCE(user_id, '00000000-0000-0000-0000-000000000000'::uuid));
ALTER TABLE public.dataset_stats ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "Users can view own dataset stats" ON public.dataset_stats;
CREATE POLICY "Users can view own dataset stats" ON public.dataset_stats FOR SELECT TO authenticated USING ((select auth.uid()) = user_id);

CREATE OR REPLACE FUNCTION public.outcome_silence_days() RETURNS int LANGUAGE sql IMMUTABLE SET search_path = public AS $$ SELECT 21 $$;
CREATE OR REPLACE FUNCTION public.dataset_target_examples() RETURNS int LANGUAGE sql IMMUTABLE SET search_path = public AS $$ SELECT 2000 $$;
CREATE OR REPLACE FUNCTION public.dataset_target_positives() RETURNS int LANGUAGE sql IMMUTABLE SET search_path = public AS $$ SELECT 100 $$;

DROP VIEW IF EXISTS public.training_examples;
CREATE VIEW public.training_examples WITH (security_invoker = true) AS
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

CREATE OR REPLACE FUNCTION public.record_dataset_stats(p_as_of date DEFAULT CURRENT_DATE) RETURNS int
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE v_rows int;
BEGIN
  INSERT INTO public.dataset_stats (as_of, user_id, finalized, positives, positive_rate, no_reply, negative_reply, bounced, unsubscribed, claude_labels, human_labels, pending)
  SELECT p_as_of, g.user_id,
    count(*) FILTER (WHERE t.is_final),
    count(*) FILTER (WHERE t.is_final AND t.outcome = 'positive'),
    CASE WHEN count(*) FILTER (WHERE t.is_final) = 0 THEN NULL
         ELSE round(count(*) FILTER (WHERE t.is_final AND t.outcome = 'positive')::numeric / count(*) FILTER (WHERE t.is_final), 4) END,
    count(*) FILTER (WHERE t.is_final AND t.outcome = 'no_reply'),
    count(*) FILTER (WHERE t.is_final AND t.outcome = 'negative_reply'),
    count(*) FILTER (WHERE t.is_final AND t.outcome = 'bounced'),
    count(*) FILTER (WHERE t.is_final AND t.outcome = 'unsubscribed'),
    COALESCE(sum(t.labelled - t.human_labelled) FILTER (WHERE t.is_final), 0),
    COALESCE(sum(t.human_labelled) FILTER (WHERE t.is_final), 0),
    count(*) FILTER (WHERE NOT t.is_final)
  FROM public.training_examples t CROSS JOIN LATERAL (SELECT t.user_id) g(user_id)
  GROUP BY GROUPING SETS ((g.user_id), ())
  ON CONFLICT (as_of, COALESCE(user_id, '00000000-0000-0000-0000-000000000000'::uuid)) DO UPDATE SET
    finalized = EXCLUDED.finalized, positives = EXCLUDED.positives, positive_rate = EXCLUDED.positive_rate,
    no_reply = EXCLUDED.no_reply, negative_reply = EXCLUDED.negative_reply, bounced = EXCLUDED.bounced,
    unsubscribed = EXCLUDED.unsubscribed, claude_labels = EXCLUDED.claude_labels, human_labels = EXCLUDED.human_labels, pending = EXCLUDED.pending;
  GET DIAGNOSTICS v_rows = ROW_COUNT;
  RETURN v_rows;
END; $$;
REVOKE ALL ON FUNCTION public.record_dataset_stats(date) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.record_dataset_stats(date) TO service_role;

CREATE OR REPLACE FUNCTION public.dataset_breakdown(p_dimension text)
RETURNS TABLE (value text, finalized bigint, positives bigint, positive_rate numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
BEGIN
  IF p_dimension NOT IN ('send_recommendation','email_priority','strongest_signal_type','seniority','company_size_band','personalization_type','icp_fit','buying_intent','sent_by','source','tier') THEN
    RAISE EXCEPTION 'dataset_breakdown: % is not a reportable dimension', p_dimension;
  END IF;
  RETURN QUERY EXECUTE format($q$
    SELECT COALESCE(%1$I::text, 'unknown') AS value, count(*) AS finalized,
      count(*) FILTER (WHERE outcome = 'positive') AS positives,
      round(count(*) FILTER (WHERE outcome = 'positive')::numeric / count(*), 4) AS positive_rate
    FROM public.training_examples WHERE is_final AND NOT is_backfilled
    GROUP BY COALESCE(%1$I::text, 'unknown') ORDER BY count(*) DESC $q$, p_dimension);
END; $$;

CREATE OR REPLACE FUNCTION public.dataset_readiness() RETURNS jsonb
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  WITH trainable AS (SELECT * FROM public.training_examples WHERE is_final AND NOT is_backfilled),
  totals AS (
    SELECT count(*) AS finalized, count(*) FILTER (WHERE outcome = 'positive') AS positives,
      count(*) FILTER (WHERE outcome = 'negative_reply') AS negative_reply, count(*) FILTER (WHERE outcome = 'no_reply') AS no_reply,
      count(*) FILTER (WHERE outcome = 'bounced') AS bounced, count(*) FILTER (WHERE outcome = 'unsubscribed') AS unsubscribed,
      COALESCE(sum(human_labelled), 0) AS human_labels, COALESCE(sum(labelled - human_labelled), 0) AS claude_labels
    FROM trainable),
  other AS (SELECT count(*) FILTER (WHERE NOT is_final) AS pending, count(*) FILTER (WHERE is_final AND is_backfilled) AS backfilled FROM public.training_examples)
  SELECT jsonb_build_object(
    'readiness', jsonb_build_object('finalized', t.finalized, 'positives', t.positives,
      'target_examples', public.dataset_target_examples(), 'target_positives', public.dataset_target_positives(),
      'ready', t.finalized >= public.dataset_target_examples() AND t.positives >= public.dataset_target_positives()),
    'totals', jsonb_build_object('finalized', t.finalized, 'positives', t.positives,
      'positive_rate', CASE WHEN t.finalized = 0 THEN NULL ELSE round(t.positives::numeric / t.finalized, 4) END,
      'negative_reply', t.negative_reply, 'no_reply', t.no_reply, 'bounced', t.bounced, 'unsubscribed', t.unsubscribed,
      'claude_labels', t.claude_labels, 'human_labels', t.human_labels, 'pending', o.pending, 'backfilled', o.backfilled),
    'per_user', COALESCE((SELECT jsonb_agg(u ORDER BY u->>'finalized' DESC) FROM (
        SELECT jsonb_build_object('user_id', user_id, 'finalized', count(*), 'positives', count(*) FILTER (WHERE outcome = 'positive'),
          'positive_rate', round(count(*) FILTER (WHERE outcome = 'positive')::numeric / count(*), 4)) AS u
        FROM trainable GROUP BY user_id) s), '[]'::jsonb),
    'breakdowns', (SELECT jsonb_object_agg(d.dim, COALESCE(b.rows, '[]'::jsonb))
      FROM (VALUES ('send_recommendation'), ('email_priority'), ('strongest_signal_type'), ('seniority'), ('company_size_band'), ('personalization_type')) AS d(dim)
      LEFT JOIN LATERAL (SELECT jsonb_agg(jsonb_build_object('value', value, 'finalized', finalized, 'positives', positives, 'positive_rate', positive_rate)) AS rows
        FROM public.dataset_breakdown(d.dim)) b ON TRUE),
    'history', COALESCE((SELECT jsonb_agg(jsonb_build_object('as_of', as_of, 'finalized', finalized, 'positives', positives,
        'positive_rate', positive_rate, 'pending', pending) ORDER BY as_of) FROM public.dataset_stats WHERE user_id IS NULL), '[]'::jsonb))
  FROM totals t CROSS JOIN other o;
$$;
REVOKE ALL ON FUNCTION public.dataset_breakdown(text) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.dataset_readiness() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.dataset_breakdown(text) TO service_role;
GRANT EXECUTE ON FUNCTION public.dataset_readiness() TO service_role;

DO $$ BEGIN
  PERFORM cron.schedule('record-dataset-stats', '14 3 * * *', $cmd$ SELECT public.record_dataset_stats(); $cmd$);
EXCEPTION WHEN OTHERS THEN RAISE NOTICE 'record-dataset-stats not scheduled: %', SQLERRM; END $$;

NOTIFY pgrst, 'reload schema';