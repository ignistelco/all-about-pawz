-- ship_from_addresses — label return (ship-from) addresses, settable per
-- tenant and per seller. Marketplace rule: a shipping label's return address
-- belongs to whoever ships the order — the seller for a seller's order, the
-- tenant for a house order. Never a platform-wide placeholder.
--
-- Why a new table: app_settings is a global key/value store with no tenant_id
-- (carrier credentials only); tenant_locations stores one free-form address
-- string with no ZIP/phone columns and is the tenant's salon-location record;
-- sellers / seller_carrier_accounts carry no address fields at all.

CREATE TABLE IF NOT EXISTS public.ship_from_addresses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seller_id uuid,
  name text NOT NULL DEFAULT '',
  street text NOT NULL DEFAULT '',
  city text NOT NULL DEFAULT '',
  state text NOT NULL DEFAULT '',
  zip text NOT NULL DEFAULT '',
  phone text NOT NULL DEFAULT '',
  is_default boolean NOT NULL DEFAULT false,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS ship_from_addresses_scope_idx
  ON public.ship_from_addresses (tenant_id, seller_id);

-- At most one default per scope: the house scope (seller_id IS NULL) and
-- each individual seller.
CREATE UNIQUE INDEX IF NOT EXISTS ship_from_addresses_one_house_default
  ON public.ship_from_addresses (tenant_id)
  WHERE is_default AND seller_id IS NULL;

CREATE UNIQUE INDEX IF NOT EXISTS ship_from_addresses_one_seller_default
  ON public.ship_from_addresses (tenant_id, seller_id)
  WHERE is_default AND seller_id IS NOT NULL;
