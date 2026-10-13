-- Promotion scope + claim model (B.5 coupon generator, Sunny 2026-10-13).
-- A PROMOTION is the discount rule; a code (commerce_coupons row) is one
-- way to claim it; is_automatic promotions apply without a code.
-- Scope is a SET of targets (commerce_promotion_targets): any mix of
-- catalog products (target_kind='product', target_id = commerce_catalog_items.id)
-- and taxonomy nodes at any level (target_kind='taxonomy',
-- target_id = taxonomy_nodes.id; a node covers its whole subtree).
-- No targets = whole cart. Applied live 2026-10-13 via Management API.

ALTER TABLE public.commerce_promotions
  ADD COLUMN IF NOT EXISTS is_automatic boolean NOT NULL DEFAULT false;

CREATE TABLE IF NOT EXISTS public.commerce_promotion_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL REFERENCES public.tenants(id) ON DELETE CASCADE,
  promotion_id uuid NOT NULL,
  target_kind text NOT NULL CHECK (target_kind IN ('product', 'taxonomy')),
  target_id text NOT NULL,
  target_label text,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT commerce_promotion_targets_unique UNIQUE (promotion_id, target_kind, target_id),
  CONSTRAINT commerce_promotion_targets_promotion_fk FOREIGN KEY (tenant_id, promotion_id)
    REFERENCES public.commerce_promotions(tenant_id, id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS commerce_promotion_targets_promotion_idx
  ON public.commerce_promotion_targets (promotion_id);
