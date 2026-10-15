-- 20261059 — Seller type vocabulary: align sellers.seller_type with the text.
--
-- Sunny's ruling (2026-10-14): "Everything I gave you in text is a
-- vocabulary." His delivered text names the seller types (Seller Tree A
-- onboarding Step 4, the bank-grade intake): Manufacturer brand · Supplier ·
-- Reseller · Drop shipper. His clarification (2026-10-14): "It is a
-- marketplace when you have sellers with different seller types" —
-- 'marketplace' names the PLATFORM, never a seller type, so it leaves the
-- type vocabulary. 'first_party' remains only as the house account's own
-- record type (the shop selling its own goods).
--
-- The old CHECK {first_party, marketplace} rejected every Tree A value:
-- the seller portal's Step 4 stamp (UPDATE sellers SET seller_type =
-- 'reseller' | 'supplier' | ...) failed 23514 on every filing. This
-- migration swaps the vocabulary to:
--   first_party · manufacturer_brand · supplier · reseller · drop_shipper
--
-- The one live sellers row carries seller_type 'marketplace' (the platform's
-- own seller, status 'approved'). It is remapped to 'first_party' BEFORE the
-- constraint swap so the row stays valid throughout.

BEGIN;

UPDATE public.sellers
   SET seller_type = 'first_party', updated_at = now()
 WHERE seller_type = 'marketplace';

ALTER TABLE public.sellers DROP CONSTRAINT sellers_seller_type_check;

ALTER TABLE public.sellers ADD CONSTRAINT sellers_seller_type_check
  CHECK (seller_type = ANY (ARRAY[
    'first_party', 'manufacturer_brand', 'supplier', 'reseller', 'drop_shipper'
  ]));

COMMIT;
