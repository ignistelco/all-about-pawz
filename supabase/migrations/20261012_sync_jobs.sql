-- Sync Jobs Table
-- SUPERSEDED (coordinator audit 2026-10-23): the live public.sync_jobs
-- table carries the scheduler shape (job_type, payload, idempotency_key,
-- scheduled_for, started_at, finished_at, result) defined by 20261090,
-- and src/lib/sync/jobs.ts writes exactly that shape. This file's
-- catalog-queue design was never the live one. Do NOT apply; history only.
--
-- Queue for Supabase → Stripe → Algolia sync operations
-- Created: 2026-10-12

CREATE TABLE IF NOT EXISTS sync_jobs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id UUID NOT NULL,
  catalog_item_id UUID REFERENCES commerce_catalog_items(id) ON DELETE CASCADE,
  target TEXT NOT NULL CHECK (target IN ('stripe', 'algolia', 'both')),
  operation TEXT NOT NULL CHECK (operation IN ('upsert', 'delete')),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'processing', 'completed', 'failed')),
  attempts INT DEFAULT 0,
  last_error TEXT,
  created_at TIMESTAMPTZ DEFAULT NOW(),
  updated_at TIMESTAMPTZ DEFAULT NOW(),
  completed_at TIMESTAMPTZ
);

CREATE INDEX IF NOT EXISTS idx_sync_jobs_status ON sync_jobs(status, created_at);
CREATE INDEX IF NOT EXISTS idx_sync_jobs_item ON sync_jobs(catalog_item_id);
CREATE INDEX IF NOT EXISTS idx_sync_jobs_tenant ON sync_jobs(tenant_id, status);

-- Function to enqueue a sync job (called by feed-sync after upsert)
CREATE OR REPLACE FUNCTION enqueue_sync_job(
  p_tenant_id UUID,
  p_catalog_item_id UUID,
  p_target TEXT DEFAULT 'both',
  p_operation TEXT DEFAULT 'upsert'
) RETURNS UUID AS $$
DECLARE
  v_job_id UUID;
BEGIN
  INSERT INTO sync_jobs (tenant_id, catalog_item_id, target, operation)
  VALUES (p_tenant_id, p_catalog_item_id, p_target, p_operation)
  RETURNING id INTO v_job_id;
  RETURN v_job_id;
END;
$$ LANGUAGE plpgsql;

-- Function to get pending jobs (called by sync worker)
CREATE OR REPLACE FUNCTION get_pending_sync_jobs(p_limit INT DEFAULT 100)
RETURNS TABLE (
  id UUID,
  tenant_id UUID,
  catalog_item_id UUID,
  target TEXT,
  operation TEXT,
  attempts INT
) AS $$
BEGIN
  RETURN QUERY
  SELECT sj.id, sj.tenant_id, sj.catalog_item_id, sj.target, sj.operation, sj.attempts
  FROM sync_jobs sj
  WHERE sj.status = 'pending'
  ORDER BY sj.created_at ASC
  LIMIT p_limit
  FOR UPDATE SKIP LOCKED;
END;
$$ LANGUAGE plpgsql;
