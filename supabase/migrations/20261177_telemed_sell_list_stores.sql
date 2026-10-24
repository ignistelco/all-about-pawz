-- ==========================================================================
-- 20261177 — Telemedicine §14.2 / §14.4 / §14.5 / §22.3 stores:
-- vet service listings, vet care packages, vet reviews, and
-- vet product recommendations.
--
-- APPLIED DIRECTLY to the live Supabase database 2026-10-24 (the
-- house rule: schema executes live; this file is the record).
--
-- The census had all four leaves gated on stores that did not
-- exist: consultation_sessions carries no consult-type column
-- (§14.2), packages had no store (§14.4), the shop's reviews table
-- is product-keyed and cannot carry a vet rating (§14.5), and no
-- vet-keyed recommendation record existed (§22.3 —
-- crm_product_recommendations is the grooming-CRM staff mechanism).
-- The owner's 2026-10-24 build order closed all four:
--
--   clinical.vet_service_listings — a vet's consult types with
--     their durations (name, description, duration_minutes, active
--     flag, sort order). Descriptive only: the consult fee stays
--     the admin-set setting stamped at booking.
--
--   clinical.vet_care_packages — a vet's packages & follow-up
--     plans: name, description, what's included, price_cents,
--     follow_up_count, validity_days, active flag.
--
--   clinical.vet_reviews — one review per COMPLETED consultation
--     session (UNIQUE per session), written by that session's own
--     client; rating 1–5, free text, published flag. The public
--     storefront face is summary + recent reviews with no reviewer
--     identity attached.
--
--   clinical.vet_product_recommendations — the attending vet
--     recommends a real sellable commerce_catalog_items product for
--     a specific pet, with a note and the session it came from.
--     Product facts are read live from the commerce tables at read
--     time; the row stores the item id, never a copied price.
--
-- Posture follows the platform's clinical hardening exactly (the
-- 20261115 / 20261116 / 20261176 stores): composite (tenant_id, x)
-- foreign keys, RLS enabled, NO anon/authenticated grants and NO
-- policies (service-role / direct-pg access only). Scoping is
-- enforced in the API layer's SQL: vets through their roster id
-- (and, for recommendations, the §3.3 relationship predicate),
-- owners through their own CRM id.
--
-- Idempotent: safe to re-run.
-- ==========================================================================

CREATE TABLE IF NOT EXISTS clinical.vet_reviews (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  vet_id uuid NOT NULL,
  client_id uuid NOT NULL,
  session_id uuid NOT NULL,
  rating int NOT NULL CHECK (rating BETWEEN 1 AND 5),
  review_text text,
  is_published boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vet_reviews_one_per_session UNIQUE (tenant_id, session_id),
  CONSTRAINT vet_reviews_vet_fk FOREIGN KEY (tenant_id, vet_id)
    REFERENCES clinical.veterinarians (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT vet_reviews_client_fk FOREIGN KEY (tenant_id, client_id)
    REFERENCES public.crm_customers (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT vet_reviews_session_fk FOREIGN KEY (tenant_id, session_id)
    REFERENCES clinical.consultation_sessions (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS vet_reviews_vet_idx
  ON clinical.vet_reviews (tenant_id, vet_id, created_at DESC);
ALTER TABLE clinical.vet_reviews ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS clinical.vet_service_listings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  vet_id uuid NOT NULL,
  name text NOT NULL,
  description text,
  duration_minutes int NOT NULL CHECK (duration_minutes > 0 AND duration_minutes <= 480),
  is_active boolean NOT NULL DEFAULT true,
  sort_order int NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vet_service_listings_name_unique UNIQUE (tenant_id, vet_id, name),
  CONSTRAINT vet_service_listings_vet_fk FOREIGN KEY (tenant_id, vet_id)
    REFERENCES clinical.veterinarians (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS vet_service_listings_vet_idx
  ON clinical.vet_service_listings (tenant_id, vet_id, is_active, sort_order);
ALTER TABLE clinical.vet_service_listings ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS clinical.vet_care_packages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  vet_id uuid NOT NULL,
  name text NOT NULL,
  description text,
  includes text,
  price_cents int NOT NULL CHECK (price_cents >= 0),
  follow_up_count int NOT NULL DEFAULT 0 CHECK (follow_up_count >= 0),
  validity_days int CHECK (validity_days IS NULL OR validity_days > 0),
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vet_care_packages_name_unique UNIQUE (tenant_id, vet_id, name),
  CONSTRAINT vet_care_packages_vet_fk FOREIGN KEY (tenant_id, vet_id)
    REFERENCES clinical.veterinarians (tenant_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS vet_care_packages_vet_idx
  ON clinical.vet_care_packages (tenant_id, vet_id, is_active);
ALTER TABLE clinical.vet_care_packages ENABLE ROW LEVEL SECURITY;

CREATE TABLE IF NOT EXISTS clinical.vet_product_recommendations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  vet_id uuid NOT NULL,
  pet_id uuid NOT NULL,
  client_id uuid NOT NULL,
  catalog_item_id uuid NOT NULL,
  session_id uuid,
  note text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT vet_product_recommendations_vet_fk FOREIGN KEY (tenant_id, vet_id)
    REFERENCES clinical.veterinarians (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT vet_product_recommendations_pet_fk FOREIGN KEY (tenant_id, pet_id)
    REFERENCES public.crm_pets (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT vet_product_recommendations_client_fk FOREIGN KEY (tenant_id, client_id)
    REFERENCES public.crm_customers (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT vet_product_recommendations_item_fk FOREIGN KEY (tenant_id, catalog_item_id)
    REFERENCES public.commerce_catalog_items (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT vet_product_recommendations_session_fk FOREIGN KEY (tenant_id, session_id)
    REFERENCES clinical.consultation_sessions (tenant_id, id) ON DELETE SET NULL
);
CREATE INDEX IF NOT EXISTS vet_product_recommendations_pet_idx
  ON clinical.vet_product_recommendations (tenant_id, pet_id, created_at DESC);
CREATE INDEX IF NOT EXISTS vet_product_recommendations_client_idx
  ON clinical.vet_product_recommendations (tenant_id, client_id, created_at DESC);
ALTER TABLE clinical.vet_product_recommendations ENABLE ROW LEVEL SECURITY;
