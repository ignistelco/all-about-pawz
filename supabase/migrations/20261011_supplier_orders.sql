-- Dropship pipeline: who supplies what, and the queue of orders to place with them.
-- Supplier ids match erp_products.metadata->>'supplier_id' written by feed-sync.

CREATE TABLE IF NOT EXISTS public.commerce_suppliers (
  id          text PRIMARY KEY,
  name        text NOT NULL,
  site_url    text,
  order_url   text,
  method      text NOT NULL DEFAULT 'manual' CHECK (method IN ('manual','csv','api')),
  active      boolean NOT NULL DEFAULT true,
  notes       text,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.commerce_supplier_orders (
  id                 uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id          uuid NOT NULL,
  order_id           text NOT NULL,
  supplier_id        text NOT NULL,
  status             text NOT NULL DEFAULT 'to_order'
                     CHECK (status IN ('to_order','ordered','shipped','cancelled')),
  items              jsonb NOT NULL DEFAULT '[]'::jsonb,
  ship_to            text,
  customer_email     text,
  supplier_order_ref text,
  carrier            text,
  tracking_number    text,
  placed_by          text,
  placed_at          timestamptz,
  shipped_at         timestamptz,
  notes              text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  UNIQUE (order_id, supplier_id)
);
CREATE INDEX IF NOT EXISTS commerce_supplier_orders_status_idx
  ON public.commerce_supplier_orders (tenant_id, status, created_at DESC);
ALTER TABLE public.commerce_suppliers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.commerce_supplier_orders ENABLE ROW LEVEL SECURITY;

INSERT INTO public.commerce_suppliers (id, name, site_url, order_url, method) VALUES
  ('3ca6dd5a-3291-4c95-916f-acff25b77b2e', 'Pet Drop Shipper',     'https://petdropshipper.com',     'https://petdropshipper.com/account',     'manual'),
  ('3a98cc27-9341-4dbe-adb8-7ebd1cfc0bff', 'Groomer Depot',        'https://groomerdepot.com',       'https://groomerdepot.com/account',       'manual'),
  ('daa27d71-7575-4ca0-ac5d-b66fc2e8b38a', 'Warren London',        'https://warrenlondon.com',       'https://warrenlondon.com/account',       'manual'),
  ('a5b3ae88-7cad-4921-a31a-dcba982a6dea', 'Earthbath',            'https://earthbath.com',          'https://earthbath.com/account',          'manual'),
  ('a94408c3-6926-470c-b9b6-604a37e6133f', 'Best Friends by Sheri','https://bestfriendsbysheri.com', 'https://bestfriendsbysheri.com/account','manual'),
  ('93680988-fcd5-4796-8b88-f305f9dfe017', 'Iconic Pet',           'https://iconicpet.com',          'https://iconicpet.com/account',          'manual'),
  ('7dcdb081-7e30-4cf8-8cc3-ad5f75569127', 'Kitty Mansions',       'https://kittymansions.com',      'https://kittymansions.com/account',      'manual'),
  ('f2e92ee7-f7a8-42ce-afcd-9faca12c48bb', 'Big Barker',           'https://bigbarker.com',          'https://bigbarker.com/account',          'manual'),
  ('cj-dropshipping',                      'CJ Dropshipping',      'https://cjdropshipping.com',     'https://cjdropshipping.com/',            'api')
ON CONFLICT (id) DO NOTHING;
