-- RECORD ONLY (schema applied directly to live Supabase 2026-10-21).
-- Affiliate webhooks: subscriptions an affiliate registers in their
-- dashboard (URL + event list + signing secret) and the delivery log the
-- sender (src/lib/affiliate-hooks.ts) writes for every event POST.
CREATE TABLE IF NOT EXISTS public.affiliate_webhook_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  affiliate_id uuid NOT NULL REFERENCES public.affiliate_profiles(id),
  url text NOT NULL,
  events text[] NOT NULL DEFAULT '{}',
  secret text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS public.affiliate_webhook_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  subscription_id uuid NOT NULL REFERENCES public.affiliate_webhook_subscriptions(id),
  event text NOT NULL,
  payload jsonb NOT NULL,
  status text NOT NULL DEFAULT 'pending',
  response_code int,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.affiliate_webhook_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.affiliate_webhook_deliveries ENABLE ROW LEVEL SECURITY;
