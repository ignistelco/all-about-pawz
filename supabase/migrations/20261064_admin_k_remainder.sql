-- 20261064 · Admin K remainder stores (K1 impersonation sessions · K2 manual
-- overrides · K5 feature flags · K3 vet notifications).
--
-- RECORD ONLY — this file is kept on the branch as the record of the DDL.
-- The schema itself was applied DIRECTLY against the live Supabase database
-- (Management API) on 2026-10-14, per Sunny's ruling: schema lives in
-- Supabase; migration files never push schema live.
--
-- Why these stores exist: the Admin Portal Tree (§K) designs them and the
-- live schema carried none of them (firsthand census, 2026-10-14):
--   * K1 Impersonation — no impersonation record existed anywhere.
--   * K2 Manual Overrides — no override record existed anywhere.
--   * K5 Feature Flags — no flags store existed; the only flags surface was
--     a local-useState matrix in CustomerPortalScreen that persisted nothing.
--   * K3 "Broadcast to vets" — employee_notifications / seller_notifications /
--     customer_notifications exist; NO vet notification store existed.
--
-- Discipline mirrored from the platform's own stores: RLS ENABLED with zero
-- policies on all four (the app reaches them through the owner-role pool,
-- exactly like the telemed stores created under 20261062); reasons are
-- database-required on the two governed-act stores (a reason-less
-- impersonation or override is refused by the CHECK, not by politeness);
-- feature flags are PER-TENANT rows (the marketplace configuration
-- principle: defaults are per-tenant, never global-from-first-tenant) —
-- "global" is an AUDIENCE in the tree's K5 leaves, not a tenant escape.

CREATE TABLE public.admin_impersonation_sessions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  admin_actor_id uuid,
  admin_email text NOT NULL,
  admin_staff_id uuid,
  target_type text NOT NULL CHECK (target_type IN ('seller', 'customer', 'employee', 'groomer', 'vet')),
  target_id text NOT NULL,
  target_label text,
  target_auth_user_id text,
  reason text NOT NULL CHECK (btrim(reason) <> ''),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'ended')),
  started_at timestamptz NOT NULL DEFAULT now(),
  ended_at timestamptz,
  ended_by text,
  ip_address text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'active' OR ended_at IS NOT NULL)
);
CREATE INDEX admin_impersonation_sessions_tenant_status_idx
  ON public.admin_impersonation_sessions (tenant_id, status);
CREATE INDEX admin_impersonation_sessions_tenant_started_idx
  ON public.admin_impersonation_sessions (tenant_id, started_at DESC);
ALTER TABLE public.admin_impersonation_sessions ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.admin_manual_overrides (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  override_type text NOT NULL CHECK (override_type IN ('price', 'commission', 'kpi', 'status', 'hold')),
  target_type text NOT NULL,
  target_id text NOT NULL,
  target_label text,
  field text NOT NULL,
  before_value jsonb,
  after_value jsonb,
  reason text NOT NULL CHECK (btrim(reason) <> ''),
  actor_id uuid,
  actor_email text,
  reverts_override_id uuid REFERENCES public.admin_manual_overrides(id),
  ip_address text,
  applied_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX admin_manual_overrides_tenant_applied_idx
  ON public.admin_manual_overrides (tenant_id, applied_at DESC);
CREATE INDEX admin_manual_overrides_tenant_type_idx
  ON public.admin_manual_overrides (tenant_id, override_type);
ALTER TABLE public.admin_manual_overrides ENABLE ROW LEVEL SECURITY;

CREATE TABLE public.platform_feature_flags (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  audience text NOT NULL CHECK (audience IN ('seller', 'customer', 'employee', 'vet', 'global')),
  flag_key text NOT NULL CHECK (btrim(flag_key) <> ''),
  description text,
  enabled boolean NOT NULL DEFAULT false,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, audience, flag_key)
);
CREATE INDEX platform_feature_flags_tenant_audience_idx
  ON public.platform_feature_flags (tenant_id, audience);
ALTER TABLE public.platform_feature_flags ENABLE ROW LEVEL SECURITY;

-- Mirrors public.seller_notifications / public.employee_notifications
-- column-for-column, vet-keyed (the telemed stores carry the vet FK).
CREATE TABLE public.vet_notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  vet_id uuid NOT NULL REFERENCES public.veterinarians(id),
  notification_type text NOT NULL,
  title text,
  body text,
  is_read boolean DEFAULT false,
  link text,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX vet_notifications_tenant_vet_idx
  ON public.vet_notifications (tenant_id, vet_id, created_at DESC);
ALTER TABLE public.vet_notifications ENABLE ROW LEVEL SECURITY;
