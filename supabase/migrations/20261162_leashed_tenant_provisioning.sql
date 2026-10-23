-- ============================================================================
-- 20261162 — Leashed tenant provisioning (RECORD ONLY)
--
-- Per the standing ruling, schema changes are executed directly against
-- the live Supabase database on owner approval; this file is the
-- bookkeeping record for the Leashed SaaS tenant provisioning build
-- (branch agent/tenant-provisioning). Nothing in this build required new
-- tables or columns: public.tenants already carries tenant_kind,
-- plan_tier, subscription_status, stripe_customer_id,
-- stripe_subscription_id and stripe_connect_account_id, and
-- portal_module_permissions / tenant_memberships / organizations /
-- sellers / tenant_locations all exist.
--
-- Two idempotency anchors the provisioning service leans on. Both are
-- written defensively (IF NOT EXISTS) so applying this record is safe
-- whether or not the live database already carries them:
--   1. tenants.slug is the subdomain + provisioning anchor — it must be
--      unique platform-wide.
--   2. portal_module_permissions grants are keyed by
--      (tenant_id, portal_user_id, module_key) — the service also does a
--      NOT EXISTS check before inserting, so this index is a backstop.
-- ============================================================================

CREATE UNIQUE INDEX IF NOT EXISTS tenants_slug_unique
  ON public.tenants (slug);

CREATE UNIQUE INDEX IF NOT EXISTS portal_module_permissions_grant_unique
  ON public.portal_module_permissions (tenant_id, portal_user_id, module_key);

-- ----------------------------------------------------------------------------
-- OPERATOR STEP (not DDL): the Leashed Stripe price.
--
-- Provisioning reads the Stripe price id for the Leashed monthly plan
-- from app_settings key 'leashed.stripe_price_id' and REFUSES with
-- LEASHED_PRICE_NOT_CONFIGURED while it is unset — no price id is ever
-- invented in code. After creating the Leashed product/price in Stripe
-- (doctrine price: $79/month — note the onboarding welcome email in
-- src/app/api/onboarding/_lib.ts currently quotes $69/month; reconcile
-- before the first tenant is activated), stamp the real price id:
--
-- INSERT INTO public.app_settings (key, value)
-- VALUES ('leashed.stripe_price_id', '"price_REPLACE_WITH_THE_REAL_ID"'::jsonb)
-- ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
-- ----------------------------------------------------------------------------
