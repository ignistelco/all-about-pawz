-- Shipping baked into the displayed price:  price = ROUND(cost x markup, 2) + shipping_tier
-- Members of the Free Shipping Club (or an active Bath Club) get shipping_cost credited back at checkout.

ALTER TABLE commerce_prices ADD COLUMN IF NOT EXISTS shipping_cost numeric(10,2) NOT NULL DEFAULT 0;

-- Tiers are owner-editable (app_settings). maxLb null = open-ended top tier.
INSERT INTO app_settings (key, value, description) VALUES
  ('shipping.tiers',
   '[{"maxLb":2,"cents":849},{"maxLb":5,"cents":1099},{"maxLb":10,"cents":1399},{"maxLb":20,"cents":1849},{"maxLb":null,"cents":2499}]',
   'Flat shipping baked into displayed prices, by item weight (lb). Re-run shipping_apply_tiers() after editing.'),
  ('shipping.club_monthly_cents', '999', 'Free Shipping Club — monthly price in cents'),
  ('shipping.club_annual_cents', '9900', 'Free Shipping Club — annual price in cents')
ON CONFLICT (key) DO NOTHING;

-- Normalise SKU weight to pounds. Supplier rows carry weight_uom='lb'; legacy store rows hold grams with no unit.
CREATE OR REPLACE FUNCTION sku_weight_lb(w numeric, uom text) RETURNS numeric LANGUAGE sql IMMUTABLE AS $$
  SELECT CASE
    WHEN w IS NULL OR w <= 0 THEN 0
    WHEN lower(coalesce(uom, '')) IN ('lb', 'lbs') THEN w
    WHEN lower(coalesce(uom, '')) = 'oz' THEN w / 16.0
    WHEN lower(coalesce(uom, '')) = 'kg' THEN w * 2.20462
    ELSE w / 453.592
  END
$$;

CREATE OR REPLACE FUNCTION shipping_cost_for_lb(lb numeric) RETURNS numeric LANGUAGE sql STABLE AS $$
  SELECT (t.cents / 100.0)::numeric(10,2)
    FROM app_settings s,
         LATERAL jsonb_to_recordset(s.value::jsonb) AS t("maxLb" numeric, cents int)
   WHERE s.key = 'shipping.tiers'
     AND (t."maxLb" IS NULL OR coalesce(lb, 0) <= t."maxLb")
   ORDER BY t."maxLb" ASC NULLS LAST
   LIMIT 1
$$;

-- Recompute every priced item: shipping from weight, price = cost x markup + shipping.
-- Only rows whose cost is known are touched; rows the owner priced by hand (no cost) are left alone.
CREATE OR REPLACE FUNCTION shipping_apply_tiers() RETURNS integer LANGUAGE plpgsql AS $$
DECLARE
  mult numeric := coalesce((SELECT value::text::numeric FROM app_settings WHERE key = 'pricing.markup_multiplier'), 1.55);
  n integer;
BEGIN
  WITH calc AS (
    SELECT cp.id,
           shipping_cost_for_lb(sku_weight_lb(es.weight, es.weight_uom)) AS ship,
           ROUND(cp.cost_price * mult, 2) AS base
      FROM commerce_prices cp
      JOIN commerce_catalog_items ci ON ci.id = cp.catalog_item_id
      JOIN erp_product_skus es ON es.id = ci.sku_id
     WHERE cp.cost_price > 0
  )
  UPDATE commerce_prices cp
     SET shipping_cost = calc.ship,
         price = calc.base + calc.ship,
         compare_at_price = CASE WHEN cp.compare_at_price > calc.base + calc.ship THEN cp.compare_at_price ELSE NULL END
    FROM calc WHERE calc.id = cp.id;
  GET DIAGNOSTICS n = ROW_COUNT;

  UPDATE erp_product_skus es
     SET unit_price = cp.price
    FROM commerce_catalog_items ci
    JOIN commerce_prices cp ON cp.catalog_item_id = ci.id AND cp.cost_price > 0
   WHERE ci.sku_id = es.id;
  RETURN n;
END $$;

CREATE TABLE IF NOT EXISTS shipping_memberships (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  email text NOT NULL,
  stripe_customer_id text,
  stripe_subscription_id text UNIQUE,
  stripe_checkout_session_id text,
  status text NOT NULL DEFAULT 'pending',
  billing_interval text NOT NULL DEFAULT 'monthly',
  current_period_end timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS shipping_memberships_email_idx ON shipping_memberships (lower(email));
ALTER TABLE shipping_memberships ENABLE ROW LEVEL SECURITY;

SELECT shipping_apply_tiers();
