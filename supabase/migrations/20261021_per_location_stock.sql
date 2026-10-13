-- ============================================================================
-- 20261021_per_location_stock.sql
--
-- Per-location / per-bin stock, built on the movement ledger (Sunny's
-- build order, 2026-10-13): stock must exist per warehouse and bin, the
-- model must be tenant-generic (the SAME tables serve the shop's admin
-- inventory today and a seller's own warehouse stock in the seller portal
-- later), and a fulfillment center must be modelable from day one — an FC
-- is simply another erp_warehouses row (warehouse_type =
-- 'fulfillment_center') owned by whichever tenant operates it, holding
-- stock through the same ledger. No second inventory system is created.
--
-- Design:
--   * erp_inventory_movements stays the ONLY source of truth. Every
--     movement resolves to a warehouse (warehouse_id) and, where a bin is
--     known, a bin (from_location_id / to_location_id →
--     erp_warehouse_locations, the pre-existing warehouse/bin hierarchy).
--   * Historical movements that carried no warehouse (or pointed at
--     another tenant's warehouse row from the tenant migration) resolve
--     to their own tenant's MAIN warehouse, so every pre-existing
--     per-SKU total is unchanged.
--   * erp_stock_levels (view) is the canonical derivation: on-hand /
--     reserved / allocated per (tenant, sku, warehouse, bin), using the
--     established sign convention (quantity is always positive; outbound
--     types 'sale','damage','scrap','ship' subtract) extended with
--     transfer legs (one 'transfer' row: −qty at from_location,
--     +qty at to_location, destination warehouse resolved from the
--     destination bin row). Summed over warehouses/bins it reproduces
--     the old global per-SKU derivation exactly.
--   * erp_inventory_balances is REPURPOSED as the materialized
--     projection of that view (it was a dead 0-row table whose shape —
--     sku × warehouse × location × status with on_hand/reserved/
--     allocated/bin_location columns — is exactly a stock-level cache).
--     It is rebuilt from the ledger by erp_rebuild_stock_balances() and
--     must always reconcile to the view; the ledger wins any disagreement.
--
-- warehouse_type vocabulary (text column, by convention):
--   'store' | 'warehouse' | 'seller_warehouse' | 'fulfillment_center'
-- ============================================================================

-- 1. One DEFAULT bin per warehouse: movements that predate bin tracking
--    (and any write that doesn't name a bin) land here, so per-bin sums
--    always roll up to the warehouse total with nothing unaccounted.
INSERT INTO public.erp_warehouse_locations
  (id, tenant_id, warehouse_id, code, name, location_type,
   is_pickable, is_receiving, is_shipping, is_returns, is_quarantine, is_active)
SELECT gen_random_uuid(), w.tenant_id, w.id, 'DEFAULT',
       'General storage (default bin)', 'general',
       true, true, true, false, false, true
  FROM public.erp_warehouses w
 WHERE NOT EXISTS (
   SELECT 1 FROM public.erp_warehouse_locations l
    WHERE l.tenant_id = w.tenant_id AND l.warehouse_id = w.id AND l.code = 'DEFAULT'
 );

CREATE UNIQUE INDEX IF NOT EXISTS erp_warehouse_locations_tenant_wh_code_key
  ON public.erp_warehouse_locations (tenant_id, warehouse_id, code);

-- 2. Historical movements resolve to their own tenant's MAIN warehouse.
--    Covers warehouse_id IS NULL and rows pointing at a warehouse owned
--    by a different tenant (tenant-migration residue). Global per-SKU
--    totals cannot move: only the warehouse attribution changes.
UPDATE public.erp_inventory_movements m
   SET warehouse_id = (
     SELECT w.id FROM public.erp_warehouses w
      WHERE w.tenant_id = m.tenant_id AND w.is_active
      ORDER BY (w.code = 'MAIN') DESC, w.created_at
      LIMIT 1
   )
 WHERE m.warehouse_id IS NULL
    OR NOT EXISTS (
      SELECT 1 FROM public.erp_warehouses w
       WHERE w.id = m.warehouse_id AND w.tenant_id = m.tenant_id
    );

-- 3. Ledger indexes for the (tenant, warehouse, sku) access pattern the
--    derivation and every per-location read now use.
CREATE INDEX IF NOT EXISTS idx_erp_inv_movements_tenant_wh_sku
  ON public.erp_inventory_movements (tenant_id, warehouse_id, sku_id);
CREATE INDEX IF NOT EXISTS idx_erp_inv_movements_tenant_sku_time
  ON public.erp_inventory_movements (tenant_id, sku_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_erp_inv_movements_from_loc
  ON public.erp_inventory_movements (from_location_id) WHERE from_location_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_erp_inv_movements_to_loc
  ON public.erp_inventory_movements (to_location_id) WHERE to_location_id IS NOT NULL;

-- 4. Canonical per-location derivation.
CREATE OR REPLACE VIEW public.erp_stock_levels AS
WITH legs AS (
  -- Non-transfer movement: one leg at its own warehouse. Outbound types
  -- draw from from_location_id, inbound land at to_location_id; either
  -- may be NULL (pre-bin-tracking rows) and resolves to the warehouse's
  -- DEFAULT bin below.
  SELECT m.tenant_id, m.sku_id, m.warehouse_id,
         CASE WHEN m.movement_type IN ('sale','damage','scrap','ship','pick')
              THEN m.from_location_id ELSE m.to_location_id END AS location_id,
         CASE WHEN m.movement_type IN ('sale','damage','scrap','ship')
              THEN -m.quantity ELSE m.quantity END AS on_hand_delta,
         CASE WHEN m.movement_type = 'reservation' THEN m.quantity
              WHEN m.movement_type = 'reservation_release' THEN -m.quantity
              ELSE 0 END AS reserved_delta,
         CASE WHEN m.movement_type = 'allocation' THEN m.quantity
              WHEN m.movement_type = 'deallocation' THEN -m.quantity
              ELSE 0 END AS allocated_delta
    FROM public.erp_inventory_movements m
   WHERE m.movement_type <> 'transfer' AND m.warehouse_id IS NOT NULL
  UNION ALL
  -- Transfer OUT leg: −qty at the source warehouse / from bin.
  SELECT m.tenant_id, m.sku_id, m.warehouse_id, m.from_location_id,
         -m.quantity, 0, 0
    FROM public.erp_inventory_movements m
   WHERE m.movement_type = 'transfer' AND m.warehouse_id IS NOT NULL
  UNION ALL
  -- Transfer IN leg: +qty at the destination bin's warehouse.
  SELECT m.tenant_id, m.sku_id, dl.warehouse_id, m.to_location_id,
         m.quantity, 0, 0
    FROM public.erp_inventory_movements m
    JOIN public.erp_warehouse_locations dl
      ON dl.id = m.to_location_id AND dl.tenant_id = m.tenant_id
   WHERE m.movement_type = 'transfer'
)
SELECT l.tenant_id, l.sku_id, l.warehouse_id,
       COALESCE(l.location_id, dflt.id) AS location_id,
       SUM(l.on_hand_delta) AS on_hand,
       SUM(l.reserved_delta) AS reserved,
       SUM(l.allocated_delta) AS allocated
  FROM legs l
  LEFT JOIN public.erp_warehouse_locations dflt
    ON dflt.tenant_id = l.tenant_id
   AND dflt.warehouse_id = l.warehouse_id
   AND dflt.code = 'DEFAULT'
 GROUP BY l.tenant_id, l.sku_id, l.warehouse_id,
          COALESCE(l.location_id, dflt.id);

COMMENT ON VIEW public.erp_stock_levels IS
  'Canonical stock derivation from erp_inventory_movements: on_hand/reserved/allocated per (tenant, sku, warehouse, bin). Summed over warehouses and bins it equals the legacy global per-SKU derivation.';

-- 5. Projection rebuild: erp_inventory_balances as a materialized cache
--    of the view. Full-tenant rebuild when p_sku/p_warehouse_id are NULL;
--    scoped rebuild for a single (sku, warehouse) cell after a write.
--    The projection is disposable — it can be dropped and rebuilt from
--    the ledger at any time and must reconcile to erp_stock_levels.
CREATE OR REPLACE FUNCTION public.erp_rebuild_stock_balances(
  p_tenant uuid, p_sku uuid DEFAULT NULL, p_warehouse_id uuid DEFAULT NULL
) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  v_count integer;
BEGIN
  DELETE FROM public.erp_inventory_balances b
   WHERE b.tenant_id = p_tenant
     AND (p_sku IS NULL OR b.sku_id = p_sku)
     AND (p_warehouse_id IS NULL OR b.warehouse_id = p_warehouse_id);

  INSERT INTO public.erp_inventory_balances
    (id, tenant_id, sku_id, warehouse_id, location_id, inventory_status,
     on_hand, reserved, allocated, picked, packed, in_transit,
     unit_cost, bin_location, created_at, updated_at)
  SELECT gen_random_uuid(), sl.tenant_id, sl.sku_id, sl.warehouse_id,
         sl.location_id, 'available'::public.erp_inventory_status,
         sl.on_hand, sl.reserved, sl.allocated, 0, 0, 0,
         COALESCE(s.standard_cost, 0), loc.code, now(), now()
    FROM public.erp_stock_levels sl
    JOIN public.erp_product_skus s
      ON s.id = sl.sku_id AND s.tenant_id = sl.tenant_id
    LEFT JOIN public.erp_warehouse_locations loc
      ON loc.id = sl.location_id AND loc.tenant_id = sl.tenant_id
   WHERE sl.tenant_id = p_tenant
     AND sl.location_id IS NOT NULL
     AND (p_sku IS NULL OR sl.sku_id = p_sku)
     AND (p_warehouse_id IS NULL OR sl.warehouse_id = p_warehouse_id);

  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

COMMENT ON FUNCTION public.erp_rebuild_stock_balances(uuid, uuid, uuid) IS
  'Rebuilds the erp_inventory_balances projection from erp_stock_levels (the movement-ledger derivation). NULL sku/warehouse = whole tenant.';

-- 6. The projection must mirror the ledger EXACTLY — including negative
--    on-hand. Sunny's zero-stock policy (2026-10-13) lets the register
--    sell past proper stock (warn + flag, never block), so a cell's true
--    derived on-hand can be negative; the legacy on_hand >= 0 CHECK
--    would make the rebuild fail precisely on the oversold cells that
--    most need reporting. The workflow quantities (reserved, allocated,
--    picked, packed, in_transit) keep their >= 0 checks — they cannot
--    go negative by construction.
ALTER TABLE public.erp_inventory_balances
  DROP CONSTRAINT IF EXISTS erp_inventory_balances_on_hand_check;
