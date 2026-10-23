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
-- OPERATOR STEP — DONE 2026-10-23 on Sunny's order (12:01 EDT ruling).
--
-- Stripe objects created in the live account (idempotent — reuse, never
-- duplicate): product "Leashed" = prod_VUkVeHSMVfSJSs; recurring monthly
-- USD price $79.00 = price_1UTl0oPbnw7rKRI2fQ1HIFle. The setting was
-- stamped live and verified by SELECT:
--
-- INSERT INTO public.app_settings (key, value)
-- VALUES ('leashed.stripe_price_id', '"price_1UTl0oPbnw7rKRI2fQ1HIFle"'::jsonb)
-- ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;
--
-- Provisioning reads the price id from that key and REFUSES with
-- LEASHED_PRICE_NOT_CONFIGURED while it is unset — no price id is ever
-- invented in code. Trial terms wired in src/lib/tenants/provision.ts
-- (same ruling): the subscription starts on a 30-day free trial, $0
-- today, the tenant's card is collected up front (attached + set as the
-- customer's default payment method), and it auto-renews at $79/month
-- when the trial ends; with no card on file the trial cancels at its
-- end (trial_settings.end_behavior.missing_payment_method = 'cancel').
-- The onboarding welcome email quote was reconciled to $79 at eece6af9.
-- ----------------------------------------------------------------------------
