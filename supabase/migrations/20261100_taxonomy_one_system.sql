-- 20261100 — FRONT 1: taxonomy_nodes becomes the ONE category system.
--
-- Applied directly to live Supabase 2026-10-23 (house rule: migration files
-- are the record; the live apply is the mechanism). What this records:
--
--   1. Backfill: every commerce_catalog_items row that carried no
--      metadata.taxonomy_node_ids but had an ERP primary taxonomy link
--      (item -> sku -> erp_product_skus.product_id ->
--      product_taxonomy_nodes.is_primary) received that node id.
--      315 items updated (17,126 -> 17,441 with node ids); the
--      trg_cci_taxonomy_sync trigger materialized the qualifying pairs
--      into commerce_catalog_item_taxonomy (15,236 -> 15,260). After this
--      step ZERO shop-visible items (active + sellable +
--      ecommerce_enabled) are uncategorized.
--
--   2. taxonomy_category_bridge: the durable old->new category map.
--      pet_product_categories (90 rows, dog-only legacy tree) bridged to
--      published taxonomy_nodes inside the dog subtree (/shop/dog/%):
--        - 8 by exact slug,
--        - 32 by curated department aliases (the same alias knowledge the
--          storefront resolvers carry: GROUP_ALIASES / ANIMAL_GROUP_ALIASES
--          / LEGACY_SUB_ALIASES in src/lib/shop/taxonomy-db.ts and the
--          displaySlug overrides in src/lib/shop/catalog.ts),
--        - 33 by leaf aliases verified against live node slugs.
--      73 of 90 bridged. The 17 with NO live node (pet-supplies root,
--      muzzles, nursing-supplies, fountains, styptic-gels-powders,
--      hair-removal-mitts-rollers, colognes, stairs-steps, sweaters,
--      sunglasses, necklaces-pendants, hoodies, hats, hair-accessories,
--      dresses, boots-paw-protectors, bandanas) stay unbridged on purpose:
--      the live taxonomy has no such node, and inventing one would put
--      filters on pages that do not exist.
--
--   3. pet_category_filters.taxonomy_node_id: the legacy filter-assignment
--      table gains the node reference; 477 of 557 rows populated from the
--      bridge (the other 80 rows hang on the 17 unbridged categories).
--
--   4. node_filters (the LIVE facet-assignment store the shop PLP reads
--      via v_node_filter_spec): the remapped assignments were materialized
--      where the legacy filter's slug matches an attributes slug:
--      +248 rows (759 -> 1,007), value_source 'predefined',
--      display_type 'checkbox', added_by 'admin'.
--
-- The old tables are NOT dropped. The storefront stops reading them
-- (companion code change on branch agent/front-taxonomy).

-- (1) Backfill ------------------------------------------------------------
UPDATE commerce_catalog_items ci
   SET metadata = jsonb_set(COALESCE(ci.metadata, '{}'::jsonb),
                            '{taxonomy_node_ids}',
                            jsonb_build_array(ptn.taxonomy_node_id::text))
  FROM erp_product_skus sku, product_taxonomy_nodes ptn
 WHERE sku.id = ci.sku_id
   AND ptn.product_id = sku.product_id
   AND ptn.is_primary
   AND jsonb_array_length(COALESCE(ci.metadata->'taxonomy_node_ids', '[]'::jsonb)) = 0;

-- (2) Bridge table ----------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.taxonomy_category_bridge (
  old_category_id   bigint PRIMARY KEY,
  taxonomy_node_id  uuid NOT NULL,
  method            text NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now()
);

