ALTER TABLE public.visitor_access_requests ADD COLUMN feature text NOT NULL DEFAULT 'visitors' CHECK (feature IN ('visitors','missions'));
ALTER TABLE public.visitor_access_requests DROP CONSTRAINT visitor_access_requests_pkey;
ALTER TABLE public.visitor_access_requests ADD PRIMARY KEY (user_id, feature);