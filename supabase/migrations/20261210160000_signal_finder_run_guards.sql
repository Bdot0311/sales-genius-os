-- Mirrored to supabase/migrations/20261210160000_signal_finder_run_guards.sql.
--
-- Two holes in the signal finder, both races that charge a user twice or
-- charge them for a lead that was never saved.
--
-- claim_signal_finder_manual is the "Run now" claim. The cron already claims
-- with claim_signal_finder_user (FOR UPDATE SKIP LOCKED). The button checked
-- claimed_at and then upserted it, so two clicks both passed the check, read
-- the same companies and saved the same lead twice. This insert-or-update
-- only writes when the claim is free or older than 15 minutes, the same
-- window the cron uses, and returns whether this call won. The loser runs nothing.
--
-- save_signal_lead takes the one credit and inserts the lead and its signal
-- in a single transaction. A killed request cannot keep the credit without
-- the row: Postgres commits all three or none of them. The signal is why the
-- lead was saved, so a signal insert failure rolls the lead and the credit
-- back too. Admins pass p_charge false and are not billed. Lookups stay free.

CREATE OR REPLACE FUNCTION public.claim_signal_finder_manual(p_user_id uuid)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_claimed uuid;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'claim_signal_finder_manual denied' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL THEN
    RETURN false;
  END IF;

  INSERT INTO public.signal_finder_settings AS s (user_id, claimed_at)
  VALUES (p_user_id, now())
  ON CONFLICT (user_id) DO UPDATE
    SET claimed_at = now()
  WHERE s.claimed_at IS NULL
     OR s.claimed_at < now() - interval '15 minutes'
  RETURNING s.user_id INTO v_claimed;

  RETURN v_claimed IS NOT NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_signal_finder_manual(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_signal_finder_manual(uuid) TO service_role;

CREATE OR REPLACE FUNCTION public.save_signal_lead(
  p_user_id uuid,
  p_charge boolean,
  p_description text,
  p_lead jsonb,
  p_signal jsonb
) RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_meter jsonb;
  v_lead_id uuid;
  v_occurred timestamptz;
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role' THEN
    RAISE EXCEPTION 'save_signal_lead denied' USING ERRCODE = '42501';
  END IF;
  IF p_user_id IS NULL
     OR coalesce(p_lead->>'contact_name', '') = ''
     OR coalesce(p_lead->>'company_name', '') = '' THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'invalid_lead');
  END IF;

  -- The charge and both inserts share the inner block. An exception rolls
  -- the credit back with the rows, and the caller must not refund again.
  BEGIN
    IF coalesce(p_signal->>'occurred_at', '') <> '' THEN
      v_occurred := (p_signal->>'occurred_at')::timestamptz;
    ELSE
      v_occurred := now();
    END IF;

    IF p_charge THEN
      v_meter := public.apply_search_meter(
        p_user_id, -1, 0, left(coalesce(p_description, ''), 500), true, NULL
      );
      IF coalesce((v_meter->>'applied')::boolean, false) IS NOT TRUE THEN
        RETURN jsonb_build_object(
          'ok', false,
          'reason', coalesce(v_meter->>'reason', 'not_applied')
        );
      END IF;
    END IF;

    INSERT INTO public.leads (
      user_id, contact_name, contact_email, company_name, company_website,
      job_title, industry, company_size, linkedin_url, source,
      lead_status, pipeline_stage, enrichment_status
    ) VALUES (
      p_user_id,
      p_lead->>'contact_name',
      NULLIF(p_lead->>'contact_email', ''),
      p_lead->>'company_name',
      NULLIF(p_lead->>'company_website', ''),
      NULLIF(p_lead->>'job_title', ''),
      NULLIF(p_lead->>'industry', ''),
      NULLIF(p_lead->>'company_size', ''),
      NULLIF(p_lead->>'linkedin_url', ''),
      'signal_finder',
      'discovered',
      'new',
      'enriched'
    )
    RETURNING id INTO v_lead_id;

    INSERT INTO public.signal_events (
      lead_id, user_id, signal_type, weight, occurred_at, source, metadata
    ) VALUES (
      v_lead_id,
      p_user_id,
      'hiring_gtm',
      30,
      v_occurred,
      NULLIF(p_signal->>'source', ''),
      COALESCE(p_signal->'metadata', '{}'::jsonb)
    );

    RETURN jsonb_build_object('ok', true, 'lead_id', v_lead_id);
  EXCEPTION WHEN OTHERS THEN
    RETURN jsonb_build_object('ok', false, 'reason', 'save_failed', 'message', SQLERRM);
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.save_signal_lead(uuid, boolean, text, jsonb, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_signal_lead(uuid, boolean, text, jsonb, jsonb) TO service_role;
