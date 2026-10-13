-- ============================================================================
-- 20261023_staff_register_pin.sql
--
-- Register access PIN (Sunny's design, 2026-10-13): "the pin number is
-- only for them to get access to the register." Opening a register
-- session requires the cashier's OWN PIN — it is an access gate, NOT a
-- variance or manager-approval system, and nothing else consumes it.
--
-- The PIN lives on the staff profile (crm_staff), stored ONLY as a
-- scrypt hash (format: scrypt$<N>$<salt hex>$<hash hex>, see
-- src/lib/enterprise/register-pin.ts). NULL = no PIN set — the register
-- refuses to open and tells the cashier to set one; it never silently
-- passes. No API ever returns this column.
-- ============================================================================

ALTER TABLE public.crm_staff
  ADD COLUMN IF NOT EXISTS register_pin_hash text;

COMMENT ON COLUMN public.crm_staff.register_pin_hash IS
  'Scrypt hash of the staff member''s register-access PIN (access only — not an approval/variance credential). NULL = PIN not set; register-open refuses with pin_not_set.';
