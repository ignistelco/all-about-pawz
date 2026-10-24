-- ===========================================================================
-- 20261161 — Self-serve seller onboarding (owner ruling 2026-10-22).
--
-- The model: the seller gets into their portal; no admin gates them.
-- The system gates automatically at the moment of risk (listing time)
-- and keeps the admin updated through the support desk. TikTok supplies
-- the front door (Tax ID → categories → self-fulfill); Amazon supplies
-- the gates (prefilled brand registry; proof = commercial invoice from
-- the brand/authorized distributor dated ≤180 days, or a letter of
-- authorization from the brand/rights owner — purchase orders are NOT
-- accepted proof anywhere and no PO path is built).
--
-- This migration adds:
--   1. public.gated_brands — the PREFILLED brand registry: one row per
--      gated brand, tier hard_ban | authorized_only, the evidence the
--      tier rests on, and an active flag. Seeded from the 2026-10-22
--      brand-policy research (primary sources cited per row). Brands
--      with no verifiable policy (KONG, PetSafe/Radio Systems, MidWest
--      Homes for Pets, Dexas) are deliberately NOT seeded.
--   2. Registry rows in public.brands (status 'draft') for the five
--      authorized-only brands, so seller_brand_authorizations.brand_id
--      (FK → brands) can carry their authorizations. Only inserted
--      where no same-name registry row exists for the tenant.
--   3. seller_brand_authorizations: proof_type ('invoice' | 'loa') and
--      ticket_ref — the desk thread a proof submission files. The
--      store's status vocabulary stays pending/approved/rejected/
--      expired (approved = verified at the desk; rejected = denied).
--   4. public.seller_self_serve_profiles — the self-serve packet per
--      seller: identity/Tax ID record (last-4s only — full identifiers
--      are never stored), ≥25% owners (business), categories,
--      warehouse/return address, the shipping-fee template (required
--      before the first listing — TikTok's one hard rule, collected in
--      the flow), the Stripe Connect account id, and the DEFERRED tax
--      form state (the form is collected at $2,000 recorded earnings,
--      TikTok-style — flag + prompt + ticket, wired in
--      lib/onboarding/self-serve-seller.ts).
--   5. sellers.seller_type CHECK gains 'individual_seller' and
--      'business_seller' — the self-serve door's own types.
--
-- Tenancy: gated_brands is platform-level (the registry is the
-- platform's, one marketplace = one tenant today; brand matching is by
-- normalized name). seller_self_serve_profiles carries tenant_id like
-- every seller store. RLS posture mirrors the neighbouring seller
-- tables: enabled, no policies — the app reads/writes through the owner
-- pool and the tenant predicate rides every statement.
--
-- Idempotent: safe to re-run.
-- ===========================================================================

-- ---- 1. gated_brands -------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.gated_brands (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  brand text NOT NULL,
  match_key text NOT NULL,
  tier text NOT NULL CHECK (tier IN ('hard_ban', 'authorized_only')),
  evidence_note text NOT NULL,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS gated_brands_match_key_uidx
  ON public.gated_brands (match_key);

ALTER TABLE public.gated_brands ENABLE ROW LEVEL SECURITY;

INSERT INTO public.gated_brands (brand, match_key, tier, evidence_note) VALUES
  ('Birkenstock', 'birkenstock', 'hard_ban',
   'Dealer agreements prohibit transshipping/sales to resellers; Birkenstock does not sell Amazon and any authorized retailer who sells Amazon even a single pair is "closed FOREVER" (CEO memo to retail partners, 2017; supply to Amazon stopped 2017-01-01). No marketplace channel exists for resellers.'),
  ('Patagonia', 'patagonia', 'hard_ban',
   'Patagonia''s own product FAQ: "Patagonia prohibits its authorized dealers from selling on online marketplaces like amazon.com, ebay.com" — dealer authorization is conditioned on NOT using marketplaces.'),
  ('Petmate', 'petmate', 'hard_ban',
   'Petmate (Doskocil) Authorized Retailer Terms & Conditions, effective 2023-09-01, §3: authorized retailers may sell online only on their own Permissible Public Website; no sales on or through any online marketplace (Amazon, eBay, Target, Walmart named) without Petmate''s prior written consent. Covers the Petmate brand family incl. Chuckit!, JW Pet, Aspen Pet.'),
  ('Chuckit!', 'chuckit', 'hard_ban',
   'Chuckit! is a Petmate (Doskocil) brand — Petmate Authorized Retailer Terms & Conditions §3 (eff. 2023-09-01) bar marketplace sales without Petmate''s prior written consent.'),
  ('JW Pet', 'jwpet', 'hard_ban',
   'JW Pet is a Petmate (Doskocil) brand — Petmate Authorized Retailer Terms & Conditions §3 (eff. 2023-09-01) bar marketplace sales without Petmate''s prior written consent.'),
  ('Aspen Pet', 'aspenpet', 'hard_ban',
   'Aspen Pet is a Petmate (Doskocil) brand — Petmate Authorized Retailer Terms & Conditions §3 (eff. 2023-09-01) bar marketplace sales without Petmate''s prior written consent.'),
  ('Nike', 'nike', 'authorized_only',
   'Selective distribution / authorized sellers only. Nike ended its Amazon pilot in Nov 2019, resumed DIRECT (1P) Amazon US sales in May 2025, and Amazon notified third-party merchants they could no longer sell certain Nike products in the US. New third-party sellers are hard-gated absent Nike-issued authorization.'),
  ('Hill''s', 'hills', 'authorized_only',
   'Hill''s Authorized Seller Policy (hillspet.com/authorized-seller-policy): Science Diet may be sold only by enumerated channel types (licensed veterinary practices, qualifying pet-specialty retailers, farm/feed, pure-play online retailers per Hill''s Online Sales Conditions, welfare, military). Prescription Diet additionally requires veterinary authorization for the buyer.'),
  ('Royal Canin', 'royalcanin', 'authorized_only',
   'Authorized-seller program + MAP. No all-product marketplace ban; regular diets sell through authorized retailers. Fresh Veterinary Diets (July 2026) are sold in the US only through veterinary practices and veterinary online pharmacy partners.'),
  ('Chanel', 'chanel', 'authorized_only',
   'Chanel''s own anti-counterfeit page: "There are no authorized sellers of Chanel leather goods, fashion items and watches on the Internet." Online sales exist only for Fragrance & Beauty and Eyewear, via Chanel or authorized retailers.'),
  ('Apple', 'apple', 'authorized_only',
   '2018 Apple–Amazon agreement: only Apple-authorized resellers (and Amazon itself, an authorized reseller) may list Apple/Beats products on Amazon; unauthorized third-party offers were removed.')
ON CONFLICT (match_key) DO UPDATE
  SET brand = EXCLUDED.brand, tier = EXCLUDED.tier,
      evidence_note = EXCLUDED.evidence_note, updated_at = now();

-- ---- 2. brands registry rows for the authorized-only brands ----------------
-- seller_brand_authorizations.brand_id references public.brands, so each
-- authorized-only gated brand needs a registry row. Draft status: the
-- row exists so authorizations can key to it; publishing a brand page
-- stays the brand-registry module's own act (its publish trigger
-- requires description + supply proof, neither of which is faked here).

