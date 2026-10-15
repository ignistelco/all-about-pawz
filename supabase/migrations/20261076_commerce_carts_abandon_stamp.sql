-- 20261076: abandoned-cart recovery stamp on commerce_carts.
-- Executed directly in live Supabase 2026-10-15 (Management API); this file
-- is the record only, per the standing schema rule.
alter table public.commerce_carts
  add column if not exists abandon_email_sent_at timestamptz;
