-- Only people who pass the human check can open an account.
--
-- The sign-up page checks Cloudflare Turnstile, but the account itself is made
-- by a plain call to the auth API, and nothing on the server tied the two
-- together. On Dec 11, 2026 a script made 26 accounts in a few minutes by
-- posting straight to the auth API (no sign-up source, no name, throwaway and
-- made-up addresses), and every one sent a "New User Signup" notification.
--
-- Now verify-turnstile, after Cloudflare accepts a token, writes a short-lived
-- pass for the address being signed up. guard_bot_signup refuses an
-- unconfirmed email sign-up that has no live pass, and uses the pass up.
-- Accounts the backend makes itself (checkout, admin, Stripe resync) arrive
-- already confirmed and Google sign-in arrives confirmed, so neither needs one.

CREATE TABLE IF NOT EXISTS public.signup_human_passes (
  email text PRIMARY KEY,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.signup_human_passes ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.signup_human_passes FROM public, anon, authenticated;
GRANT ALL ON public.signup_human_passes TO service_role;

CREATE OR REPLACE FUNCTION public.guard_bot_signup()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'public'
AS $function$
DECLARE d text; recent int; e text;
BEGIN
  IF NEW.email IS NULL THEN RETURN NEW; END IF;
  e := lower(trim(NEW.email));
  d := lower(split_part(NEW.email, '@', 2));
  IF EXISTS (SELECT 1 FROM public.blocked_signup_domains b WHERE d = b.domain OR d LIKE '%.' || b.domain) THEN
    RAISE EXCEPTION 'Sign-ups from this email domain are not allowed';
  END IF;
  -- Already-confirmed rows are created by the backend after a paid checkout
  -- (admin createUser with email_confirm) or by Google sign-in. Neither is
  -- the scripted burst these checks are for, and refusing a paid checkout's
  -- account leaves a customer charged with no way in.
  IF NEW.email_confirmed_at IS NOT NULL THEN RETURN NEW; END IF;

  -- An unconfirmed sign-up must carry a live pass from the human check.
  DELETE FROM public.signup_human_passes p
    WHERE p.email = e AND p.expires_at > now();
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Please complete the human check on the sign-up page and try again';
  END IF;
  DELETE FROM public.signup_human_passes WHERE expires_at < now() - interval '1 day';

  IF d NOT IN ('gmail.com','googlemail.com','outlook.com','hotmail.com','live.com','yahoo.com','icloud.com','me.com','proton.me','protonmail.com','aol.com') THEN
    SELECT count(*) INTO recent FROM auth.users u
      WHERE lower(split_part(u.email,'@',2)) = d AND u.created_at > now() - interval '1 hour';
    IF recent >= 5 THEN
      RAISE EXCEPTION 'Too many sign-ups from this email domain, try again later';
    END IF;
  END IF;
  RETURN NEW;
END $function$;

REVOKE EXECUTE ON FUNCTION public.guard_bot_signup() FROM public, anon, authenticated;
