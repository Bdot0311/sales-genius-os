CREATE TABLE IF NOT EXISTS public.blocked_signup_domains (
  domain text PRIMARY KEY,
  reason text,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.blocked_signup_domains TO service_role;
ALTER TABLE public.blocked_signup_domains ENABLE ROW LEVEL SECURITY;

INSERT INTO public.blocked_signup_domains(domain, reason) VALUES
('euploading.com','bot signups 2026-12-03'),('mailinator.com','disposable'),('guerrillamail.com','disposable'),
('10minutemail.com','disposable'),('tempmail.com','disposable'),('temp-mail.org','disposable'),('yopmail.com','disposable'),
('trashmail.com','disposable'),('sharklasers.com','disposable'),('getnada.com','disposable'),('dispostable.com','disposable'),
('maildrop.cc','disposable'),('throwawaymail.com','disposable'),('mohmal.com','disposable'),('fakeinbox.com','disposable'),
('emailondeck.com','disposable'),('mintemail.com','disposable'),('tempr.email','disposable'),('mail.tm','disposable'),
('moakt.com','disposable'),('mailnesia.com','disposable'),('spamgourmet.com','disposable'),('burnermail.io','disposable'),
('guerrillamailblock.com','disposable'),('grr.la','disposable'),('tmpmail.org','disposable'),('1secmail.com','disposable')
ON CONFLICT (domain) DO NOTHING;

CREATE OR REPLACE FUNCTION public.guard_bot_signup()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE d text; recent int;
BEGIN
  IF NEW.email IS NULL THEN RETURN NEW; END IF;
  d := lower(split_part(NEW.email, '@', 2));
  IF EXISTS (SELECT 1 FROM public.blocked_signup_domains b WHERE d = b.domain OR d LIKE '%.' || b.domain) THEN
    RAISE EXCEPTION 'Sign-ups from this email domain are not allowed';
  END IF;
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

DROP TRIGGER IF EXISTS on_auth_user_bot_guard ON auth.users;
CREATE TRIGGER on_auth_user_bot_guard BEFORE INSERT ON auth.users
FOR EACH ROW EXECUTE FUNCTION public.guard_bot_signup();