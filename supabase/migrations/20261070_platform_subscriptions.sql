-- 20261070 · Platform subscriptions (My Subscriptions) — Sunny's ruling,
-- 2026-10-14 ~19:32 CDT: platform subscriptions (shipping services, AI
-- services, gift cards, the All About Pawz subscription, anything he puts
-- on the platform) are ONE platform system, surfaced in the My Account of
-- every user type (customer · seller · healthcare practice · employee).
--
-- RECORD ONLY — this file is kept on the branch as the record of the DDL.
-- The schema itself was applied DIRECTLY against the live Supabase
-- database (Management API) on 2026-10-14, per Sunny's ruling: schema
-- lives in Supabase; migration files never push schema live.
--
-- Why NEW stores: the live schema's subscription-shaped tables are other
-- domains' machinery (firsthand census, 2026-10-14):
--   * commerce_subscriptions / commerce_subscription_plans — commerce
--     product subscriptions keyed to shop customers + pets (0 rows).
--   * subscriptions / subscription_plans — the grooming Bath Club
--     (dog_id, visits_included; 0 / 4 rows).
--   * shipping_memberships — a legacy email-keyed Stripe record with no
--     tenant, no account identity, no offer link (0 rows).
--   * membership_plans / customer_memberships — membership programs.
-- None carries per-tenant platform offers across four user types keyed
-- to the one accretion identity (auth user). These two stores do.
--
-- Discipline mirrored from the platform's own stores: RLS ENABLED with
-- zero policies on both (the app reaches them through the owner-role
-- pool); offers are PER-TENANT records (marketplace configuration
-- principle — a franchise tenant's catalog is its own); the offers
-- store ships EMPTY (offers are authored by the admin; the platform
-- invents no names, prices, or cadences); the enrollment's offer link
-- is a composite (tenant_id, offer_id) FK, the hardened house style;
-- a partial UNIQUE index refuses a second LIVE enrollment for the same
-- account + offer at the database level.
--
-- The module-code widening follows the ai_ops precedent (20261031):
-- 'subscriptions' joins the platform_module_permissions vocabulary so
-- the admin offers seat is assignable per-user like every admin module.

CREATE TABLE public.platform_subscription_offers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  name text NOT NULL CHECK (btrim(name) <> ''),
  category text NOT NULL CHECK (category IN ('shipping','ai_services','gift_cards','platform','other')),
  description text,
  price_cents integer NOT NULL CHECK (price_cents >= 0),
  cadence text NOT NULL CHECK (cadence IN ('day','week','month','year')),
  applicable_user_types text[] NOT NULL CHECK (cardinality(applicable_user_types) > 0 AND applicable_user_types <@ ARRAY['customer','seller','healthcare','employee']::text[]),
  is_active boolean NOT NULL DEFAULT false,
  stripe_product_id text,
  stripe_price_id text,
  created_by text,
  updated_by text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (tenant_id, id)
);
ALTER TABLE public.platform_subscription_offers ENABLE ROW LEVEL SECURITY;
CREATE INDEX platform_subscription_offers_tenant_active_idx
  ON public.platform_subscription_offers (tenant_id, is_active);

CREATE TABLE public.platform_account_subscriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  offer_id uuid NOT NULL,
  account_user_id uuid NOT NULL,
  account_email text NOT NULL,
  user_type text NOT NULL CHECK (user_type IN ('customer','seller','healthcare','employee')),
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','trialing','active','past_due','canceled','ended')),
  stripe_customer_id text,
  stripe_subscription_id text,
  stripe_checkout_session_id text,
  checkout_payload jsonb,
  cancel_payload jsonb,
  cancel_at_period_end boolean NOT NULL DEFAULT false,
  started_at timestamptz,
  current_period_end timestamptz,
  canceled_at timestamptz,
  ended_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT platform_account_subscriptions_offer_fk
    FOREIGN KEY (tenant_id, offer_id)
    REFERENCES public.platform_subscription_offers (tenant_id, id)
);
ALTER TABLE public.platform_account_subscriptions ENABLE ROW LEVEL SECURITY;
CREATE INDEX platform_account_subscriptions_account_idx
  ON public.platform_account_subscriptions (tenant_id, account_user_id);
CREATE UNIQUE INDEX platform_account_subscriptions_live_uq
  ON public.platform_account_subscriptions (tenant_id, account_user_id, offer_id)
  WHERE status IN ('pending','trialing','active','past_due');

ALTER TABLE public.platform_module_permissions
  DROP CONSTRAINT platform_module_permissions_module_code_check;
ALTER TABLE public.platform_module_permissions
  ADD CONSTRAINT platform_module_permissions_module_code_check
  CHECK (module_code = ANY (ARRAY['accounting','administration','ai_ops','analytics','appointments','cms','communications','customers','deposits','docs','gift_cards_credits','inventory','invoices','lms','marketing','orders','payments','policies','products_services','purchasing','refunds_disputes','reports','sellers','shipping','staff_groomer_management','subscriptions','support','telemed','trust_safety','vet']::text[]));
