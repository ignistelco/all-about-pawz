-- Autoship / Free Shipping Club credit applies only to consumables
-- (food, treats, supplements, flea & tick, litter). Hard goods are one-time.
CREATE OR REPLACE FUNCTION public.is_consumable_type(t text) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT t IS NOT NULL
    AND t !~* '\m(toys?|beds?|bowls?|dishes|apparel|collars?|leads?|harness|decor|filters?|pumps?|tools|travel|crates?|cratemats|bedding|substrates?|light|poop)\M'
    AND t ~* '\m(food|treats?|supplements?|flea|tick|litter|topper|water care|vitamins?)\M'
$$;

UPDATE erp_products ep
SET metadata = jsonb_set(coalesce(ep.metadata,'{}'::jsonb), '{autoship_eligible}',
    to_jsonb(public.is_consumable_type(ep.metadata->>'supplier_product_type')))
WHERE ep.metadata ? 'supplier_product_type';
