-- ============================================================================
-- 20261080 · seller_notification_preferences — the §12.5 preferences store
--
-- WHY THIS TABLE (evidence, 2026-10-16):
-- Seller Account → Notifications (§12.5) was a read-only channels report
-- because NO notification-preferences store or writer exists for sellers:
-- the seller account surface has only the seller_notifications FEED
-- (delivered notifications + mark-read, §10.3), which is not a
-- preferences store. The sellers row itself cannot carry the
-- preferences either — lib/sellers/storefront.ts records the live
-- shape: sellers has NO metadata/jsonb column.
--
-- FK shape (reviewed 2026-10-16): seller_id carries a plain
-- REFERENCES sellers(id) — sellers(id) is the primary key. A composite
-- (tenant_id, seller_id) → sellers(tenant_id, id) FK would require a
-- UNIQUE(tenant_id, id) on sellers that is not evidenced anywhere in
-- the repo's migrations, so it is not used; tenant scoping is enforced
-- by the API (seller resolved from the session under the tenant) and
-- the (tenant_id, seller_id) unique index below.
--
-- So this migration creates the missing store, one row per seller:
-- channel toggles (in-portal feed / email / SMS) plus per-event toggles
-- for the event classes the platform actually delivers to sellers
-- (orders, payments, governance, policies, listings, account). The API
-- (GET/POST /api/seller/account/notification-preferences) upserts the
-- caller's own row; the account/notifications page renders working
-- toggles against it. Until this migration is applied the API answers
-- 503 { code: 'preferences_store_missing' } and the page degrades to
-- the honest channels report — it never pretends a toggle saved.
--
-- PARENT TO APPLY: run this file against the live database (Supabase
-- SQL editor or the management API). It is idempotent.
-- ============================================================================

CREATE TABLE IF NOT EXISTS public.seller_notification_preferences (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id),
  seller_id uuid NOT NULL REFERENCES public.sellers(id),
  channel_in_portal boolean NOT NULL DEFAULT true,
  channel_email boolean NOT NULL DEFAULT true,
  channel_sms boolean NOT NULL DEFAULT false,
  event_orders boolean NOT NULL DEFAULT true,
  event_payments boolean NOT NULL DEFAULT true,
  event_governance boolean NOT NULL DEFAULT true,
  event_policies boolean NOT NULL DEFAULT true,
  event_listings boolean NOT NULL DEFAULT true,
  event_account boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
);

CREATE UNIQUE INDEX IF NOT EXISTS seller_notification_preferences_seller_key
  ON public.seller_notification_preferences (tenant_id, seller_id);

ALTER TABLE public.seller_notification_preferences ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS seller_notification_preferences_select ON public.seller_notification_preferences;
CREATE POLICY seller_notification_preferences_select ON public.seller_notification_preferences
  FOR SELECT USING (platform_is_tenant_member(tenant_id));

DROP POLICY IF EXISTS seller_notification_preferences_insert ON public.seller_notification_preferences;
CREATE POLICY seller_notification_preferences_insert ON public.seller_notification_preferences
  FOR INSERT WITH CHECK (platform_is_tenant_member(tenant_id));

DROP POLICY IF EXISTS seller_notification_preferences_update ON public.seller_notification_preferences;
CREATE POLICY seller_notification_preferences_update ON public.seller_notification_preferences
  FOR UPDATE USING (platform_is_tenant_member(tenant_id))
  WITH CHECK (platform_is_tenant_member(tenant_id));

DROP POLICY IF EXISTS seller_notification_preferences_delete ON public.seller_notification_preferences;
CREATE POLICY seller_notification_preferences_delete ON public.seller_notification_preferences
  FOR DELETE USING (platform_is_tenant_member(tenant_id));

GRANT SELECT, INSERT, UPDATE, DELETE ON public.seller_notification_preferences TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.seller_notification_preferences TO service_role;
