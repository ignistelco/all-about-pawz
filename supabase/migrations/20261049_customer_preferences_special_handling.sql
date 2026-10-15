-- RENUMBERED 20261048 -> 20261049 at the ship pass (2026-10-14): two migration files
-- carried 20261048 (this one and the portal-theme migration on portal-theme-setting).
-- This change was APPLIED LIVE as 20261048 on 2026-10-14; the renumber is a
-- filename-uniqueness correction only -- content unchanged.
-- 20261048_customer_preferences_special_handling.sql
-- Customer Portal Tree 6.17.3 (My Profile → Pet Service): the customer's
-- "Special Handling" preference had no storage. crm_customer_preferences
-- already carries the sibling preferences the customer sets in their
-- portal (preferred_shampoo, preferred_cut_style, preferred days/time,
-- preferred groomer, preferred_payment_method) but no special-handling
-- field — the only special_handling column in the schema is a per-pet
-- boolean on crm_pets written by staff. This adds the customer-level
-- free-text preference alongside its siblings so the value the customer
-- saves in /customer/profile/communication-preferences lands on the
-- canonical preference record the admin customer profile reads.
-- Additive + nullable: no existing row or reader changes meaning.
-- Verified against live information_schema 2026-10-14 (column absent).

ALTER TABLE public.crm_customer_preferences
  ADD COLUMN IF NOT EXISTS special_handling_notes text;
