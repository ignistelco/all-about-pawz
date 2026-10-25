-- 20261195 — Persisted fulfillment plans (Marketplace Closed-Loop
-- Commerce contract, step 8: seller / origin / package fulfillment
-- plans persisted at finalization).
--
-- RECORD ONLY: per the standing schema rule this file is the
-- bookkeeping copy. The coordinator applies it to the live Supabase
-- database separately, on the owner's approval. The code degrades
-- honestly until it lands: src/lib/fulfillment/plan.ts probes for
-- these tables (to_regclass) and skips / returns empty when absent —
-- the same pre-cutover pattern step 7's webhook store uses.
--
-- fulfillment_packages: one row per fulfillment group of a paid shop
-- order, created by the webhook worker at finalization from the
-- order's OWN accepted snapshots (contract §5): the quote's
-- seller + origin + parcel + service groups for custom-checkout
-- orders, or a derivation from the persisted order lines + seller
-- attribution for legacy-session orders. order_id is always the
-- CUSTOMER order (the parent when a checkout split created per-seller
-- children); seller_order_id names the seller's fulfillment record —
-- the child order when split, the order itself when single-seller,
-- NULL for house/platform packages. Origin and parcel are immutable
-- jsonb snapshots taken at acceptance — fulfillment never re-reads
-- mutable product or address records.
--
-- Grouping identity is (tenant_id, order_id, group_key): group_key is
-- the quote's grouping key for snapshot plans, or legacy:<sellerId> /
-- legacy:house for derived plans. The UNIQUE constraint is what makes
-- finalization re-drives safe — plan creation keys on it and never
-- duplicates a package.
--
-- Package-to-order-line quantities are RELATIONAL
-- (fulfillment_package_lines), never a manifest blob. The guard
-- trigger makes the total packaged quantity of an order line unable
-- to exceed its ordered quantity, structurally: it locks the order
-- item row and sums across every package of the order.
--
-- States: packages are born awaiting_eligibility and advance to
-- ready_for_label when their seller order exists and the package is
-- complete. NO PRE_TRANSIT exists at payment — tracking_status stays
-- NULL until a real label/tracking event exists (label purchase is
-- step 9, a separate action from label print). The state CHECK
-- carries the full contract sequence so later steps transition rows
-- without a schema change.

CREATE TABLE public.fulfillment_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  order_id uuid NOT NULL REFERENCES public.commerce_orders(id) ON DELETE CASCADE,
  seller_order_id uuid REFERENCES public.commerce_orders(id) ON DELETE SET NULL,
  seller_id uuid,
  group_key text NOT NULL,
  source text NOT NULL DEFAULT 'quote'
    CHECK (source IN ('quote', 'legacy')),
  fulfillment_method text NOT NULL DEFAULT 'ship',
  origin_snapshot jsonb NOT NULL DEFAULT '{}'::jsonb,
  parcel_snapshot jsonb,
  packaging_plan text,
  service_level text,
  service_snapshot jsonb,
  state text NOT NULL DEFAULT 'awaiting_eligibility'
    CHECK (state IN (
      'awaiting_eligibility', 'ready_for_label', 'label_requested',
      'label_available', 'in_transit', 'out_for_delivery', 'delivered',
      'exception', 'cancelled'
    )),
  tracking_number text,
  carrier text,
  tracking_status text,
  label_id text,
  label_url text,
  label_provider text,
  label_cost_cents integer,
  label_test_mode boolean,
  label_purchased_at timestamptz,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, order_id, group_key)
);

CREATE INDEX idx_fulfillment_packages_order
  ON public.fulfillment_packages (tenant_id, order_id);
CREATE INDEX idx_fulfillment_packages_seller
  ON public.fulfillment_packages (tenant_id, seller_id, state);
CREATE INDEX idx_fulfillment_packages_seller_order
  ON public.fulfillment_packages (seller_order_id);

CREATE TABLE public.fulfillment_package_lines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  package_id uuid NOT NULL REFERENCES public.fulfillment_packages(id) ON DELETE CASCADE,
  order_item_id uuid NOT NULL REFERENCES public.commerce_order_items(id) ON DELETE CASCADE,
  quantity integer NOT NULL CHECK (quantity > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (package_id, order_item_id)
);

CREATE INDEX idx_fulfillment_package_lines_package
  ON public.fulfillment_package_lines (package_id);
CREATE INDEX idx_fulfillment_package_lines_item
  ON public.fulfillment_package_lines (order_item_id);

-- Quantity ceiling: the packaged total of an order line, summed
-- across ALL packages of the order, can never exceed the ordered
-- quantity. The item row is locked FOR UPDATE so concurrent package
-- writers for the same line serialize on it.
CREATE OR REPLACE FUNCTION public.fulfillment_package_lines_quantity_guard()
RETURNS trigger
LANGUAGE plpgsql
AS $$
DECLARE
  ordered_qty integer;
  packaged_qty integer;
BEGIN
  SELECT quantity INTO ordered_qty
    FROM public.commerce_order_items
   WHERE id = NEW.order_item_id
   FOR UPDATE;
  IF ordered_qty IS NULL THEN
    RAISE EXCEPTION 'fulfillment package line references unknown order item %', NEW.order_item_id;
  END IF;
  SELECT COALESCE(SUM(quantity), 0) INTO packaged_qty
    FROM public.fulfillment_package_lines
   WHERE order_item_id = NEW.order_item_id
     AND id IS DISTINCT FROM NEW.id;
  IF packaged_qty + NEW.quantity > ordered_qty THEN
    RAISE EXCEPTION 'packaged quantity % exceeds ordered quantity % for order item %',
      packaged_qty + NEW.quantity, ordered_qty, NEW.order_item_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trg_fulfillment_package_lines_quantity_guard
  BEFORE INSERT OR UPDATE ON public.fulfillment_package_lines
  FOR EACH ROW EXECUTE FUNCTION public.fulfillment_package_lines_quantity_guard();

ALTER TABLE public.fulfillment_packages ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.fulfillment_package_lines ENABLE ROW LEVEL SECURITY;
