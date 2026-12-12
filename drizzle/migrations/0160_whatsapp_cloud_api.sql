-- WhatsApp through Meta's official Cloud API (MULTICHANNEL_SPEC.md D5,
-- phase 3). A second WhatsApp provider next to the WhatsApp Web sign-in:
-- provider 'whatsapp_cloud' was allowed from 0145; this adds its sign-in
-- method, 'cloud_api' (the customer's own phone number ID, access token and
-- app secret, sealed into channel_sessions by channel-connect).
DO $$
DECLARE
  c record;
BEGIN
  FOR c IN
    SELECT con.conname
      FROM pg_constraint con
      JOIN pg_class rel ON rel.oid = con.conrelid
      JOIN pg_namespace ns ON ns.oid = rel.relnamespace
     WHERE ns.nspname = 'public'
       AND rel.relname = 'channel_connections'
       AND con.contype = 'c'
       AND pg_get_constraintdef(con.oid) ILIKE '%sign_in_method%'
  LOOP
    EXECUTE format('ALTER TABLE public.channel_connections DROP CONSTRAINT %I', c.conname);
  END LOOP;
END;
$$;

ALTER TABLE public.channel_connections
  ADD CONSTRAINT channel_connections_sign_in_method_check
  CHECK (sign_in_method IN ('qr', 'pairing_code', 'credentials', 'li_at', 'cloud_api'));

-- A Cloud API account is the only WhatsApp provider with no QR code: keep
-- the pairing of provider and method honest.
ALTER TABLE public.channel_connections
  DROP CONSTRAINT IF EXISTS channel_connections_cloud_api_provider;
ALTER TABLE public.channel_connections
  ADD CONSTRAINT channel_connections_cloud_api_provider
  CHECK ((sign_in_method = 'cloud_api') = (provider = 'whatsapp_cloud') OR sign_in_method IS NULL);
