-- 20261090 — I2/I3 search data path: recorded shop search events.
-- WRITTEN, NOT APPLIED (DB degraded at build time; apply via Management API).
-- Until now the platform recorded no searches anywhere: I2 search
-- performance and I3 search behavior were served as stated absences.
-- This store is written by POST /api/shop/search/events (beaconed from the
-- header search at submit / result-click) and read by the two analytics
-- routes. No PII: the query text, the surface, the result count shown,
-- and the clicked result reference — nothing about who searched.
-- Idempotent, additive, zero DROP TABLE.

CREATE TABLE IF NOT EXISTS public.search_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  query text NOT NULL,
  surface text NOT NULL DEFAULT 'header',
  result_count int,
  clicked_ref text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS search_events_tenant_time_idx
  ON public.search_events (tenant_id, created_at DESC);
CREATE INDEX IF NOT EXISTS search_events_query_idx
  ON public.search_events (tenant_id, lower(query));
ALTER TABLE public.search_events ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS search_events_select ON public.search_events;
CREATE POLICY search_events_select ON public.search_events FOR SELECT USING (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS search_events_insert ON public.search_events;
CREATE POLICY search_events_insert ON public.search_events FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS search_events_update ON public.search_events;
CREATE POLICY search_events_update ON public.search_events FOR UPDATE USING (platform_is_tenant_member(tenant_id)) WITH CHECK (platform_is_tenant_member(tenant_id));
DROP POLICY IF EXISTS search_events_delete ON public.search_events;
CREATE POLICY search_events_delete ON public.search_events FOR DELETE USING (platform_is_tenant_member(tenant_id));
