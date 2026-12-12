-- Managed proxies (MULTICHANNEL_SPEC.md D2, the paid add-on): Outreign buys a
-- dedicated static ISP address from ProxyWing for one WhatsApp or LinkedIn
-- account and bills the workspace $9 a month for it ($108 a year on yearly
-- plans). The row lives in channel_proxies with source 'managed', sealed the
-- same way as a BYOP proxy, so the gateway opens it with no change.
--
-- user_id is the workspace paying for it while it is held; NULL puts it back
-- in the pool, where the next managed connect in the same country reuses it
-- until it expires. Renewal follows the workspace's paid Stripe invoice.
ALTER TABLE public.channel_proxies ADD COLUMN IF NOT EXISTS provider text;
ALTER TABLE public.channel_proxies ADD COLUMN IF NOT EXISTS provider_order_id text;
ALTER TABLE public.channel_proxies ADD COLUMN IF NOT EXISTS expires_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS channel_proxies_provider_order_uidx
  ON public.channel_proxies (provider, provider_order_id)
  WHERE provider_order_id IS NOT NULL;

-- The pool lookup: unheld managed addresses by country, soonest-expiring last.
CREATE INDEX IF NOT EXISTS channel_proxies_managed_pool_idx
  ON public.channel_proxies (country_code, expires_at)
  WHERE source = 'managed' AND user_id IS NULL AND assigned_connection_id IS NULL;

CREATE INDEX IF NOT EXISTS channel_proxies_managed_owner_idx
  ON public.channel_proxies (user_id)
  WHERE source = 'managed';

COMMENT ON COLUMN public.channel_proxies.provider IS 'Where a managed proxy was bought (proxywing); NULL for BYOP';
COMMENT ON COLUMN public.channel_proxies.provider_order_id IS 'The provider''s order id, used to renew it';
COMMENT ON COLUMN public.channel_proxies.expires_at IS 'When the provider stops serving it unless renewed';
