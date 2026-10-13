-- Per-tenant backups as a PAID add-on (2026-10-13).
--
-- Before this migration there was NO backup mechanism in the app:
-- platform_backups held exactly one row, stuck at status='running' since
-- 2026-10-03 (placeholder tenant), and the system "Run Backup" quick action
-- honestly returned 501. This migration adds the entitlement flag the real
-- engine gates on; the engine itself lives in src/lib/backups/engine.ts and
-- the archives land in the private `tenant-backups` storage bucket created
-- below.
--
-- Entitlement design: billing state for a tenant already lives as columns on
-- public.tenants (plan_tier, subscription_status, stripe_* ids) — there is
-- no tenant_addons table — so the add-on flag follows the same pattern.
-- Every tenant defaults to NOT entitled; the flag is flipped when the tenant
-- purchases the add-on. The master tenant (All About Pawz) is enabled here.

ALTER TABLE public.tenants
  ADD COLUMN IF NOT EXISTS backup_addon_enabled boolean NOT NULL DEFAULT false;

COMMENT ON COLUMN public.tenants.backup_addon_enabled IS
  'Paid add-on: nightly tenant data backups + downloadable archives (src/lib/backups/engine.ts). Enforced server-side in the backups API, cron, and the system run_backup quick action.';

-- Master tenant (All About Pawz) has the add-on.
UPDATE public.tenants
   SET backup_addon_enabled = true
 WHERE id = 'b2a3b20c-9816-5518-92db-f9395c063acd';

-- Private bucket for backup archives. Object path convention:
--   tenant-backups/<tenant_id>/<timestamp>.json
-- Private: downloads are only ever handed out as 1-hour signed URLs minted
-- for the owning tenant by /api/admin/settings/backups/[id]/download.
INSERT INTO storage.buckets (id, name, public)
VALUES ('tenant-backups', 'tenant-backups', false)
ON CONFLICT (id) DO NOTHING;
