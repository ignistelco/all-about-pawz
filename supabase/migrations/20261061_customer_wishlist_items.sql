-- 20261061: account-backed customer wishlist (Customer Portal §2.3).
-- The wish list was browser-localStorage only, so it died with the
-- device. This store is keyed to the CRM customer record; the shop's
-- heart buttons and the portal Wish List page read/write it through
-- /api/customer/wishlist, with localStorage kept as the guest cache.
-- Applied live via the Supabase Management API on 2026-10-23; this
-- file is the record.
CREATE TABLE IF NOT EXISTS public.customer_wishlist_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  customer_id uuid NOT NULL REFERENCES public.crm_customers(id) ON DELETE CASCADE,
  product_id text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, customer_id, product_id)
);
CREATE INDEX IF NOT EXISTS customer_wishlist_items_customer_idx
  ON public.customer_wishlist_items (tenant_id, customer_id, created_at DESC);
