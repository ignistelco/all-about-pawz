-- 20261172 — Partner self-serve profiles (vet + pharmacy doors).
-- Applied live via the Management API 2026-10-23; this file is the
-- record (schema applies in Supabase; migration files are records only).
-- Mirrors seller_self_serve_profiles (20261161): the packet each
-- partner submits at the self-serve door + the completion marker
-- (completion_ticket_ref). One row per person (user_id unique).

CREATE TABLE IF NOT EXISTS public.vet_self_serve_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  user_id uuid NOT NULL UNIQUE,
  case_id uuid,
  full_name text NOT NULL,
  practice_name text,
  email text NOT NULL,
  phone text,
  website text,
  specialty text,
  states jsonb NOT NULL DEFAULT '[]'::jsonb,
  vcpr_attested boolean NOT NULL DEFAULT false,
  vcpr_attested_at timestamptz,
  rates jsonb NOT NULL DEFAULT '{}'::jsonb,
  completion_ticket_ref text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.pharmacy_self_serve_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  user_id uuid NOT NULL UNIQUE,
  case_id uuid,
  pharmacy_name text NOT NULL,
  contact_name text,
  email text NOT NULL,
  phone text,
  website text,
  license_number text,
  license_state text,
  license_expires_at date,
  ship_to_states jsonb NOT NULL DEFAULT '[]'::jsonb,
  completion_ticket_ref text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.groomer_self_serve_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  tenant_id uuid NOT NULL,
  user_id uuid NOT NULL UNIQUE,
  case_id uuid,
  model text NOT NULL DEFAULT 'leads',
  business_name text NOT NULL,
  owner_name text,
  email text NOT NULL,
  phone text,
  website text,
  mobile boolean NOT NULL DEFAULT false,
  services jsonb NOT NULL DEFAULT '[]'::jsonb,
  service_area jsonb NOT NULL DEFAULT '{}'::jsonb,
  location jsonb NOT NULL DEFAULT '{}'::jsonb,
  leashed_tenant_id uuid,
  leashed_slug text,
  subscription_status text,
  completion_ticket_ref text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
