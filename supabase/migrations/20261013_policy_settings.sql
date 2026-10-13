-- Deposit + refund policy settings (admin-configurable, replaces hardcoded UI flags).
-- Scope: 'deposits' | 'refunds'. Values stored as text; booleans as 'true'/'false'.
CREATE TABLE IF NOT EXISTS public.policy_settings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  scope text NOT NULL,
  key text NOT NULL,
  value text NOT NULL,
  updated_at timestamptz NOT NULL DEFAULT now(),
  updated_by uuid,
  UNIQUE (tenant_id, scope, key)
);
GRANT SELECT ON public.policy_settings TO anon, authenticated;

-- Seed defaults (idempotent)
INSERT INTO public.policy_settings (tenant_id, scope, key, value) VALUES
  ('b2a3b20c-9816-5518-92db-f9395c063acd', 'deposits', 'enforce_24h', 'true'),
  ('b2a3b20c-9816-5518-92db-f9395c063acd', 'deposits', 'auto_revenue_sweep', 'true'),
  ('b2a3b20c-9816-5518-92db-f9395c063acd', 'deposits', 'vault_enabled', 'true'),
  ('b2a3b20c-9816-5518-92db-f9395c063acd', 'deposits', 'default_deposit_cents', '2500'),
  ('b2a3b20c-9816-5518-92db-f9395c063acd', 'refunds', 'policy_mode', 'strict'),
  ('b2a3b20c-9816-5518-92db-f9395c063acd', 'refunds', 'no_show_window_hours', '24'),
  ('b2a3b20c-9816-5518-92db-f9395c063acd', 'refunds', 'chargeback_fee_cents', '1500'),
  ('b2a3b20c-9816-5518-92db-f9395c063acd', 'refunds', 'approval_required_above_cents', '10000')
ON CONFLICT (tenant_id, scope, key) DO NOTHING;
