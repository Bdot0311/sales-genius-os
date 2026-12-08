-- Sign Up now asks for full name, company name and an optional job title
-- (PR #484). Put all three on the new user's profile so they show in
-- Settings > Profile, where the user can change them. job_title is new.
ALTER TABLE public.profiles ADD COLUMN IF NOT EXISTS job_title text;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION public.handle_new_user()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
BEGIN
  INSERT INTO public.profiles (id, email, full_name, company_name, job_title, signup_source)
  VALUES (
    new.id,
    new.email,
    new.raw_user_meta_data->>'full_name',
    NULLIF(btrim(new.raw_user_meta_data->>'company_name'), ''),
    NULLIF(btrim(new.raw_user_meta_data->>'job_title'), ''),
    new.raw_user_meta_data->>'signup_source'
  );
  RETURN new;
END;
$function$;
--> statement-breakpoint
REVOKE EXECUTE ON FUNCTION public.handle_new_user() FROM anon, authenticated;
--> statement-breakpoint
-- Anyone who signed up with the new fields before this ran: copy them over,
-- never overwriting what is already on the profile.
UPDATE public.profiles p
SET company_name = COALESCE(p.company_name, NULLIF(btrim(u.raw_user_meta_data->>'company_name'), '')),
    job_title = COALESCE(p.job_title, NULLIF(btrim(u.raw_user_meta_data->>'job_title'), ''))
FROM auth.users u
WHERE u.id = p.id
  AND (
    (p.company_name IS NULL AND NULLIF(btrim(u.raw_user_meta_data->>'company_name'), '') IS NOT NULL)
    OR (p.job_title IS NULL AND NULLIF(btrim(u.raw_user_meta_data->>'job_title'), '') IS NOT NULL)
  );
