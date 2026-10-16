-- 20261100 · SELLER INTEGRATIONS — solution providers + webhooks (§16.3/§16.4).
--
-- NOT APPLIED by this branch: schema lives in Supabase and is applied by
-- the parent/owner through the Management API; this file is the record
-- of the DDL the /api/seller/integrations routes expect. Until it is
-- applied the routes answer an honest 503 (42P01) and never fake a
-- connection, a webhook, or a delivery.
--
-- RLS ENABLED with zero policies, matching the sibling seller stores
-- (20261096 seller_social_posts): the app reaches these tables through
-- the owner-role pool, scoped by tenant_id + seller_id in the routes
-- (seller resolved from the session; client-supplied ids never trusted).

CREATE TABLE IF NOT EXISTS public.seller_solution_providers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seller_id uuid NOT NULL REFERENCES public.sellers(id),
  provider_name text NOT NULL,
  provider_type text NOT NULL DEFAULT 'other'
    CHECK (provider_type IN ('shipping', 'accounting', 'erp', 'marketing', 'other')),
  account_ref text,
  status text NOT NULL DEFAULT 'connected'
    CHECK (status IN ('connected', 'disconnected')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, seller_id, provider_name)
);
CREATE INDEX IF NOT EXISTS seller_solution_providers_tenant_seller_idx
  ON public.seller_solution_providers (tenant_id, seller_id, created_at DESC);
ALTER TABLE public.seller_solution_providers ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.seller_webhooks (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seller_id uuid NOT NULL REFERENCES public.sellers(id),
  url text NOT NULL,
  events text[] NOT NULL DEFAULT '{}',
  secret text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS seller_webhooks_tenant_seller_idx
  ON public.seller_webhooks (tenant_id, seller_id, created_at DESC);
ALTER TABLE public.seller_webhooks ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS public.seller_webhook_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seller_id uuid NOT NULL REFERENCES public.sellers(id),
  webhook_id uuid NOT NULL REFERENCES public.seller_webhooks(id) ON DELETE CASCADE,
  event_type text NOT NULL,
  status text NOT NULL DEFAULT 'failed'
    CHECK (status IN ('delivered', 'failed')),
  response_status integer,
  error text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS seller_webhook_deliveries_tenant_seller_idx
  ON public.seller_webhook_deliveries (tenant_id, seller_id, created_at DESC);
CREATE INDEX IF NOT EXISTS seller_webhook_deliveries_webhook_idx
  ON public.seller_webhook_deliveries (webhook_id, created_at DESC);
ALTER TABLE public.seller_webhook_deliveries ENABLE ROW LEVEL SECURITY;