-- Pass 1+2 (exact slug, then department/leaf aliases) were applied as two
-- INSERT ... SELECT statements over a dog-subtree CTE that picks, per old
-- category, the candidate node with the largest subtree item count
-- (commerce_catalog_item_taxonomy rollup by taxonomy_nodes.path prefix).
-- Alias pairs (old slug -> live slug), pass 2 departments:
--   dog-feeding-watering-supplies|feeding-watering-supplies -> bowls-feeding
--   dog-beds-furniture|beds-furniture -> dog-beds
--   dog-treat-cookies-biscuits-snacks -> dog-treats
--   snacks|biscuits|cookies -> dog-biscuits-cookies-snacks
--   dog-apparel-accessories|apparel-accessories -> dog-clothes-accessories
--   carriers-travel-products -> dog-outdoor-travel-gear
--   strollers|slings|purses|carriers|bicycle-trailers|bicycle-carriers|
--     backpack-carriers|backpacks -> travel-gear-carriers
--   car-travel-accessories -> car-accessories
--   health-supplies -> health-wellness
--   supplements-vitamins -> dog-vitamins-supplements
--   itch-remedies -> dog-allergy-medicine-itch-relief
--   hip-joint-care -> hip-joint-supplements-for-dog
--   eye-care|ear-care -> dog-ear-eye-care-2 (pass 2; superseded by pass 3
--     leaf alias to dog-ear-eye-care, the node that exists in the dog tree)
--   dna-tests -> dog-dna-tests-test-kits
--   digestive-remedies -> probiotics-for-dogs
--   grooming-essentials -> grooming
--   shower-bath-supplies -> dog-dog-bathing-equipment-supplies
--   grooming-wipes -> wipes
--   claw-care -> dog-dog-paw-nail-care
--   cold-weather-coats -> coats-jackets
--   chew-toys -> dog-chew-toys
-- Pass 3 leaf aliases additionally included: tracking-collars (activity/
--   location-trackers), dog-id-tags(+accessories), dog-leashes,
--   dog-harnesses, dog-collars, dog-ear-eye-care (eye/ear-care),
--   lick-snuffle-mats-for-dogs, dog-food-storage, placemats/dog-placemats
--   (feeding-mats), dog-bowls/bowls, automatic-dog-feeders/automatic-feeder,
--   dog-brushes-combs-and-deshedding-tools (shedding-tools, brushes),
--   dog-hair-clippers-shears-and-blades (scissors, electric-clippers-blades),
--   sprays-deodorizers (deodorizers, dander-remover-sprays), brushes-combs /
--   grooming-tools (combs, dematting-tools), dog-couches-sofa-beds,
--   dog-crates-kennels (furniture-style-crates), pillow-bed(s) (bed-pillows),
--   dog-crate-mats-pads/crate-mats-pads (bed-mats), liners-protectors
--   (bed-liners), blankets-throws/dog-blankets-throws-bed-covers
--   (bed-blankets), dog-shirts-and-tank-tops, dog-coats-and-jackets/
--   coats-jackets (raincoats), dog-life-jackets-and-swimsuits, costume,
--   dog-dog-shampoos-conditioners-sprays (medicated-shampoos).
-- Full executable bridge SQL: workspace/front-taxonomy-work/bridge_insert.sql
-- and bridge2.sql (session record).

-- (3) Legacy filter assignments gain the node reference ---------------------
ALTER TABLE public.pet_category_filters
  ADD COLUMN IF NOT EXISTS taxonomy_node_id uuid;

UPDATE public.pet_category_filters f
   SET taxonomy_node_id = b.taxonomy_node_id
  FROM public.taxonomy_category_bridge b
 WHERE b.old_category_id = f.category_id;

-- (4) Materialize into the live facet store ---------------------------------
INSERT INTO public.node_filters
       (node_id, attribute_id, sort_order, value_source, display_type,
        is_required, added_by)
SELECT node_id, attribute_id, sort_order, 'predefined', 'checkbox',
       is_required, 'admin'
  FROM (
    SELECT DISTINCT ON (f.taxonomy_node_id, a.id)
           f.taxonomy_node_id AS node_id, a.id AS attribute_id,
           COALESCE(f.display_order, 0) AS sort_order,
           COALESCE(f.is_required, false) AS is_required
      FROM public.pet_category_filters f
      JOIN public.pet_product_filters pf ON pf.id = f.filter_id
      JOIN public.attributes a ON a.slug = pf.slug
     WHERE f.taxonomy_node_id IS NOT NULL
     ORDER BY f.taxonomy_node_id, a.id, f.display_order
  ) s
 WHERE NOT EXISTS (SELECT 1 FROM public.node_filters nf
                    WHERE nf.node_id = s.node_id
                      AND nf.attribute_id = s.attribute_id);
