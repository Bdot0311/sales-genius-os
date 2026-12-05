-- Lets a site ask for consent only from visitors in Europe.
ALTER TABLE public.visitor_sites DROP CONSTRAINT IF EXISTS visitor_sites_consent_mode_check;
ALTER TABLE public.visitor_sites
  ADD CONSTRAINT visitor_sites_consent_mode_check CHECK (consent_mode IN ('required', 'not_required', 'regional'));