INSERT INTO public.brands (tenant_id, name, slug, status)
SELECT 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid, v.name, v.slug, 'draft'
  FROM (VALUES
    ('Nike', 'nike'),
    ('Hill''s', 'hills'),
    ('Royal Canin', 'royal-canin'),
    ('Chanel', 'chanel'),
    ('Apple', 'apple')
  ) AS v(name, slug)
 WHERE NOT EXISTS (
   SELECT 1 FROM public.brands b
    WHERE b.tenant_id = 'b2a3b20c-9816-5518-92db-f9395c063acd'::uuid
      AND lower(b.name) = lower(v.name)
 );

-- ---- 3. seller_brand_authorizations: proof + ticket reference --------------

ALTER TABLE public.seller_brand_authorizations
  ADD COLUMN IF NOT EXISTS proof_type text,
  ADD COLUMN IF NOT EXISTS ticket_ref text;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'seller_brand_authorizations_proof_type_check'
  ) THEN
    ALTER TABLE public.seller_brand_authorizations
      ADD CONSTRAINT seller_brand_authorizations_proof_type_check
      CHECK (proof_type IS NULL OR proof_type IN ('invoice', 'loa'));
  END IF;
END $$;

-- ---- 4. seller_self_serve_profiles ------------------------------------------

CREATE TABLE IF NOT EXISTS public.seller_self_serve_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  seller_id uuid NOT NULL REFERENCES public.sellers(id),
  user_id uuid NOT NULL,
  case_id uuid,
  applicant_type text NOT NULL CHECK (applicant_type IN ('individual_seller', 'business_seller')),
  legal_name text NOT NULL,
  display_name text,
  gov_id_type text,
  gov_id_last4 text,
  tax_id_type text CHECK (tax_id_type IS NULL OR tax_id_type IN ('ssn', 'itin', 'ein')),
  tax_id_last4 text,
  owners jsonb NOT NULL DEFAULT '[]'::jsonb,
  categories jsonb NOT NULL DEFAULT '[]'::jsonb,
  warehouse jsonb,
  return_address jsonb,
  shipping_template jsonb,
  stripe_account_id text,
  payout_name_match text NOT NULL DEFAULT 'unverified'
    CHECK (payout_name_match IN ('unverified', 'matched', 'mismatch')),
  tax_form_status text NOT NULL DEFAULT 'not_required'
    CHECK (tax_form_status IN ('not_required', 'required_prompted', 'received')),
  tax_form_prompted_at timestamptz,
  tax_form_received_at timestamptz,
  tax_form_ticket_ref text,
  recorded_earnings numeric NOT NULL DEFAULT 0,
  completion_ticket_ref text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS seller_self_serve_profiles_seller_uidx
  ON public.seller_self_serve_profiles (seller_id);
CREATE INDEX IF NOT EXISTS seller_self_serve_profiles_user_idx
  ON public.seller_self_serve_profiles (user_id);

ALTER TABLE public.seller_self_serve_profiles ENABLE ROW LEVEL SECURITY;

-- ---- 5. sellers.seller_type: the self-serve door's types --------------------

ALTER TABLE public.sellers DROP CONSTRAINT IF EXISTS sellers_seller_type_check;
ALTER TABLE public.sellers ADD CONSTRAINT sellers_seller_type_check
  CHECK (seller_type = ANY (ARRAY[
    'first_party', 'manufacturer_brand', 'supplier', 'reseller', 'drop_shipper',
    'individual_seller', 'business_seller'
  ]));
