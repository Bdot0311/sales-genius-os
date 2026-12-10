CREATE OR REPLACE FUNCTION public.enforce_custom_skill_limit()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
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

  -- Only a current, unrestricted subscription keeps its paid plan here.
  SELECT CASE
           WHEN coalesce(s.account_status, '') IN ('locked', 'paused', 'cancelled')
             OR coalesce(s.status, '') IN ('cancelled', 'canceled', 'unpaid', 'incomplete_expired')
           THEN 'free'
           ELSE s.plan::text
         END
    INTO v_plan
    FROM public.subscriptions s WHERE s.user_id = NEW.user_id LIMIT 1;

  v_limit := public.custom_skill_limit(v_plan);
  IF v_limit < 0 THEN
    RETURN NEW;
  END IF;

  -- An upsert that rewrites an existing slug is an edit: allowed while the
  -- plan still includes custom skills at all.
  IF EXISTS (
    SELECT 1 FROM public.agent_skills
     WHERE user_id = NEW.user_id AND slug = NEW.slug AND id IS DISTINCT FROM NEW.id
  ) OR TG_OP = 'UPDATE' THEN
    IF v_limit = 0 THEN
      RAISE EXCEPTION 'CUSTOM_SKILL_LIMIT limit=%', v_limit
        USING ERRCODE = 'P0402',
              DETAIL = format('CUSTOM_SKILL_LIMIT limit=%s', v_limit),
              HINT = 'Custom skills are on the paid plans.';
    END IF;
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
$function$;