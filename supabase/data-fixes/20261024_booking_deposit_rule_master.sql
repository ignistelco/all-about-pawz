-- 20261024_booking_deposit_rule_master.sql
-- Booking deposit = the TENANT's booking-rule setting (Sunny ruling
-- 2026-10-13). The booking flow, portal pay action, and payment applier
-- previously read a global $25 constant (DEPOSIT_CENTS). They now read
-- the tenant's stored rule from cms_global_content:
--   booking_require_deposit / booking_deposit_flat_amount /
--   booking_deposit_percent   (locale 'en-US')
-- This seed stores master's rule at exactly what the constant charged —
-- deposit required, $25 flat — so the shop's live charge does not
-- change. The amounts are now tenant configuration, editable in
-- Settings -> Booking Rules. Applied live via the Management API on
-- 2026-10-13; kept here as the record.
INSERT INTO public.cms_global_content
  (id, tenant_id, content_key, label, value_text, content_group, locale, created_at, updated_at)
VALUES
  (gen_random_uuid(), 'b2a3b20c-9816-5518-92db-f9395c063acd', 'booking_require_deposit', 'Require Upfront Deposit', 'true', 'general', 'en-US', now(), now()),
  (gen_random_uuid(), 'b2a3b20c-9816-5518-92db-f9395c063acd', 'booking_deposit_flat_amount', 'Flat Deposit Amount', '25', 'general', 'en-US', now(), now()),
  (gen_random_uuid(), 'b2a3b20c-9816-5518-92db-f9395c063acd', 'booking_deposit_percent', 'Deposit Percentage', '25', 'general', 'en-US', now(), now())
ON CONFLICT (tenant_id, content_key, locale)
DO UPDATE SET value_text = EXCLUDED.value_text, label = EXCLUDED.label, updated_at = now();
