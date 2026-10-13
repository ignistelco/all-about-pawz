-- Kole Imports supplier record + category mapping seeds (2026-10-13).
--
-- The supplier row makes Kole selectable on the admin product form and
-- joinable from the Supplier Orders desk (supplier_id = 'koleimports',
-- the same key stamped into erp_products / catalog metadata at sync).
--
-- The mapping rows follow the supplier_category_mapping pattern every
-- feed supplier uses: lookup_key is the normalized subcategory group the
-- Kole adapter classifies into; primary_category / categories are
-- taxonomy_nodes names the sync resolves to node ids. Kole's assortment
-- is pet-generic, so the landings are the generic category nodes that
-- exist in the tenant taxonomy (verified live 2026-10-13: Toys x5,
-- Grooming x3, Bowls & Feeders x2, Cleanup & Potty x2, Apparel x1,
-- Collars & Leashes x1, Collars, Harnesses & Leashes x1,
-- Furniture & Scratchers x1).
--
-- Idempotent: safe to re-run.

INSERT INTO public.commerce_suppliers (id, name, site_url, order_url, method, active, notes)
SELECT 'koleimports', 'Kole Imports', 'https://www.koleimports.com',
       'https://dropship.koleimports.com', 'api', true,
       'Dropship via API + XML feed. Credentials in Vercel env (KOLE_ACCOUNT_ID / KOLE_API_KEY / KOLE_FEED_URL). Internal only — never shown on the storefront.'
WHERE NOT EXISTS (SELECT 1 FROM public.commerce_suppliers WHERE id = 'koleimports');

INSERT INTO public.supplier_category_mapping
  (supplier, supplier_product_type, lookup_key, landing, primary_category, categories, product_count, in_taxonomy, notes, pet_scope)
SELECT 'koleimports', 'Pet Toys', 'pet toys', 'Toys', 'Toys', ARRAY['Toys'], 0, true,
       'Kole portal filter group: Pet Toys (174 items at signup).', NULL
WHERE NOT EXISTS (SELECT 1 FROM public.supplier_category_mapping WHERE supplier = 'koleimports' AND lookup_key = 'pet toys');

INSERT INTO public.supplier_category_mapping
  (supplier, supplier_product_type, lookup_key, landing, primary_category, categories, product_count, in_taxonomy, notes, pet_scope)
SELECT 'koleimports', 'Collars, Leashes & Harnesses', 'collars leashes and harnesses', 'Collars, Harnesses & Leashes', 'Collars, Harnesses & Leashes', ARRAY['Collars, Harnesses & Leashes', 'Collars & Leashes'], 0, true,
       'Kole portal filter group: Collars, Leashes & Harnesses (71 items at signup). Feed subcategories are descriptor-style (e.g. harness/leash/collar/chain) — the adapter classifies by keyword into this group.', NULL
WHERE NOT EXISTS (SELECT 1 FROM public.supplier_category_mapping WHERE supplier = 'koleimports' AND lookup_key = 'collars leashes and harnesses');

INSERT INTO public.supplier_category_mapping
  (supplier, supplier_product_type, lookup_key, landing, primary_category, categories, product_count, in_taxonomy, notes, pet_scope)
SELECT 'koleimports', 'Pet Bowls, Feeders & Waterers', 'pet bowls feeders and waterers', 'Bowls & Feeders', 'Bowls & Feeders', ARRAY['Bowls & Feeders'], 0, true,
       'Kole portal filter group: Pet Bowls, Feeders & Waterers (44 items at signup).', NULL
WHERE NOT EXISTS (SELECT 1 FROM public.supplier_category_mapping WHERE supplier = 'koleimports' AND lookup_key = 'pet bowls feeders and waterers');

INSERT INTO public.supplier_category_mapping
  (supplier, supplier_product_type, lookup_key, landing, primary_category, categories, product_count, in_taxonomy, notes, pet_scope)
SELECT 'koleimports', 'Pet Grooming', 'pet grooming', 'Grooming', 'Grooming', ARRAY['Grooming'], 0, true,
       'Kole portal filter group: Pet Grooming (34 items at signup).', NULL
WHERE NOT EXISTS (SELECT 1 FROM public.supplier_category_mapping WHERE supplier = 'koleimports' AND lookup_key = 'pet grooming');

INSERT INTO public.supplier_category_mapping
  (supplier, supplier_product_type, lookup_key, landing, primary_category, categories, product_count, in_taxonomy, notes, pet_scope)
SELECT 'koleimports', 'Pet Cleanup', 'pet cleanup', 'Cleanup & Potty', 'Cleanup & Potty', ARRAY['Cleanup & Potty'], 0, true,
       'Kole portal filter group: Pet Cleanup (23 items at signup).', NULL
WHERE NOT EXISTS (SELECT 1 FROM public.supplier_category_mapping WHERE supplier = 'koleimports' AND lookup_key = 'pet cleanup');

INSERT INTO public.supplier_category_mapping
  (supplier, supplier_product_type, lookup_key, landing, primary_category, categories, product_count, in_taxonomy, notes, pet_scope)
SELECT 'koleimports', 'Pet Apparel', 'pet apparel', 'Apparel', 'Apparel', ARRAY['Apparel'], 0, true,
       'Kole portal filter group: Pet Apparel (19 items at signup).', NULL
WHERE NOT EXISTS (SELECT 1 FROM public.supplier_category_mapping WHERE supplier = 'koleimports' AND lookup_key = 'pet apparel');

INSERT INTO public.supplier_category_mapping
  (supplier, supplier_product_type, lookup_key, landing, primary_category, categories, product_count, in_taxonomy, notes, pet_scope)
SELECT 'koleimports', 'Pet Furniture', 'pet furniture', 'Furniture & Scratchers', 'Furniture & Scratchers', ARRAY['Furniture & Scratchers'], 0, true,
       'Kole portal filter group: Pet Furniture (55 items at signup).', NULL
WHERE NOT EXISTS (SELECT 1 FROM public.supplier_category_mapping WHERE supplier = 'koleimports' AND lookup_key = 'pet furniture');
