-- 20261094 — J6 AI agent registry + MCP connection registry.
-- WRITTEN, NOT APPLIED (DB degraded at build time; apply via Management API).
-- ai_agents: the registry of AI agents that act in the platform (Pawzsly
-- first-class). Platform records — tenant_id may be NULL for platform-wide
-- agents. Seeded with the Pawzsly row (idempotent on key).
-- ai_mcp_connections: registered MCP servers. status starts 'registered';
-- it only becomes 'connected' when a real probe (POST .../agents
-- action=check) reaches the endpoint — the registry never asserts a
-- connection it has not measured.
-- Idempotent, additive, zero DROP TABLE.

CREATE TABLE IF NOT EXISTS public.ai_agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES public.tenants(id),
  key text NOT NULL,
  name text NOT NULL,
  description text,
  capabilities jsonb NOT NULL DEFAULT '[]'::jsonb,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','disabled')),
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- RECONCILIATION (2026-10-16, at application): public.ai_agents already
-- exists live in the earlier AI-substrate registry shape (purpose, model,
-- prompt_id, code_path, owner — 6 rows, preserved). The CREATE TABLE above
-- no-ops on the live DB; these ALTERs add the columns the J6 registry code
-- reads (key, description, capabilities, created_by) alongside the old
-- shape. Nothing is dropped or renamed.
ALTER TABLE public.ai_agents ADD COLUMN IF NOT EXISTS key text;
ALTER TABLE public.ai_agents ADD COLUMN IF NOT EXISTS description text;
ALTER TABLE public.ai_agents ADD COLUMN IF NOT EXISTS capabilities jsonb NOT NULL DEFAULT '[]'::jsonb;
ALTER TABLE public.ai_agents ADD COLUMN IF NOT EXISTS created_by uuid;
CREATE UNIQUE INDEX IF NOT EXISTS ai_agents_key ON public.ai_agents (key) WHERE tenant_id IS NULL;
CREATE INDEX IF NOT EXISTS ai_agents_tenant_idx ON public.ai_agents (tenant_id);
ALTER TABLE public.ai_agents ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ai_agents_select ON public.ai_agents;
CREATE POLICY ai_agents_select ON public.ai_agents FOR SELECT USING (tenant_id IS NULL OR platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS ai_agents_insert ON public.ai_agents;
CREATE POLICY ai_agents_insert ON public.ai_agents FOR INSERT WITH CHECK (tenant_id IS NULL OR platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS ai_agents_update ON public.ai_agents;
CREATE POLICY ai_agents_update ON public.ai_agents FOR UPDATE USING (tenant_id IS NULL OR platform_is_tenant_member(tenant_id)) WITH CHECK (tenant_id IS NULL OR platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS ai_agents_delete ON public.ai_agents;
CREATE POLICY ai_agents_delete ON public.ai_agents FOR DELETE USING (tenant_id IS NULL OR platform_is_tenant_member(tenant_id));

INSERT INTO public.ai_agents (tenant_id, key, name, description, capabilities, status)
VALUES (NULL, 'pawzsly', 'Pawzsly',
        'The customer-facing AI operator: answers, searches the catalog, manages pets and bookings through governed tools.',
        '["chat","product_search","pet_management","booking","triage_guidance"]'::jsonb, 'active')
ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS public.ai_mcp_connections (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid REFERENCES public.tenants(id),
  name text NOT NULL,
  endpoint_url text NOT NULL,
  transport text NOT NULL DEFAULT 'http' CHECK (transport IN ('http','sse','stdio')),
  status text NOT NULL DEFAULT 'registered' CHECK (status IN ('registered','connected','unreachable','disabled')),
  last_checked_at timestamptz,
  last_check_ok boolean,
  last_latency_ms int,
  last_error text,
  created_by uuid,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
-- RECONCILIATION (2026-10-16, at application): public.ai_mcp_connections
-- already exists live (0 rows) with 'endpoint' where this file's shape says
-- 'endpoint_url', and no last_check_ok. Add the code's columns additively;
-- the original columns stay for their existing readers.
ALTER TABLE public.ai_mcp_connections ADD COLUMN IF NOT EXISTS endpoint_url text;
ALTER TABLE public.ai_mcp_connections ADD COLUMN IF NOT EXISTS last_check_ok boolean;
CREATE INDEX IF NOT EXISTS ai_mcp_connections_tenant_idx ON public.ai_mcp_connections (tenant_id);
ALTER TABLE public.ai_mcp_connections ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS ai_mcp_connections_select ON public.ai_mcp_connections;
CREATE POLICY ai_mcp_connections_select ON public.ai_mcp_connections FOR SELECT USING (tenant_id IS NULL OR platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS ai_mcp_connections_insert ON public.ai_mcp_connections;
CREATE POLICY ai_mcp_connections_insert ON public.ai_mcp_connections FOR INSERT WITH CHECK (tenant_id IS NULL OR platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS ai_mcp_connections_update ON public.ai_mcp_connections;
CREATE POLICY ai_mcp_connections_update ON public.ai_mcp_connections FOR UPDATE USING (tenant_id IS NULL OR platform_is_tenant_member(tenant_id)) WITH CHECK (tenant_id IS NULL OR platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS ai_mcp_connections_delete ON public.ai_mcp_connections;
CREATE POLICY ai_mcp_connections_delete ON public.ai_mcp_connections FOR DELETE USING (tenant_id IS NULL OR platform_is_tenant_member(tenant_id));
