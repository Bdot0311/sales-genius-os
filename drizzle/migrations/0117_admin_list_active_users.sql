-- Mirrored to supabase/migrations/20261205090000_admin_list_active_users.sql.
--
-- Who was active in a window, for the Live usage card's today / 7 / 30 day tiles.
-- The counts alone said "21 active in 30 days" without saying who.
CREATE OR REPLACE FUNCTION public.admin_list_active_users(_days integer)
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  since timestamptz;
  result jsonb;
BEGIN
  IF NOT public.has_role(auth.uid(), 'admin') THEN
    RAISE EXCEPTION 'Not authorized';
  END IF;

  since := CASE WHEN _days <= 1 THEN now() - interval '24 hours'
                ELSE now() - make_interval(days => LEAST(_days, 90)) END;

  SELECT COALESCE(jsonb_agg(row_to_json(t)::jsonb ORDER BY t.last_seen_at DESC), '[]'::jsonb)
    INTO result
  FROM (
    SELECT s.user_id,
           p.email,
           p.full_name,
           max(s.last_seen_at) AS last_seen_at,
           (max(s.last_seen_at) > now() - interval '2 minutes') AS online,
           count(*)::integer AS sessions,
           COALESCE(sum(s.page_views), 0)::integer AS page_views,
           ROUND(COALESCE(sum(GREATEST(0, EXTRACT(EPOCH FROM (s.last_seen_at - GREATEST(s.started_at, since))) / 60)), 0))::integer AS minutes,
           (array_agg(s.path ORDER BY s.last_seen_at DESC))[1] AS last_path
      FROM public.user_activity_sessions s
      LEFT JOIN public.profiles p ON p.id = s.user_id
     WHERE s.last_seen_at > since
     GROUP BY s.user_id, p.email, p.full_name
  ) t;

  RETURN result;
END;
$$;

--> statement-breakpoint
REVOKE ALL ON FUNCTION public.admin_list_active_users(integer) FROM PUBLIC, anon;
--> statement-breakpoint
GRANT EXECUTE ON FUNCTION public.admin_list_active_users(integer) TO authenticated, service_role;
