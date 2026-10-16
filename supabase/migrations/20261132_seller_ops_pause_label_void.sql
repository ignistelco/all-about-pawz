-- 20261132_seller_ops_pause_label_void.sql
-- Seller Center E/F/G completion audit (2026-10-16):
--   E.8 Pause operations — a real seller-level operations flag the
--     orders surface honors. Until now "pause" only filed a support
--     ticket; there was no flag anywhere in the schema. The flag lives
--     on the sellers row itself (the account the orders belong to):
--     while operations_paused is true, acknowledge / ship / label
--     purchases are refused by the orders APIs and the orders list
--     reports the pause so every orders surface can show it.
--   G.4 Void label — seller_shipping_labels carried no state, so a
--     purchased label could never be marked void. Adds the void state
--     (status 'active' | 'voided', when, and why). The void itself is
--     the house record-level void (the admin reroute flow's semantics):
--     the label row is marked voided and, when it is still the order's
--     live label, the order's tracking is cleared and the order returns
--     to unshipped so a replacement label can be bought.
-- Additive only, idempotent. Applied live via Management API 2026-10-16.

ALTER TABLE public.sellers
  ADD COLUMN IF NOT EXISTS operations_paused boolean NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS operations_pause_from date,
  ADD COLUMN IF NOT EXISTS operations_pause_to date,
  ADD COLUMN IF NOT EXISTS operations_pause_note text,
  ADD COLUMN IF NOT EXISTS operations_paused_at timestamptz;

ALTER TABLE public.seller_shipping_labels
  ADD COLUMN IF NOT EXISTS status text NOT NULL DEFAULT 'active',
  ADD COLUMN IF NOT EXISTS voided_at timestamptz,
  ADD COLUMN IF NOT EXISTS void_reason text;
