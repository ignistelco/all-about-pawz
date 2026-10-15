-- ============================================================================
-- 20261074 — §16 OUTBOUND WEBHOOKS (support-gaps build, 2026-10-14).
--
-- Designed from the tree's §16 text: outbound webhooks with per-tenant
-- ENDPOINT REGISTRATION, event selection, a signing SECRET, delivery
-- records with retry, and signed deliveries (the platform's §4.5
-- HMAC scheme: 'sha256=<hex>' over the canonical payload). The secret
-- is write-only through the API — stored here, never selected back
-- into any read shape.
--
-- A delivery row is born 'queued' together with its support_jobs
-- 'webhook_delivery' job (one transaction, in the emitting lib); the
-- §13 queue consumer's webhook_delivery executor signs the payload
-- and settles the delivery: 'recorded' when the signed delivery
-- descriptor is produced (the production HTTP transport is the
-- seam — no live external calls in this build), 'failed' on a
-- signing/registration error, retrying through the job row's own
-- attempts discipline.
--
-- ticket_id / event_id on deliveries are plain references (no FK):
-- a delivery is an operational record of an emission; its integrity
-- rides the webhook FK (CASCADE) and the job FK (SET NULL), and the
-- ticket's own events trail is the audit of record. A purged ticket
-- must not take its delivery history down with it.
--
-- Executed LIVE via the Management API on 2026-10-14; this file is
-- the branch record only (Sunny's migration discipline).
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.support_webhooks_outbound (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  name text NOT NULL,
  url text NOT NULL,
  event_types text[] NOT NULL DEFAULT '{}',
  secret text,
  is_active boolean NOT NULL DEFAULT true,
  created_by_staff_id uuid REFERENCES public.crm_staff(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  row_version integer NOT NULL DEFAULT 1,
  CONSTRAINT support_webhooks_outbound_tenant_id_key UNIQUE (tenant_id, id)
);

CREATE TABLE IF NOT EXISTS public.support_webhook_deliveries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  webhook_id uuid NOT NULL,
  ticket_id uuid,
  event_type text NOT NULL,
  event_id uuid,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'queued'
    CHECK (status IN ('queued', 'recorded', 'delivered', 'failed')),
  attempts integer NOT NULL DEFAULT 0,
  signature text,
  response_status integer,
  last_error text,
  job_id uuid REFERENCES public.support_jobs(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  CONSTRAINT support_webhook_deliveries_webhook_fk
    FOREIGN KEY (tenant_id, webhook_id)
    REFERENCES public.support_webhooks_outbound (tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS support_webhooks_outbound_tenant_idx
  ON public.support_webhooks_outbound (tenant_id, is_active);
CREATE INDEX IF NOT EXISTS support_webhook_deliveries_queue_idx
  ON public.support_webhook_deliveries (tenant_id, status, created_at);
CREATE INDEX IF NOT EXISTS support_webhook_deliveries_ticket_idx
  ON public.support_webhook_deliveries (tenant_id, ticket_id)
  WHERE ticket_id IS NOT NULL;

ALTER TABLE public.support_webhooks_outbound ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.support_webhook_deliveries ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS support_webhooks_outbound_select ON public.support_webhooks_outbound;
CREATE POLICY support_webhooks_outbound_select ON public.support_webhooks_outbound
  FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS support_webhooks_outbound_insert ON public.support_webhooks_outbound;
CREATE POLICY support_webhooks_outbound_insert ON public.support_webhooks_outbound
  FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS support_webhooks_outbound_update ON public.support_webhooks_outbound;
CREATE POLICY support_webhooks_outbound_update ON public.support_webhooks_outbound
  FOR UPDATE USING (platform_is_tenant_member(tenant_id)) WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS support_webhooks_outbound_delete ON public.support_webhooks_outbound;
CREATE POLICY support_webhooks_outbound_delete ON public.support_webhooks_outbound
  FOR DELETE USING (platform_is_tenant_member(tenant_id));

DROP POLICY IF EXISTS support_webhook_deliveries_select ON public.support_webhook_deliveries;
CREATE POLICY support_webhook_deliveries_select ON public.support_webhook_deliveries
  FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS support_webhook_deliveries_insert ON public.support_webhook_deliveries;
CREATE POLICY support_webhook_deliveries_insert ON public.support_webhook_deliveries
  FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS support_webhook_deliveries_update ON public.support_webhook_deliveries;
CREATE POLICY support_webhook_deliveries_update ON public.support_webhook_deliveries
  FOR UPDATE USING (platform_is_tenant_member(tenant_id)) WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS support_webhook_deliveries_delete ON public.support_webhook_deliveries;
CREATE POLICY support_webhook_deliveries_delete ON public.support_webhook_deliveries
  FOR DELETE USING (platform_is_tenant_member(tenant_id));
