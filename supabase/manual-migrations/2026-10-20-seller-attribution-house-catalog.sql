-- ============================================================================
-- MIGRATION — Attach the house catalog to the All About Pawz seller
-- ============================================================================
-- Problem: the sellers table holds exactly one approved seller — All About
-- Pawz (first_party) — but NO catalog item is attributed to it. The
-- attribution legs the platform reads are:
--   A. seller_listings (governed offers)            — 0 rows
--   B. commerce_catalog_items.metadata->>'seller_id' — set on 0 items
-- So every surface fell back to "house stock, deliberately unlinked":
-- product cards printed "Shop All About Pawz" as dead text inside the
-- PDP link, and the PDP's shop door depended on a runtime patch query
-- with a scroll-to-preview fallback when the query missed.
--
-- Fix: stamp every tenant catalog item that carries no seller_id with
-- the house seller's id (attribution leg B — the seller's OWN catalog
-- items). After this runs:
--   * /seller/all-about-pawz reads its products natively through leg B
--   * loadSoldByForItems resolves house items WITH an href
--     (/seller/all-about-pawz), so cards, grids, search, rails and the
--     PDP all link to the shop from one source of truth
--   * items a future seller owns are never touched — the stamp only
--     fills rows where seller_id is absent
--
-- Idempotent: re-running changes nothing (the WHERE clause skips rows
-- that already carry a seller_id).
-- ============================================================================

BEGIN;

-- 1) Stamp the house catalog -------------------------------------------------
WITH house AS (
  SELECT id::text AS seller_id
    FROM public.sellers
   WHERE tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'
     AND seller_type = 'first_party'
     AND status = 'approved'
     AND COALESCE(slug, '') <> ''
   ORDER BY created_at ASC
   LIMIT 1
)
UPDATE public.commerce_catalog_items ci
   SET metadata = COALESCE(ci.metadata, '{}'::jsonb)
                  || jsonb_build_object('seller_id', (SELECT seller_id FROM house))
 WHERE ci.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'
   AND COALESCE(ci.metadata->>'seller_id', '') = ''
   AND EXISTS (SELECT 1 FROM house);

COMMIT;

-- 2) Verification ------------------------------------------------------------
-- Attributed items (expect: the full tenant catalog):
--   SELECT count(*) FROM public.commerce_catalog_items
--    WHERE tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'
--      AND metadata->>'seller_id' = '<house seller id>';
-- Still unattributed (expect 0):
--   SELECT count(*) FROM public.commerce_catalog_items
--    WHERE tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'
--      AND COALESCE(metadata->>'seller_id', '') = '';

-- 3) Rollback (only if ever needed) -------------------------------------------
-- UPDATE public.commerce_catalog_items
--    SET metadata = metadata - 'seller_id'
--  WHERE tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'
--    AND metadata->>'seller_id' = '<house seller id>';
