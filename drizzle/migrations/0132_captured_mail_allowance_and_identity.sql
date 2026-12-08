-- Mirrored to supabase/migrations/20261208210000_captured_mail_allowance_and_identity.sql.
--
-- Mail logged from Gmail's Sent folder is not an OutReign send, so it must
-- not spend the paid daily or monthly allowance. The history side of both
-- counts excludes sent_by 'gmail_auto_capture'; the ledger side and the
-- caller check are unchanged. A partial unique index makes a second capture
-- of the same thread and recipient conflict instead of inserting again.
-- OutReign's own sent_emails rows are outside the predicate, so a thread
-- may still have several of those.

CREATE OR REPLACE FUNCTION public.get_daily_email_count(p_user_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  /*
   * IS DISTINCT FROM, because `<>` against a null is null, not true. A session
   * with no auth.uid() made the condition null, the IF never fired, and the
   * check passed — which is how this read any account's usage until a test
   * with a null uid caught it.
   */
  IF auth.role() IS DISTINCT FROM 'service_role'
     AND auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'get_daily_email_count is scoped to the caller';
  END IF;

  RETURN greatest(
    (SELECT count(*) FROM public.send_allowance_usage u
      WHERE u.user_id = p_user_id
        AND u.credited_at IS NULL
        AND u.sent_at >= date_trunc('day', now())),
    (SELECT count(*) FROM public.sent_emails s
      WHERE s.user_id = p_user_id
        AND s.status IN ('sent','delivered','opened','clicked','replied')
        AND s.sent_by IS DISTINCT FROM 'gmail_auto_capture'
        AND s.sent_at >= date_trunc('day', now()))
  )::int;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.get_daily_email_count(UUID) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.get_daily_email_count(UUID) TO authenticated, service_role;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.get_monthly_email_count(p_user_id UUID)
RETURNS INTEGER
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.role() IS DISTINCT FROM 'service_role'
     AND auth.uid() IS DISTINCT FROM p_user_id THEN
    RAISE EXCEPTION 'get_monthly_email_count is scoped to the caller';
  END IF;

  RETURN greatest(
    (SELECT count(*) FROM public.send_allowance_usage u
      WHERE u.user_id = p_user_id
        AND u.credited_at IS NULL
        AND u.sent_at >= date_trunc('month', now())),
    (SELECT count(*) FROM public.sent_emails s
      WHERE s.user_id = p_user_id
        AND s.status IN ('sent','delivered','opened','clicked','replied')
        AND s.sent_by IS DISTINCT FROM 'gmail_auto_capture'
        AND s.sent_at >= date_trunc('month', now()))
  )::int;
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION public.get_monthly_email_count(UUID) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.get_monthly_email_count(UUID) TO authenticated, service_role;
--> statement-breakpoint
DELETE FROM public.sent_emails AS s
 USING (
   SELECT id
     FROM (
       SELECT id,
              row_number() OVER (
                PARTITION BY user_id, gmail_thread_id, lower(to_email)
                ORDER BY created_at ASC NULLS LAST, id ASC
              ) AS n
         FROM public.sent_emails
        WHERE sent_by = 'gmail_auto_capture'
          AND gmail_thread_id IS NOT NULL
     ) ranked
    WHERE n > 1
 ) AS extra
 WHERE s.id = extra.id;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS sent_emails_gmail_auto_capture_key
  ON public.sent_emails (user_id, gmail_thread_id, lower(to_email))
  WHERE sent_by = 'gmail_auto_capture'
    AND gmail_thread_id IS NOT NULL;
