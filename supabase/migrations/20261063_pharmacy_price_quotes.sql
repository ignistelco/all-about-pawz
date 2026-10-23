-- 20261063: pharmacy price/ETA quote store (Customer Portal §19.2,
-- build-list B7.5). §19.2's comparison had nowhere to read price or
-- ETA from — the schema held pharmacy partners and routing state
-- only. This store is the feed: partner pharmacies publish quotes
-- per medication (price + ETA), and the customer's comparison panel
-- reads the live ones. Applied live via the Supabase Management API
-- on 2026-10-23; this file is the record.
CREATE TABLE IF NOT EXISTS clinical.pharmacy_price_quotes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  pharmacy_profile_id uuid NOT NULL,
  medication_name text NOT NULL,
  strength text,
  quantity integer,
  price_cents integer NOT NULL CHECK (price_cents >= 0),
  eta_days integer,
  eta_text text,
  source text NOT NULL DEFAULT 'partner_feed',
  quoted_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS pharmacy_price_quotes_lookup_idx
  ON clinical.pharmacy_price_quotes (tenant_id, lower(medication_name), quoted_at DESC);
