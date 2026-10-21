CREATE TABLE IF NOT EXISTS public.commerce_catalog_item_taxonomy (
  tenant_id uuid NOT NULL,
  item_id uuid NOT NULL,
  node_id text NOT NULL,
  PRIMARY KEY (item_id, node_id)
);
CREATE INDEX IF NOT EXISTS idx_ccit_tenant_node ON public.commerce_catalog_item_taxonomy (tenant_id, node_id, item_id);

CREATE OR REPLACE FUNCTION public.sync_catalog_item_taxonomy() RETURNS trigger AS $fn$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.commerce_catalog_item_taxonomy WHERE item_id = OLD.id;
    RETURN OLD;
  END IF;
  DELETE FROM public.commerce_catalog_item_taxonomy WHERE item_id = NEW.id;
  IF NEW.active AND NEW.sellable AND NEW.ecommerce_enabled AND COALESCE(NEW.metadata->>'slug','') <> '' THEN
    INSERT INTO public.commerce_catalog_item_taxonomy (tenant_id, item_id, node_id)
    SELECT NEW.tenant_id, NEW.id, jsonb_array_elements_text(COALESCE(NEW.metadata->'taxonomy_node_ids','[]'::jsonb))
    ON CONFLICT DO NOTHING;
  END IF;
  RETURN NEW;
END
$fn$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS trg_cci_taxonomy_sync ON public.commerce_catalog_items;
CREATE TRIGGER trg_cci_taxonomy_sync
  AFTER INSERT OR UPDATE OF metadata, active, sellable, ecommerce_enabled OR DELETE
  ON public.commerce_catalog_items
  FOR EACH ROW EXECUTE FUNCTION public.sync_catalog_item_taxonomy();

TRUNCATE public.commerce_catalog_item_taxonomy;
INSERT INTO public.commerce_catalog_item_taxonomy (tenant_id, item_id, node_id)
SELECT ci.tenant_id, ci.id, jsonb_array_elements_text(COALESCE(ci.metadata->'taxonomy_node_ids','[]'::jsonb))
  FROM public.commerce_catalog_items ci
 WHERE ci.active AND ci.sellable AND ci.ecommerce_enabled AND COALESCE(ci.metadata->>'slug','') <> ''
ON CONFLICT DO NOTHING;
