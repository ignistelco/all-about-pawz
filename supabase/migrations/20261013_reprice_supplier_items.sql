-- Reprice supplier-sourced items: price = supplier cost x pricing.markup_multiplier.
-- Cost is erp_products.default_unit_price (verified equal to the Pet Drop feed price).
-- A blanket 2x (and 4x on ~600 items) had been applied to the sellable price.
-- Originals are kept in pricing_backup_20261013 for rollback.

CREATE TABLE IF NOT EXISTS pricing_backup_20261013 (
  kind text NOT NULL, ref_id uuid NOT NULL, old_price numeric, old_cost numeric, old_compare_at numeric,
  PRIMARY KEY (kind, ref_id)
);

INSERT INTO pricing_backup_20261013 (kind, ref_id, old_price, old_cost)
SELECT 'sku', es.id, es.unit_price, es.standard_cost
  FROM erp_product_skus es JOIN erp_products ep ON ep.id = es.product_id
 WHERE ep.metadata->>'supplier_id' IS NOT NULL AND ep.default_unit_price > 0
ON CONFLICT DO NOTHING;

INSERT INTO pricing_backup_20261013 (kind, ref_id, old_price, old_cost, old_compare_at)
SELECT 'price', cp.id, cp.price, cp.cost_price, cp.compare_at_price
  FROM commerce_prices cp
  JOIN commerce_catalog_items ci ON ci.id = cp.catalog_item_id
  JOIN erp_product_skus es ON es.id = ci.sku_id
  JOIN erp_products ep ON ep.id = es.product_id
 WHERE ep.metadata->>'supplier_id' IS NOT NULL AND ep.default_unit_price > 0
ON CONFLICT DO NOTHING;

INSERT INTO app_settings (key, value) VALUES ('pricing.markup_multiplier', '1.55')
ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value;

UPDATE erp_product_skus es
   SET unit_price = ROUND(ep.default_unit_price * 1.55, 2),
       standard_cost = ep.default_unit_price
  FROM erp_products ep
 WHERE ep.id = es.product_id
   AND ep.metadata->>'supplier_id' IS NOT NULL AND ep.default_unit_price > 0;

UPDATE commerce_prices cp
   SET price = ROUND(ep.default_unit_price * 1.55, 2),
       cost_price = ep.default_unit_price,
       compare_at_price = CASE WHEN cp.compare_at_price > ROUND(ep.default_unit_price * 1.55, 2)
                               THEN cp.compare_at_price ELSE NULL END
  FROM commerce_catalog_items ci
  JOIN erp_product_skus es ON es.id = ci.sku_id
  JOIN erp_products ep ON ep.id = es.product_id
 WHERE ci.id = cp.catalog_item_id
   AND ep.metadata->>'supplier_id' IS NOT NULL AND ep.default_unit_price > 0;
